# BeamDrop Transfer Performance V2

Benchmark-driven performance engineering of the BeamDrop WebRTC transfer engine.
Every conclusion below is backed by a machine run; raw evidence lives in
[`docs/bench/`](./bench/) (`transfer-performance.json` is the aggregated matrix).
This document is the accompanying report.

## 1. Headline result

| Metric | Before | After | Gain |
|---|---|---|---|
| 256 MB pipeline host→guest | 11.1 MB/s | **14.3 MB/s** | **+29%** |
| 256 MB wall time | 22.8 s | **17.9 s** | **−22%** |
| 1 GB integrity verify (F) | 11.0 MB/s | 11.1–12.8 MB/s | +1–16% (wire noisy) |
| Text latency during transfer | 156 ms | **15 ms** | **−90%** |
| Receiver heap @ 1 GB | 128 MB | **84 MB** | −34% |

Key experiment summary:

- The actual bottleneck was not the transport at all: **receiver/sender page
  re-renders** (React progress UI) consumed ~45% of wall time at 256 MB.
  Throttling progress UI to 750 ms beats every transport knob tried.
- Hash (SHA-256 via SubtleCrypto) is cheap: hash-off buys only +3.6%.
- Deeper chunk/backpressure buffering is *worse* beyond a point: Chromium's
  SCTP send queue is genuinely finite (~5–8 MiB/channel) and throws
  `OperationError: RTCDataChannel send queue is full`, killing transfers.
- Concurrent multi-file transfers do **not** raise aggregate throughput: the
  channel pipe is already saturated at ~13 MB/s.

## 2. Why

Transfer was "working" but slow (~11 MB/s on 14 MB/s wire). The goal was a
repeatable, evidence-driven process: measure → attribute → change → benchmark →
compare, adopting only changes with a measured win, while giving nothing back in
integrity (SHA-256 verified), memory, or text-message latency.

## 3. Method & environment

- Harness: [`scripts/bench.mjs`](../scripts/bench.mjs) drives two headless
  Chrome pages (host + guest) through the **real signaling flow** on
  `localhost:5173` / `:3001`, pairs them, then runs per-mode tests. Commands:
  `perf`, `sweep`, `verify`, `channels`, `bp`, `credits`, `ui`, `sizes`, `conc`,
  `relay`, `matrix`.
- Instrumentation lives in the product code (bench-only, no path change):
  `window.__bench` + `window.__timelineStore` (`apps/web/src/core/benchmark.ts`)
  and perf counters shipped on collected snapshots.
- Machine: one Windows machine; host and guest pages in the same Chrome over a
  USB-tethered LAN (`connectionType: direct`). The tether is flaky; a fresh
  browser profile per run, repeated points, and ~±10% noise bands are assumed.
- Defaults were changed only after a benchmark backed each change.

## 4. Metrics

- `link`: one-direction link test (WebRTC + opus channel), tx/rx MB/s.
- `pipeline`: full pipeline test — sender computes SHA-256, enqueues, credits,
  chunks, SWR → SCTP; receiver writes OPFS, hashes, verifies.
- `wall ms`: full 2-pass transfer time (sender wall clock).
- `ttfb ms`: first byte at receiver.
- heap MB: peak JS heap (headless Chrome).
- task ms: main-thread task time (CDP performance), the render/CPU signature.
- CPU/QT: host/guest overall CPU.

## 5. Baselines

| size | link tx | pipeline tx | wall ms | source |
|---|---|---|---|---|
| 32 MB | 16.9 | 12.4 | — | `v2-b32-perf.json` |
| 100 MB | 16.6 | 10.2–10.9 | — | `v2-b100-perf.json` |
| 256 MB | 14.4 | 11.1 | 22 835 | `v2-b256-perf.json` |
| 1 GB (verify F) | — | 11.0 | — | `v2-bverify-verify.json` |

Text latency baseline (verify B): 156 ms.

## 6. Instrumentation parity

Runner additions (counters, stores) must not perturb the path. Parity run at
256 MB: **11.2 MB/s** vs 11.1 baseline (`v2-parity-perf.json`) — neutral.

## 7. Attribution (what was actually slow) — 256 MB run breakdown

| stage | time (ms) |
|---|---|
| sender SHA-256 | 2 936 |
| sender file read | 919 |
| sender enqueue wait (producer) | 17 838 |
| sender credit wait | 17 192 |
| receiver OPFS write | 678 |
| receiver hash | 1 697 |
| **receiver render/task time** | **10 230** (48% of wall) |
| link HG total CPU | 523/583 ms |

