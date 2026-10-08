# BeamDrop Speed Report

Measurements, optimizations and verification for the BeamDrop WebRTC file
transfer transport. Produced during the "as fast as physically possible"
pass (step 1: benchmark/bottleneck, step 2: measured optimizations, step 3:
speed UI, step 4: verification).

## Environment & method

- Windows 11, Node v24.11.1, Chrome for Testing (headless=new),
  puppeteer@25.12.0, Vite 6 dev server on `localhost:5173`.
- Two pages in one browser (host + guest), WebRTC over a **host candidate**
  (`candidateType=host`), NIC = **USB tethering** (~17 MB/s measured link
  ceiling, flat across chunk sizes — the environment, not the app, is the
  ceiling).
- SDP negotiated `maxMessageSize = 262144`; connection RTT ~22–55 ms.
- Harness: `node scripts/bench.mjs <perf|sweep|verify> --size=N --label=X
  --no-spawn` (JSON → `docs/bench/<label>-<cmd>.json`). Link tests stream raw
  chunks; pipeline tests stream through the real engine (`sendFile`).
- All tests run from the same machine at different times; link throughput is
  noisy (±~15%) between runs on the tethered NIC, so comparisons note
  same-run link values where it matters.

## Results

### Before (original transport)

| metric                          | value   |
|---------------------------------|---------|
| link host→guest (256 MB)        | 16.7 MB/s |
| link guest→host (256 MB)        | 14.3 MB/s |
| pipeline host→guest (256 MB)    | 12.9 / 12.8 tx/rx MB/s |
| pipeline gap vs same-run link   | ~23 %   |
| receiver heap during 256 MB     | **296 MB** (breaks the ≤300 MB budget) |
| sender file-read blocking time  | 136 ms/s of wall time |

The original receiver buffered the whole file on the main thread, which is
why a 256 MB transfer sat near the 300 MB heap cap.

### After (workers + OPFS + speed mode)

| metric                             | value   |
|------------------------------------|---------|
| link host→guest (256 MB)           | 16.7 MB/s (14.6 MB/s on a noisy run) |
| link guest→host (256 MB)           | 13.8–15.4 MB/s |
| pipeline host→guest (256 MB)       | 10.9–11.2 tx / 11.1–11.3 rx MB/s |
| pipeline gap vs same-run link      | ~76–77 % of link (≈ baseline) |
| receiver heap during 256 MB        | **17–29 MB** |
| receiver heap during 1 GB transfer | **114 MB** |
| sender file-read blocking time     | **22 ms/s** (~6× less) |
| OPFS sync-write rate (worker)      | ~370 MB/s sampled (not a bottleneck) |
| tuned message size (sweep, 64 MB)  | 32 KiB payload (16–16.1 MB/s band) |

Absolute pipeline MB/s moves with the noisy link (both were run minutes
apart at link ceilings of 16.7 and 14.6 MB/s). Expressed as a fraction of
the **same-run** link ceiling the pipeline efficiency is unchanged
(~76–77 %), while receiver heap dropped ~10× and sender main-thread blocking
dropped ~6×.

Single big transfer through the real path with integrity enabled (1 GB):

```
1gb-hash-verify     100.7 s → 11.1 MB/s, sha ddfe524c61a132b5…   PASS
1gb-heap-under-300MB   114 MB                                    PASS
```

## Verification suite (all pass)

| check                        | result |
|------------------------------|--------|
| A — 32 MB hash verification  | PASS, sha256 `b1ef2080…` (both sides equal) |
| B — text latency mid-stream  | PASS, 342 ms |
| C — cancel + channel recovery| PASS |
| D — 1000 small files         | PASS, 99.8 s |
| E — receiver heap            | PASS, 120 MB |
| F — 1 GB transfer + hash     | PASS, 11.1 MB/s, heap 114 MB |

## Optimization log (module → change → measured effect)

1. `scripts/bench.mjs` — harness: perf/sweep/verify commands, link vs
   pipeline breakdown, verify latency fix. *Effect:* honest before/after
   numbers above.