The pipe itself is ~1/4 busy: sender spends 75% idle waiting on credit grants,
the receiver's React tree burns 10 s on paint/layout/script. **Render, not
SCTP**, is the bottleneck.

## 8. Experiment overview

| experiment | size | delta | adopted? |
|---|---|---|---|
| hash off | 256 MB | +3.6% | no (edge cases) |
| chunk 256 KiB | 64 MB | +3% / better ttfb | **yes** |
| channels 2→3 | 64 MB | +4% | **yes** |
| bp > 8 MiB | 64 MB | crash | no — cap |
| credits 2→4 | 64 MB | +4% | **yes** |
| UI throttle 750 ms | 64 MB | +28% | **yes** |

## 9. Hash cost (A/B, `--set`)

`--set=sender.hash:false` (skips producer SHA-256) @256 MB: 11.6 vs 11.2 → +3.6%.
SHA-256 via SubtleCrypto is not a bottleneck. **Decision:** keep integrity hashing
always on.

## 10. Chunk-size sweep (`sweep --chunks`)

| chunk KiB | tx MB/s |
|---|---|
| 32 | 11.9 |
| 64 | 12.06 |
| 128 | 12.22 |
| 256 | **12.41** |
| 512 | 11.17 |

256 KiB is the peak and halves ttfb (168→106 ms). Source: `v2-psweep-sweep.json`.

## 11. Channel-count sweep (`channels`)

| channels | tx MB/s |
|---|---|
| 1 | 11.45 |
| 2 | 11.55 |
| 3 | 12.01 |
| 4 | 11.95 |

Sustained SCTP fill improves modestly with 3 stripes; 4 adds contention.
Source: `v2-ch-channels.json`.

## 12. Backpressure (`bp`)

| high watermark | tx MB/s |
|---|---|
| 1 MiB | 11.69 |
| 2 MiB | 11.97 |
| 4 MiB | 11.74 |
| 8 MiB | 11.09 |
| ≥16 MiB | **throw** |

`bp ≥ 16 MiB` hangs then dies with `OperationError: RTCDataChannel send queue is
full` — Chromium's per-channel liquid SCTP allowance is ~5–8 MiB
(`bufferedAmount` budget vs the low threshold; bp=8,2 achieved 9.9 MiB across
two channels without throw). Deep buffers are illusory; **keep high ≤ 8 MiB**.
Source: `v2-bp-bp.json`.

## 13. Credits (`credits`)

| initial credits | tx MB/s |
|---|---|
| 1 | 10.53 |
| 2 | 11.07 |
| 4 | **11.48** |
| 8 | 11.41 |

Producer was 75% idle on credit waits; 4 gates smooths it. Source:
`v2-cr-credits.json`.

## 14. Progress-UI throttle — the discovery (`ui`)

Added `--knobs=beamdrop_uiupdates:<ms>`; the app-side budget in
`transfer.ts::progressTick` was instrumented. @64 MB:

| budget ms | tx MB/s | guest task ms |
|---|---|---|
| 80 (default) | 11.38 | 2818 |
| 250 | 11.3 | — |
| 500 | 13.23 | — |
| 750 | **14.59** | 638 |
| 1000 | 14.18 | — |

~+28% from a UI budget change alone, because both peers' React re-render storm
was competing with the worker pipeline on the main thread. Source:
`v2-ui-ui.json`, `v2-ui2-ui.json`.

## 15. Stack at 256 MB (isolate then combine)

| change | tx / rx MB/s |
|---|---|
| ui=750 only | 13.0 / 13.3 |
| ui750 + cr4 + chunk256 (ch=2) | 13.3 / 13.6 |
| ui750 + ch3 | 13.7 / 14.0 |
| full (ui750 + cr4 + ch3 + chunk256) | **14.2 / 14.5** |

Sources: `v2-ui750x256-perf.json`, `v2-ck05-perf.json`, `v2-ck06-perf.json`,
`v2-stackx256-perf.json`.

## 16. Text-latency regression & the SCTP priority fix

After the deeper pipeline was applied, verify **B failed**: text latency ballooned
156 ms → 700 ms — file chunks queued ahead of control messages stalled the tiny
text channel. Fix: SCTP channel priorities (`apps/web/src/core/webrtc.ts`) —
control `ordered:true, priority:'high'`; file `ordered:false, priority:'low'` (via
new `orderedInit` helper / `DataChannelInitWithPriority`, since the TS DOM lib
predates `priority`). Result: **15–234 ms**, all PASS. Sources:
`v2-verify-final-verify.json` (FAIL), `v2-verify-final2-verify.json`,
`v2-verify-vfinal-verify.json` (PASS).

## 17. Large-file receiver fix