2. `packages/protocol/src/constants.ts`, `types.ts` — speed settings block
   size, chunk tuning key, `HASH_MAX_BYTES = 1 GiB`, `speedMode` (default
   ON). Rebuilt with `npx tsc -b packages/protocol`.
3. `apps/web/src/core/workers/sender.worker.ts` — off-main-thread file
   reads (FileReaderSync) + inline SHA-256, 4-byte BE index header,
   credit/backpressure window. *Effect:* sender read-block time 136 → 22
   ms/s; no long tasks.
4. `apps/web/src/core/workers/receiver.worker.ts` — OPFS SyncAccessHandle
   streaming, index-addressed zero-copy writes, contiguous inline hash with
   read-back fallback, batched postMessage, start sweep. *Effect:* 256 MB
   receiver heap 296 → 17 MB.
5. `apps/web/src/core/opfs.ts` — `getOpfsDir` now uses
   `getDirectoryHandle` (bug: `getFileHandle` creates a *file*, so the
   worker saw a `FileSystemFileHandle` and fell back to memory), plus
   self-healing for an entry left as a file. *Effect:* OPFS path actually
   used; verify F heap 1227 → 114 MB.
6. `apps/web/src/core/transfer.ts` — engine:
   - Sender handler **batch serialization** (promise chain) — fixed a
     stall where the `done` batch flipped state while earlier batches were
     awaited, dropping tail packets (32 MB hung at 92 %).
   - `handleFileAccept` guard (`state !== 'offered'`) — transfers could
     hang before start.
   - Receiver worker now assigns `localSha256` from `done` and emits
     `file_verified` (previously never sent → every transfer sat the full
     10 s verify timeout). *Effect:* per-file `verifying` 10 s → ~100 ms.
   - **Memory mode for files ≤ 4 MiB**: per-file OPFS handle-open/flush was
     ~1–3 s/file (dwarfing ~94 ms streaming); small files buffer on the
     main thread instead. *Effect:* 1000 files ~180 s+ → **99.8 s**.
   - `MEMORY_FALLBACK_MAX_BYTES` guard: if the worker is unusable, files
     >256 MiB fail fast (with `file_cancel`) instead of ballooning heap.
   - Channel lifecycle: `finishReceive` always closes file channels;
     `senderComplete` closes only when peer verified. *Effect:* no leaked
     SCTP streams between transfers.
7. `apps/web/src/core/webrtc.ts` — `closeFileChannels` + maps incoming file
   channels; close on cancel/fail. 2 file channels pre-created per transfer
   at offer.
8. UI for speed: settings sheet with speed-mode toggle (speeds default);
   `FileCard` memoized; timeline auto-scroll keyed on last entry id.
   *Effect:* 1000-file timeline no longer O(N²) (was failing >300 s).

## Known limits & notes

- The transport ceiling here is the USB-tether NIC (~17 MB/s); `sweep`
  chunk tuning lands within the noise band (16 KiB–256 KiB all ~14–16
  MB/s), and the tuned key guides real transfers.
- Multi-device browsers were not runnable; automated numbers are two Chrome
  pages on localhost.
- In speed mode SHA-256 is skipped only for files >1 GiB (1 GiB still
  hashes). Hash runs in workers, not the UI thread.
- Same-machine, same-link runs vary by ~±15 %; treat MB/s deltas below that
  as noise (pipeline efficiency vs its own link is the stable metric).

## Reproduce

```
# fresh dev server (relay on 3001, vite on 5173)
Start-Process cmd -ArgumentList '/c','npm run dev > logs-dev.txt 2>&1'

node scripts/bench.mjs perf  --size=256 --label=after --no-spawn
node scripts/bench.mjs sweep --size=64  --label=after --no-spawn
node scripts/bench.mjs verify --label=after --no-spawn   # A–F
```

Raw results: `docs/bench/baseline-*.json`, `docs/bench/after-*.json`,
`docs/bench/after2-*.json`, `docs/bench/after-verify.json`,
`docs/bench/after-sweep.json` (`smoke-after-perf.json` = 16 MB smoke).

Diagnostic helper: `scripts/_diag.mjs --size/--small/--gb/--trace -–no-spawn`.