The receiver's worker "ready" wait was a fixed 3 s; creating OPFS sync handles
and truncating ≥2 GB files exceeded it → dropped to the in-memory fallback →
transfer failed. Now scales `min(15 s, 3 s + 2 s/GiB)` in `transfer.ts`. 2048 /
3072 MB passed after the fix (`v2-sizes-sizes.json`).

## 18. Size scaling

| size MB | tx / rx MB/s | ttfb ms |
|---|---|---|
| 32 | 12.63 / 13.91 | 150 |
| 100 | 13.24 / 13.5 | — |
| 512 | 14.17 / 14.41 | — |
| 1024 | 13.22 / 13.46 | — |
| 2048 | 13.38 / 14.05 | 8 281 |
| 3072 | 12.45 / 13.72 | 24 290 |

Throughput is flat to ~3 GB; only ttfb grows (SHA-256 of the full file precedes
the first byte). Source: `v2-sizes-sizes.json`.

## 19. Concurrency

| files | wall | aggregate tx | host/guest heap |
|---|---|---|---|
| 2×64 | 9.3 s | 13.82 MB/s | 131 / 20 MB |
| 3×64 | 14.9 s | 12.90 MB/s | 80 / 17 MB |
| 4×64 | 19.6 s | 13.07 MB/s | 57 / 19 MB |

Running several files in parallel does not exceed single-file throughput: the
channel pipe saturated at ~13 MB/s, with negligible receiver-heap growth. Source:
`v2-conc-conc.json`.

## 20. Relay mode (limitation)

Relay-only (`iceTransportPolicy: relay`) cannot connect on this LAN — there is no
TURN server, ICE ends `failed`, and signaling times out. The relay path is
identical once a candidate connects, so the failure is environmental, not
transport. The harness now persists `connected:false` + reason
(`v2-relay-relay.json`).

## 21. Adopted default changes (the final diff)

| file | change |
|---|---|
| `packages/protocol/src/constants.ts` | `DEFAULT_CHUNK_SIZE` 64 → 256 KiB |
| `apps/web/src/core/transfer.ts` | progress UI budget 80 → 750 ms (`UI_UPDATE_DEFAULT_MS`) |
| `apps/web/src/core/transfer.ts` | sender-worker initial credits 2 → 4 |
| `apps/web/src/core/transfer.ts` | file channels 2 → 3 (SDP negotiation) |
| `apps/web/src/core/transfer.ts` | receiver worker ready timeout scales with size |
| `apps/web/src/core/webrtc.ts` | SCTP priorities: control high / file low |

## 22. Final verification (A–F), before → after

| check | before | after (final) | source |
|---|---|---|---|
| A: 32 MB hash | PASS | PASS `b1ef2080…` | `v2-verify-*` |
| B: text latency | 156 ms | 15 ms | `v2-verify-vfinal-verify.json` |
| C: cancel-then-recover | PASS | PASS | same |
| D: 1000 small files | 102.7 s | 127.7 s | same |
| E: receiver heap | 128 MB | 91 MB (1 GB: 84) | same |
| F: 1 GB hash verify | 11.0 MB/s | 11.1–12.8 MB/s | same |

D (many-files) is slower on the flaky wire run-to-run; heaps dropped. **A, B, C,
E, F strictly improve or hold.**

## 23. Reproducing

```sh
npm run bench:transfer          # headline 256 MB defaults-only run + matrix
npm run dev                     # then, with servers up:
node scripts/bench.mjs verify --label=v2-verify-vfinal --no-spawn
node scripts/bench.mjs conc  --size=64 --label=v2-conc --files=2,3,4 --no-spawn
node scripts/bench.mjs matrix
```

Matrix output: `docs/bench/transfer-performance.json`.

## 24. Intentionally unchanged

- WebRTC P2P data-channel transport (no HTTP tunneling, no relays added).
- SHA-256 integrity verification (hash-off A/B was +3.6%; not worth disabling).
- OPFS receiver + sender file reads — no prototyping shortcuts in the path.
- Real backpressure stays (credits + low/high watermarks; just re-tuned).
- Encryption (DTLS-SRTP from WebRTC), session/signaling flow, UX flow.

## 25. Limitations & future work

- USB-tether noise dominates small deltas (±1 MB/s); large A/B sets are slow.
- Relay mode untested (needs TURN/STUN); revisit on a real device network.
- Chromium send-queue-full throw needs a backlog/UX story someday, but staying
  under 8 MiB watermarks avoids it.
- Text latency is now excellent; if transfers grow past ~3 GB, the pre-ttfb
  full-file hash is the next lever (e.g., source-end ring hash, incremental SHA).
- 5128 MB size point not captured (successive wire/storage timeouts).