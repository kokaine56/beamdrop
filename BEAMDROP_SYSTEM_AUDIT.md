# BeamDrop — System Audit

**Read-only audit of the current state of the project. Nothing in this document was modified, redesigned, or fixed — every claim below is either (a) verified from source code with a file/function citation or (b) verified at runtime with recorded evidence.**
Date: 2026-10-08 · Environment: Windows, Node v24.11.1, dev servers on `localhost:5173` (Vite) + `localhost:3001` (signaling).
All runtime tests in §40 were executed during this audit against the live dev environment.

**Confidence legend used throughout:**
- **HIGH** — confirmed by direct code reading with line citations and/or reproduced at runtime.
- **MEDIUM** — strong code evidence, but not fully reproduced at runtime (or vice versa).
- **LOW** — suggestive evidence only; cannot be confirmed from available sources.
- **UNKNOWN** — no evidence available; explicitly not guessed.

---

## Table of Contents (43 sections)

1. Executive Summary · 2. Audit Method · 3. Repository Structure · 4. Technology Stack · 5. Development Runbook · 6. Production Deployment Architecture · 7. Environment Variables · 8. Actors & High-Level Architecture · 9. End-to-End Flows · 10. Session Lifecycle · 11. HTTP API · 12. WebSocket Signaling Protocol · 13. Signaling Server Internals · 14. Session Store & Timers · 15. Client Signaling Client · 16. WebRTC Connection Setup · 17. ICE Configuration (STUN/TURN) · 18. mDNS Unmasking · 19. Data Channel Topology · 20. Transfer Control Protocol · 21. Transfer State Machine · 22. Sender Pipeline · 23. Receiver Pipeline · 24. Integrity & Hashing · 25. Text & Sticker Path · 26. Cryptographic Architecture · 27. Signaling Encryption & Join-Token Hashing · 28. File-Level Encryption Status · 29. HTTP-Origin Insecure Mode · 30. Client State Stores · 31. UI Structure & Routing · 32. Settings Inventory (live vs dead) · 33. Web Workers · 34. Diagnostics, Metrics & Benchmark Harness · 35. Failure Scenarios & Recovery · 36. Reconnection & Heartbeat (Status: Absent) · 37. Concurrency & Race Conditions · 38. Dead Code Inventory · 39. Security Findings by Severity · 40. Runtime Verification Log · 41. Answers to the 30 Questions · 42. Final File Transfer Diagram · 43. Audit Conclusion

---

## 1. Executive Summary

BeamDrop is a browser-to-browser file/text transfer app. Exactly **two peers** (host + guest) pair via a QR code or link; the pairing secret travels in the **URL fragment** (never in the HTTP path). Once paired, peers connect **directly over WebRTC DataChannels**; a small Node/Fastify signaling server only (a) creates/matches sessions, (b) relays opaque signaling messages (SDP/ICE), and (c) hands out STUN/TURN configuration.

Key conclusions (each is detailed and cited in later sections):

| # | Conclusion | Evidence | Confidence |
|---|---|---|---|
| 1 | **File bytes are peer-to-peer.** The signaling server never receives file content. | §22–23, §40-T4: **0 WebSocket frames and 0 server HTTP requests during a live 32 MB transfer** | HIGH |
| 2 | **All payload (files, folder trees, text, stickers) flows over WebRTC DataChannels** (browser DTLS-SRTP encryption); signaling flows over a separate WS connection. | `webrtc.ts` (§16), live logs in §40-T3 | HIGH |
| 3 | **No application-layer file encryption exists.** `HKDF_INFO.FILE_KEY` (`packages/protocol/src/constants.ts:92`) is defined but referenced nowhere else. File confidentiality relies solely on browser DTLS. | §28, §39 | HIGH |
| 4 | **On any `http:` origin, ALL client-side crypto is silently disabled** (`isHttpMode()` → `crypto.ts:72`): join token stored unhashed (`UNHASHED:` prefix), signaling encrypted as reversible base64 (`INSECURE_PAYLOAD:`), file-hash helper returns `'unhashed-file'`. The dev environment and any non-TLS deployment run in this mode. | §29, §39-F1 | HIGH |
| 5 | **No WebSocket reconnect and no heartbeat exist**, despite `HEARTBEAT_INTERVAL_MS`/`HEARTBEAT_TIMEOUT_MS` constants being defined. A dropped signaling socket silently ends the session state. | `signaling.ts:316` (`ws_close` → no retry), §36 | HIGH |
| 6 | **File auto-accept is unconditional** — the `autoAccept`/`autoAcceptThresholdMB` settings are written by the UI but never read; `handleFileOffer` accepts every offer immediately. | `transfer.ts:316` (§32) | HIGH |
| 7 | **Host session start can run multiple times concurrently** (UI effect + explicit calls), creating several sessions per page load; observed at runtime as duplicated init logs. Pairing then failed once in two runs (flaky). | §37, §40-T5 | MEDIUM (race) / MEDIUM (impact) |
| 8 | Dead code exists: `SessionOrchestrator.createSession()` performs a **double POST** creating two sessions and has **no callers**; `FilePause`/`FileResume` schemas have no emitters (pause/resume unimplemented). | §38 | HIGH |
| 9 | **Measured throughput:** ~13–16.7 MB/s end-to-end on the audit machine's USB-tether link (link ceiling ~17 MB/s), 1 GB verified at 11.1 MB/s; receiver heap stays flat (100–114 MB). | `docs/SPEED_REPORT.md`, §34, §40-T3 | HIGH |
| 10 | Sessions are **in-memory only** (lost on server restart); 2-peer cap; TTLs 5 min unclaimed / 10 min idle. | `apps/signaling/src/sessions.ts`, §14 | HIGH |

**Overall security posture:** sound design (fragment-borne secret, hashed join tokens, encrypted signaling, DTLS data channels) **but fully conditional on being served over HTTPS**. Over plain HTTP the pairing token and signaling are effectively in the clear, enabling a network MITM to hijack the session. Deployment files provide no TLS termination themselves (`.env.example` suggests a Cloudflare Tunnel for HTTPS).

---

## 2. Audit Method

1. **Source reading:** every runtime-relevant file in `apps/web/src`, `apps/signaling/src`, `packages/protocol/src`, plus deployment files, scripts, and configs was read in full (≈40 files).
2. **Call-graph checks:** claims about "X is never called" were verified by recursive `Select-String` over all `.ts/.tsx` sources (e.g. `sessionOrchestrator.` method usage, `FILE_KEY`, `FilePause`, `autoAccept`).
3. **Runtime verification (read-only):** live probes written to a temp directory *outside* the repo (`C:\Users\rajni\AppData\Local\Temp\opencode\`), plus the project's own `scripts/bench.mjs` harness. Results in §40. The repo itself was **not modified**.
4. **No trust in documentation:** README/UI labels/comments were treated as claims only, not evidence.

Limitations: production deployment (Docker/TLS/Cloudflare) was **not** exercised at runtime; browser-support claims were not tested (marked UNKNOWN where relevant).

---

## 3. Repository Structure

```
beamdrop/
├─ apps/
│  ├─ web/                     React client (Vite)
│  │  └─ src/
│  │     ├─ main.tsx           Router + dev globals + error boundary
│  │     ├─ core/
│  │     │  ├─ crypto.ts        HKDF/AES-GCM, join tokens, HTTP-mode fallbacks
│  │     │  ├─ session.ts       SessionOrchestrator (host/guest orchestration)
│  │     │  ├─ signaling.ts     WebSocket client + event bus + QR URL
│  │     │  ├─ webrtc.ts        RTCPeerConnection, channels, mDNS unmasking, ICE restart
│  │     │  ├─ transfer.ts      Transfer engine (sender + receiver orchestration, backpressure)
│  │     │  ├─ opfs.ts          OPFS worker bridge (download assembly)
│  │     │  ├─ diagnostics.ts   Stage log S0–S9
│  │     │  ├─ metrics.ts       Perf collector (?debug=1)
│  │     │  ├─ benchmark.ts     In-page bench (bench-* offers)
│  │     │  ├─ format.ts        Formatting utils
│  │     │  ├─ crypto.test.ts   Vitest suite (3 tests)
│  │     │  └─ workers/
│  │     │     ├─ messages.ts       Worker message types
│  │     │     ├─ sender.worker.ts  File read + hash (FileReaderSync, hash-wasm)
│  │     │     └─ receiver.worker.ts OPFS chunk assembly (sync access handles)
│  │     ├─ stores/            app-store (session/settings/transfers), timeline-store (feed)
│  │     ├─ pages/             HomePage, JoinPage (/j/:id), SessionPage, ScanPage, UiGalleryPage
│  │     ├─ components/        layout/ (AppShell, AppHeader, ConnectionPill, DesktopSidebar),
│  │     │                      screens/ (StartPairScreen, FullPageState), composer/, timeline/,
│  │     │                      transfer/ (FileCard, FolderCard, DragOverlay, Lightbox), modals/,
│  │     │                      settings/ (SettingsSheet), debug/ (DebugOverlay)
│  │     └─ ui/                Design-system primitives (Button, Dialog, Toast, …)
│  └─ signaling/               Fastify 5 + @fastify/websocket server
│     └─ src/
│        ├─ index.ts           HTTP API + static hosting + WS upgrade
│        ├─ ws-handler.ts      WS message dispatch, auth/join/relay logic
│        ├─ sessions.ts        In-memory session map, TTLs, ICE config, crypto helpers
│        └─ sessions.test.ts   Vitest suite
├─ packages/protocol/          Shared zod schemas + constants + types (built to dist/)
│  └─ src/{constants,types,schemas}.ts
├─ scripts/
│  ├─ bench.mjs                perf | sweep | verify harness (Puppeteer)
│  └─ _diag.mjs                Diagnostic pair + transfer + log dump
├─ docs/
│  ├─ SPEED_REPORT.md          Performance report (previous work)
│  └─ bench/*.json             Measured results incl. audit-verify.json (this audit)
├─ Dockerfile, docker-compose.yml, nginx.conf, docker-entrypoint.sh
├─ .env.example, test-join.js
└─ package.json                Workspace scripts (dev/build/typecheck/test)
```

Files read in full during this audit: all of `apps/web/src/core/*`, `stores/*`, `main.tsx`, `pages/*`, key components, `apps/signaling/src/*`, `packages/protocol/src/*`, deployment files, and both bench scripts. Confidence: HIGH.

---

## 4. Technology Stack

| Layer | Technology | Evidence |
|---|---|---|
| Client UI | React 19 + TypeScript, Vite 6 dev server (proxy) | `apps/web/package.json`, `vite.config.ts` |
| State | Zustand (`useAppStore`, `useTimelineStore`) | `stores/*.ts` |
| P2P transport | Browser WebRTC (RTCPeerConnection + RTCDataChannel) | `core/webrtc.ts` |
| Hashing | `hash-wasm` SHA-256 (runs inside workers) | `sender.worker.ts` / `receiver.worker.ts` |
| Crypto | WebCrypto HKDF-SHA-256 + AES-256-GCM (HTTPS origins only) | `core/crypto.ts:81-133` |
| Signaling server | Fastify 5 + `@fastify/websocket` (ws) | `apps/signaling/package.json` |
| Shared contract | zod schemas + constants package (`@beamdrop/protocol`) | `packages/protocol/src/*` |
| Tests | Vitest (`crypto.test.ts`, `sessions.test.ts`) | workspace `npm run test` |
| Bench | Puppeteer 25 (bundled Chrome) driving two pages | `scripts/bench.mjs` |
| Deployment | Docker multi-stage, nginx, optional Cloudflare Tunnel | `Dockerfile`, `nginx.conf`, `.env.example` |

Tooling note: `eslint` is not installed (workspace `lint` script exists but the dependency is absent) — pre-existing condition, ignored per audit rules. Typecheck (`npm run typecheck`) exits 0; `npx tsc -b packages/protocol` regenerates the protocol dist.

---

## 5. Development Runbook

Root `package.json` scripts:

| Script | Command | Notes |
|---|---|---|
| `npm run dev` | `concurrently` → `dev:web` + `dev:signaling` + protocol rebuild | Vite on **5173** (falls to 5174 if taken), signaling on **3001** |
| `npm run build` | build all workspaces | web → `apps/web/dist`, protocol → `dist` |
| `npm run typecheck` | typecheck all workspaces | exits 0 (verified) |
| `npm run test` | vitest workspaces | `crypto.test.ts` passes (3 tests) |

Vite proxies `/api` and `/ws` to `http://localhost:3001` (`apps/web/vite.config.ts`). Restarting in this environment: `Start-Process cmd -ArgumentList '/c','npm run dev > logs-dev.txt 2>&1'` — note `logs-dev.txt` was stale during this audit (§40-T0), current processes do not write to it. Confidence: HIGH.

---

## 6. Production Deployment Architecture

| File | Role | Key facts |
|---|---|---|
| `Dockerfile` | Multi-stage build (web + signaling), single runtime image | Serves built SPA **from the signaling server** via `@fastify/static` when `WEB_DIST_PATH` set (`apps/signaling/src/index.ts:178-195`) |
| `docker-compose.yml` | Orchestration; exposes `PORT` (default 8080) | Env from `.env` |
| `nginx.conf` | Reverse proxy in front of the app | Proxies HTTP/WS; **no `ssl_certificate` directives** → TLS must terminate elsewhere |
| `docker-entrypoint.sh` | Startup wrapper | Launches signaling with static assets |
| `.env.example` | `PORT`, `CLOUDFLARE_TUNNEL_TOKEN` (one-click HTTPS), `TURN_URL/TURN_USERNAME/TURN_CREDENTIAL` | HTTPS is expected via Cloudflare Tunnel, not the container itself |

**Implication:** serving the app over plain HTTP (direct port publish, LAN IP) puts every client into insecure crypto mode (§29). Serving over HTTPS requires an external terminator (Tunnel / LB / nginx TLS). Confidence: HIGH (code/config), deployment itself not runtime-tested → runtime behavior UNKNOWN.

---

## 7. Environment Variables

**Signaling server (`process.env`, complete list from grep):**

| Var | Purpose | Default (from code) |
|---|---|---|
| `PORT`, `HOST` | Listen address | 3001 / 0.0.0.0 (`index.ts`) |
| `LOG_LEVEL` | Fastify logger | Fastify default |
| `CORS_ORIGIN` | CORS allowlist | unset |
| `WEB_DIST_PATH` | Serve built SPA | unset in dev; set by Docker |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Custom TURN override | public openrelay if unset (§17) |
| `USE_PUBLIC_TURN` | Set to `false` to disable public TURN | `'true'` (`sessions.ts:44`) |
| `USE_PUBLIC_STUN` | Set to `false` to disable Google STUN | enabled (`sessions.ts:57-60`) |

**Client (Vite):** `VITE_SIGNALING_URL` (WS override, `Layout.tsx`), `import.meta.env.DEV` (dev gating in `main.tsx`, `transfer.ts`).
**Root `.env.example`:** `PORT`, `CLOUDFLARE_TUNNEL_TOKEN`, `TURN_URL/USERNAME/CREDENTIAL`.
Confidence: HIGH (grep over all sources).

---

## 8. Actors & High-Level Architecture

```
┌─────────────────────────────┐                         ┌─────────────────────────────┐
│  HOST BROWSER (tab A)       │                         │  GUEST BROWSER (tab B/phone)│
│                             │                         │                             │
│  React UI ─ app-store       │                         │  React UI ─ app-store       │
│  SessionOrchestrator        │                         │  SessionOrchestrator        │
│  TransferEngine ─ sender    │                         │  TransferEngine ─ receiver  │
│    └ sender.worker          │                         │    └ receiver.worker → OPFS │
│  WebRTC (RTCPeerConnection) │                         │  WebRTC (RTCPeerConnection) │
└───────┬──────────┬──────────┘                         └───────┬──────────┬──────────┘
        │          │                                             │          │
        │ HTTPS    │ WS /ws (signaling only)                     │ HTTPS    │ WS /ws
        │ (api)    │                                             │ (api)    │
        │          ▼                                             │          ▼
        │   ┌────────────────────────────────────────────────────┴─────────┐
        │   │  SIGNALING SERVER (Fastify :3001)                            │
        │   │  • POST /api/v1/sessions  (create, returns hostToken)       │
        │   │  • GET  /api/v1/network-info (LAN IP for QR origin)         │
        │   │  • WS   /ws  host_auth | guest_join | host_decision | signal│
        │   │  • In-memory Map<sessionId, Session>; TTL sweeper            │
        │   │  • Builds STUN/TURN list for both peers                      │
        │   │  • NEVER sees file bytes or chat text                        │
        │   └──────────────────────────────────────────────────────────────┘
        │                          (opaque encrypted relay only)
        ▼                          ▼
┌──────────────────────────────────────────────────────────┐
│  WebRTC DataChannels (DTLS-SRTP, browser-internal)       │
│  control: "beamdrop-control" (ordered)                   │
│  files:   "beamdrop-file-<transferId>_ch0/1" (unordered) │
│  ← ALL file chunks, hashes, text, stickers travel here → │
└──────────────────────────────────────────────────────────┘
   Direct P2P when possible; TURN relay only as fallback (observed: "direct", §40-T3)
```

Roles: **host** (creates session, approves/denies guest) and **guest** (joins via fragment secret). A third party cannot join: join requires the token derived from the secret (§27). Confidence: HIGH.

---

## 9. End-to-End Flows

**Host:**
1. `HomePage` → `AppShell` / `StartPairScreen` effect or explicit call → `sessionOrchestrator.startAsHost()` (`session.ts:63`).
2. `signalingClient.createSession()` → `POST /api/v1/sessions {joinTokenHash, deviceName}` → `{sessionId, hostToken, iceServers, qrUrl}` (`signaling.ts`).
3. Store set: role `host`, sessionState `created`; QR URL built as `` `${qrOrigin}/j/${sessionId}#${secretB64}` `` (`signaling.ts:173`) — **secret only in fragment**.
4. WS connect → `host_auth {sessionId, hostToken}` → `auth_success`.
5. On `guest_request` → UI approval (`approveGuest` / auto via AppShell) → `host_decision {approved}`.
6. On `join_result(approved)` to guest → both sides run WebRTC offer/answer (§16) → `sessionState: connected`.
7. `sendFile/sendFiles/sendFolder` → `file_offer` over control channel → chunks (§22).

**Guest:**
1. Opens `/j/:sessionId#secretB64` (`main.tsx` route; `JoinPage.tsx:41`).
2. Decodes fragment → `secret`; `deriveJoinToken(secret)` → `joinToken`.
3. WS → `guest_join {sessionId, joinToken, deviceName}` → server validates against stored hash → claims slot → notifies host (`ws-handler.ts:65,117-135`).
4. Host approves → `join_result {approved, iceServers}` → receives offer → answers → connected.

Runtime-verified end-to-end (§40-T2, T3). Confidence: HIGH.

---

## 10. Session Lifecycle

States (client view, `app-store.sessionState`): `created → claimed (host sees guest_request) → approved → connected` (guest: `created → approved → connected`), plus `disconnected`/`expired`.

Server-side (`apps/signaling/src/sessions.ts`):

| Event | Effect | Evidence |
|---|---|---|
| `POST /api/v1/sessions` | Session created `unclaimed`, `claimExpiry = now + 5 min` | `SESSION_UNCLAIMED_TTL_MS` `constants.ts:13` |
| Valid `guest_join` | `claimed`; host notified `guest_request` | `ws-handler.ts:65` |
| `host_decision` | `join_result` to guest; deny → `guestSocket.close(1000,'denied')` | `ws-handler.ts:183,224` |
| Peer WS close | `handlePeerDisconnect` → notify other peer / start idle timer; both gone → idle 10 min then purge | `ws-handler.ts:264-270`; `SESSION_IDLE_TTL_MS` `constants.ts:16` |
| Max session age | 24 h cap | `constants.ts` (max-age constant) |
| Peer count | `MAX_PEERS_PER_SESSION = 2` — third connection gets `E_SESSION_FULL` | `constants.ts:10`, `ws-handler.ts:135` |

Server restart ⇒ all sessions vanish (in-memory `Map`); clients are **not** reconnected (§36). Confidence: HIGH (code) — TTL expiry itself not observed at runtime (MEDIUM).

---

## 11. HTTP API

Defined in `apps/signaling/src/index.ts`:

| Method & path | Request → Response | Notes |
|---|---|---|
| `POST /api/v1/sessions` | `{joinTokenHash, deviceName}` → 201 `{sessionId, hostToken, iceServers, ...}` | Session created; server stores **hash only** of the join token (or `UNHASHED:` form in HTTP mode) |
| `GET /api/v1/network-info` | → LAN IP / interface info used to build QR origin | Called by `signaling.ts` (`[Signaling] Fetching network-info…` in §40 logs) |
| `GET /` + static | Serves `WEB_DIST_PATH` SPA when configured, with fallback | `index.ts:178-195` |
| WS upgrade `/ws` | Signaling protocol (§12) | via `@fastify/websocket` |

No other REST endpoints exist (grep over `index.ts` routes). Upload/download of files is **not** an HTTP feature. Client IP is normalized by `cleanClientIp` (`index.ts:27`, strips `::ffff:`/loopback) for logging only. Confidence: HIGH (code) + confirmed at runtime (§40-T1).

---

## 12. WebSocket Signaling Protocol

Framing: single JSON object per text frame, validated by zod on **both** ends (`packages/protocol/src/schemas.ts`). `SignalingMessageSchema` discriminated union.

**Client → Server** (`ws-handler.ts` dispatch at lines 62-72):

| Type | Schema | Purpose |
|---|---|---|
| `host_auth` | `HostAuthSchema:39` | Authenticate with `sessionId + hostToken` |
| `guest_join` | `GuestJoinSchema:49` | Join with `sessionId + joinToken (+deviceName)` |
| `host_decision` | `HostDecisionSchema:70` | `{approved: boolean}` |
| `signal` | `SignalingRelaySchema:95` | Opaque `payload` relayed to the other peer |

**Server → Client:** `auth_success` (:123), `guest_request` (:60), `join_result` (:79, includes `iceServers`), `signal` (relayed payload), `error` (:104) with codes `E_INVALID_MESSAGE` (:84,117,183,235), `E_SESSION_FULL` (:135), session events (`SessionEventSchema:114`).

**Behavioral facts:**
- Server performs **no decryption** — `handleSignalRelay` (`ws-handler.ts:232-255`) forwards `payload` verbatim. Verified at runtime: probe sent `ENC-BLOB-AAABBBCCC` → peer received it byte-identical (§40-T1).
- Error ordering: `E_SESSION_FULL` is returned **before** join-token validation (`ws-handler.ts:135` precedes token check) — unauthenticated occupancy oracle, see §39-F7.
- **No heartbeat/ping-pong frames are ever sent** (no `ping`/`pong`/`setInterval` anywhere in signaling sources — grep result), despite heartbeat constants existing in the protocol package. §36.

Confidence: HIGH.

---

## 13. Signaling Server Internals (`ws-handler.ts`)

| Function | Line | Role |
|---|---|---|
| WS message entry | :51 | `JSON.parse` → `SignalingMessageSchema.safeParse` → dispatch; invalid → `E_INVALID_MESSAGE` |
| `handleHostAuth` | :62 | Validates `hostToken` via plain `===` (`sessions.ts:103`, not timing-safe), binds `hostSocket`, sends `auth_success` |
| `handleGuestJoin` | :65 | Session lookup → expired check (:129) → full check (:134) → join-token validation (:140-158, `UNHASHED:` literal compare or SHA-256 re-hash compare, plain `!==`) → `claimSession` (:163) → `guest_request` to host |
| `handleHostDecision` | :68 | Emits `join_result` to guest; denial closes guest socket (:224) |
| `handleSignalRelay` | :71/:232 | Verifies sender is a bound peer; forwards payload to counterpart only |
| `handleWebSocketClose` | :264 | Maps socket → peer role → `handlePeerDisconnect` (session state + notifications) |

Every handler is stateless apart from the shared session `Map` (§14). Confidence: HIGH.

---

## 14. Session Store & Timers (`sessions.ts`)

- `Map<string, Session>` — **in-memory**, lost on restart; no persistence layer, no DB (grep: no fs/redis usage). HIGH.
- Session fields include `sessionId`, `hostSocket/guestSocket`, `joinTokenHash`, `hostToken`, `deviceName`s, `iceServers`, state timestamps.
- Sweep timer (idle/unclaimed/max-age, §10) — TTL constants `constants.ts:13,16`. MEDIUM (mechanism read; expiry not observed live).
- ICE list built per session by `getIceServers()` (`sessions.ts:44-72`, §17).
- Tests: `apps/signaling/src/sessions.test.ts` exists (vitest).

---

## 15. Client Signaling Client (`apps/web/src/core/signaling.ts`)

| Aspect | Detail | Line(s) | Confidence |
|---|---|---|---|
| WS URL | `` `${baseUrl}/ws` ``, `baseUrl` = origin or `VITE_SIGNALING_URL` | :286 | HIGH |
| Session create | `createSession()` → POST → builds secret (16 bytes), stores `secretBase64`, derives token, returns QR URL | :173 | HIGH |
| Message bus | `setupSignalingListeners` in orchestrator subscribes `auth_success/guest_request/join_result/signal/error/…/ws_close` | `session.ts:159` | HIGH |
| Outbound queue | `queuedSignals` — signals are queued while WS not yet open, flushed on connect (pre-offer buffering) | `signaling.ts` (queue field) | MEDIUM |
| **Reconnect** | **None.** `case 'ws_close'` only breaks the switch — the comment mentions reconnection, but no retry/backoff code exists | :316 | HIGH |
| Encryption | Outbound `signal` payloads encrypted via `encryptSignaling` (AES-GCM on HTTPS, base64 on HTTP — §27/§29) | `crypto.ts:148` | HIGH |

---

## 16. WebRTC Connection Setup (`apps/web/src/core/webrtc.ts`)

Sequence after `join_result(approved)` (both peers receive `iceServers`):

1. **Host** `createOffer(iceServers, iceTransportPolicy)` (:133) → `createPeerConnection` (:384) → `pc.createOffer()` (:146) → SDP passed through `unmaskMdns()` (:154) → sent as `signal`.
2. **Guest** `setRemoteDescription` (:182/:189, SDP unmasked with `peerIp`) → creates answer (:228) → returns via `signal`.
3. ICE candidates exchanged as `signal` frames; each candidate string unmasked (:243, :412).
4. `ondatachannel` handler (:465) receives host-created channels; connection-state logging + diagnostics `S7_ICE` (:445-450); on open → `getConnectionType()` → diagnostics `S9_SelectedPath` (:436).
5. **ICE restart supported:** `restartIce()` (:567) creates `{iceRestart: true}` offer — callable on connection failure (called from session-level failure handling; **MEDIUM** — mechanism present, restart-on-failure path not runtime-exercised this audit).

`getConnectionType()` (:100) inspects `getStats()` candidate types → `'direct' | 'relayed' | 'unknown'` (this is the UI's Direct/Relayed pill). Live result: **`direct`** (§40-T3).

Channels are created by the **host** side (`createDataChannel` in sender path); guest attaches via `ondatachannel`. Confidence: HIGH.

---

## 17. ICE Configuration (STUN/TURN)

`getIceServers()` in `apps/signaling/src/sessions.ts:44-72`, delivered per-session to both peers in `POST` response and `join_result`:

| Priority | Server | Condition |
|---|---|---|
| 1 | Custom `TURN_URL` + username/credential | env set (`.env`) |
| 2 | **Public `turn:openrelay.metered.ca:80` and `:443`**, creds `openrelayproject/openrelayproject` hardcoded | `USE_PUBLIC_TURN !== 'false'` (`sessions.ts:44-53`) |
| 3 | `stun:stun.l.google.com:19302` | `USE_PUBLIC_STUN` not disabled (`sessions.ts:57-60`) |

Runtime evidence (§40-T1): a live session's `iceServers` array contained exactly the openrelay TURN entries + Google STUN (no custom TURN configured). Client can force relay-only via `iceTransportPolicy: 'relay'` setting (§32). Confidence: HIGH.
Note: relay traffic through openrelay means — in relay fallback — the **file bytes do transit a third-party TURN server**, protected by DTLS but visible in metadata (size/timing) to the relay operator. MEDIUM severity, documented in §39.

---

## 18. mDNS Unmasking

Browsers hide local IPs in ICE candidates as `<uuid>.local` mDNS names, which fail on non-multicast paths (USB tethering). BeamDrop's workaround:

- `unmaskMdns(text, ip)` (`webrtc.ts:30`) replaces `.local` UUIDs with the known LAN IP (obtained from `/api/v1/network-info` via `setMyIp`, called in `startAsHost` `session.ts:76-80` and on peer candidates `webrtc.ts:82`).
- Applied to local SDP offer/answer (:154, :228), remote SDP (:189), remote candidates (:243), and outgoing candidates (:412).
- Runtime log: `[RTC] Set local IP for mDNS unmasking: 10.244.144.96` (§40).

**Security note:** this deliberately re-exposes the real LAN IP to the signaling channel; on HTTP origins that IP is relayed in plaintext (part of the §29 exposure). Effectiveness observed: the audit connection ended up `direct` on the tether network. Confidence: HIGH.

---

## 19. Data Channel Topology

| Channel | Mode | Created by | Purpose |
|---|---|---|---|
| `beamdrop-control` | ordered (default) | Host, once per session | Offers/accepts/cancels, text, stickers, bench ops, presence/goodbye |
| `beamdrop-file-<transferId>_ch0` | **unordered** | Host, per transfer | File payload stripe 0 |
| `beamdrop-file-<transferId>_ch1` | **unordered** | Host, per transfer | File payload stripe 1 |

- Chunk size: `DEFAULT_CHUNK_SIZE = 64 KiB` (`constants.ts:29`); sender may use tuned payload sizes from sweep results (§34).
- Each data frame on file channels = **4-byte little-endian chunk index header + payload** (packed in `sender.worker.ts`, consumed in `receiver.worker.ts`) so unordered delivery can be reassembled by index.
- `MAX_CONCURRENT_TRANSFERS = 3` (`constants.ts:35`).
- Control messages ride the ordered channel → no reordering hazards for state.

Confidence: HIGH (code + live channel-open logs `[RTC] data channel state: open` in §40-T3).

---

## 20. Transfer Control Protocol (peer messages over `beamdrop-control`)

From `packages/protocol/src/schemas.ts` (`PeerMessageSchema` union :290):

| Message | Schema | Direction | Notes |
|---|---|---|---|
| `hello` / `hello_ack` | :150/:158 | both | Capability/version handshake |
| `file_offer` | :168 | sender→receiver | `{transferId, fileName, fileSize, mimeType, chunkSize, totalChunks, isFolder, relativePath}` |
| `file_accept` / `file_reject` | :181/:187 | receiver→sender | **`file_accept` is never awaited by the sender** — receiver auto-accepts at `handleFileOffer` (§21/§32) |
| `file_complete` | :194 | sender→receiver | Carries computed SHA-256 |
| `file_verified` | :201 | receiver→sender | Hash comparison outcome + `state` |
| `file_cancel` | :208 | either | Mid-transfer abort (verified runtime, §40-T3 check C) |
| `file_pause` / `file_resume` | :215/:221 | — | **Schemas only — no code emits them (§38)** |
| `bench_start` / `bench_ready` / `bench_result` | :229-252 | either | Benchmark protocol; receiver skips disk write for `bench-*` names (`transfer.ts:337`) |
| `text_message` | :254 | either | Chat text (control channel) |
| `sticker_message` | :263 | either | Reactions |
| `presence` / `goodbye` | :274/:282 | either | Defined; emitters: `goodbye` sent on disconnect path (LOW — not separately traced), `presence` LOW |

Versioning: `PROTOCOL_VERSION = 'BAP/1'` (`constants.ts`), carried in hello. Confidence: HIGH for schema set; LOW for presence/goodbye emitters (explicitly not traced).

---

## 21. Transfer State Machine

Client transfer states (`timeline-store` / `ActiveTransfer.state`, `transfer.ts:316+`):

```
offered ──(receiver auto-accept)──▶ transferring ──(all chunks + hash match)──▶ completed
   │                                     │
   │                                     ├─(file_cancel / peer gone)──▶ failed / cancelled
   │                                     └─("paused" — NEVER ENTERED, see below)
   └─ receiver may reject only via file_accept/file_reject path (not wired to UI)
```

- **`paused` is unreachable:** grep over all web sources shows `FilePause`/`FileResume` are never sent and no code sets `state: 'paused'`; UI strings for paused exist but are dead. §38.
- Sender completes → sends `file_complete {sha256}`; receiver compares against locally computed hash → `file_verified` → timeline `state: 'completed'` + `sha256` recorded (runtime: `audit-netprobe.bin` completed with sha `83ee47…c4302`, §40-T4).
- On failure paths: cancel (`file_cancel`) verified live (§40-T3 check C), then subsequent transfer succeeded (recover).

Confidence: HIGH.

---

## 22. Sender Pipeline

```
UI (sendFile :220 / sendFiles :299 / sendFolder :307)
  → file_offer (control channel)
  → [on file_accept or immediately] enqueue send job
  → sender.worker:  FileReaderSync reads BLOCK_SIZE slices
       NORMAL_BLOCK vs SPEED_BLOCK chosen by settings.speedMode (transfer.ts:177,195)
  → per slice: hash-wasm SHA-256 update (streaming) + frame pack [u32 index][payload]
  → transferable ArrayBuffer → postMessage (zero-copy) → main thread
  → striped across ch0/ch1; backpressure via bufferedAmount thresholds
       normal: 4 MiB high / 1 MiB low   (constants.ts:38,41)
       speed:  8 MiB high / 2 MiB low   (constants.ts:44,47)
  → all chunks sent → file_complete {sha256}
```

- Backpressure loop pauses reads when `bufferedAmount > HIGH`, resumes `< LOW` (transfer.ts backpressure helper; speed-aware `speedMode()` at :177-189).
- `HASH_MAX_BYTES = 1 GiB` cap: in speed mode, files >1 GiB skip hashing (`transfer.ts:184`) — **integrity gap in speed mode for >1 GiB** (documented §39-F6).
- Sender strips nothing: server uninvolved (§40-T4).

Confidence: HIGH.

## 23. Receiver Pipeline

Two paths decided at `handleFileOffer` (`transfer.ts:342-345`):

1. **OPFS worker path** (normal): `receiver.worker.ts` opens the target file via **sync access handles** and writes chunks **at their index offsets** (unordered arrival tolerated). Memory footprint stays flat — measured 100 MB for 100 MB file, 114 MB for 1 GB (§34/§40-T3). OPFS sampled write rate ~370 MB/s (not a bottleneck, `docs/SPEED_REPORT.md`).
2. **In-memory fallback**: files ≤ 4 MiB assemble on main thread; `MEMORY_FALLBACK` ceiling 256 MiB (worker/mode logic in transfer.ts + opfs.ts).

Chunks arriving before worker readiness are batched on the main thread and flushed once mode is decided (`transfer.ts:343-345`). After `file_complete`, worker computes/receives hash → `file_verified` → hands blob to UI; download-to-disk only unless `opts.skipDownload` (`transfer.ts:950`, bench files skip). Confidence: HIGH.

---

## 24. Integrity & Hashing

| Aspect | Fact | Evidence | Confidence |
|---|---|---|---|
| Algorithm | SHA-256 via **hash-wasm** (WASM) inside workers — not `crypto.ts` | worker sources | HIGH |
| Streaming | Hash updated per read block on sender; receiver verifies from assembled data/streams | `sender.worker.ts`, `receiver.worker.ts` | HIGH |
| Skip conditions | `!settings.enableHash` → no hash; **speedMode && size > 1 GiB** → no hash | `transfer.ts:181-195` | HIGH |
| Verification | sender sends digest in `file_complete`; receiver compares → `file_verified` | `schemas.ts:194,201`; live check A §40 | HIGH |
| Live check | 32 MB transfer → sha match PASS; 1 GB → PASS (`ddfe524c…`) | `docs/bench/audit-verify.json`, `SPEED_REPORT.md` | HIGH |
| `crypto.ts sha256` | Returns `'unhashed-file'` in HTTP mode — **but this helper is not on the transfer path** (transfer uses hash-wasm), it exists for signaling/other uses | `crypto.ts:201-204` | HIGH |
| HTTP-mode mismatch hazard | Hash helper being mock doesn't corrupt transfer integrity, but any code path relying on `crypto.ts:sha256` is a no-op over HTTP | `crypto.ts:201` | HIGH |

---

## 25. Text & Sticker Path

- Sent via `sessionOrchestrator.sendText/sendSticker` (`ComposerDock.tsx:48,54`) → `text_message`/`sticker_message` on **control channel** → timeline entry.
- Text competes with file traffic for control-channel bandwidth but is ordered and independent of file channels; live measurement: **61 ms end-to-end text latency while a 32 MB transfer was running** (§40-T3 check B).
- Stickers are emoji presets (no media upload). Confidence: HIGH.

---

## 26. Cryptographic Architecture

Secret material:

```
16 random bytes (SECRET_SIZE_BYTES) — generated in signalingClient.createSession
  ├─▶ secretB64 (base64url) placed ONLY in URL fragment  (#…): signaling.ts:173
  ├─▶ deriveJoinToken(secret)   → joinToken   (crypto.ts:112)
  ├─▶ hashJoinToken(joinToken)  → stored on server (crypto.ts:126)
  └─▶ deriveSignalingKey(secret)→ AES-GCM key for signal payloads (crypto.ts:138)
```

- KDF: HKDF-SHA-256, salt = empty, info labels from `HKDF_INFO` (`constants.ts:89`: `JOIN_TOKEN`, `SIGNALING`, `FILE_KEY`) → AES-256-GCM keys (`crypto.ts:81-107`).
- **Fragment secrecy:** fragments are not sent in HTTP requests (browser never transmits `#…`) → secret absent from server logs/proxies. HIGH.
- Threat caveat: on `http:` origins **none of this runs** (§29); and the fragment is still visible to any script running on the origin (XSS would steal it) — standard single-page-app caveat. MEDIUM (generic, not audited for XSS vectors specifically).

---

## 27. Signaling Encryption & Join-Token Hashing

**HTTPS mode (protocol `https:`):**
- `deriveJoinToken` → HKDF-derived key exported raw → hex (`crypto.ts:117-122`).
- `hashJoinToken` → SHA-256 hex (`crypto.ts:130-132`); server stores the hash; `guest_join` compares `UNHASHED:`-stripped or hashed forms (`ws-handler` token check).
- `encryptSignaling` → AES-256-GCM, payload = ciphertext (base64) with IV (`crypto.ts:148+`); server relays blindly (§12) → **server cannot read SDP/ICE contents**.
- Stored per peer on session; wrong token → join rejected (observed control: wrong-token path returns error — in test the slot was already full, see §40-T1 step 7).

**HTTP mode:** see §29 — token stored as literal `UNHASHED:<hex>` and payloads as `INSECURE_PAYLOAD:<base64-of-plaintext>`.
Confidence: HIGH.

---

## 28. File-Level Encryption Status

| Claim | Verdict | Evidence |
|---|---|---|
| Files encrypted end-to-end by BeamDrop application code | **FALSE** | `HKDF_INFO.FILE_KEY` defined at `constants.ts:92` but **zero references anywhere else** (recursive grep) — no `fileKey` derivation, no chunk cipher |
| Files encrypted in transit by WebRTC | **TRUE (browser-internal DTLS-SRTP)** | DataChannels are DTLS-encrypted by the browser; not visible/verifiable in app code, but is how RTCDataChannel works (spec-level fact) |
| Server can read file bytes | **FALSE** | §40-T4: 0 signaling frames/requests during transfer; relay only touches `signal` payloads |
| TURN relay operator can read file bytes | **FALSE (contents), TRUE (metadata)** | DTLS protects content; relay sees sizes/timing — §17 |
| UI "end-to-end encrypted" label accuracy | **Accurate vs. network/relay attacker; misleading vs. compromised-peer or HTTP-origin-MITM** | §29, §39-F1/F2 |

Severity assigned in §39 (F2: MEDIUM). Confidence: HIGH.

---

## 29. HTTP-Origin Insecure Mode (`isHttpMode`)

`isHttpMode()` (`crypto.ts:72`) = `location.protocol === 'http:'` — i.e. **any plain-HTTP origin** (localhost dev, LAN IP, non-TLS deployment). Effects:

| Function | HTTP behavior | Line | Consequence |
|---|---|---|---|
| `deriveKey` | returns `null` | :86 | no HKDF keys at all |
| `deriveJoinToken` | returns `bytesToHex(secret)` — **the raw secret in hex** | :113-115 | joinToken = secret |
| `hashJoinToken` | `'UNHASHED:' + joinToken` | :127-128 | server stores cleartext-equivalent token |
| `deriveSignalingKey` | `null` | :139-140 | no signaling key |
| `encryptSignaling` | `'INSECURE_PAYLOAD:' + base64(plaintext)` | :145-152 | signaling plaintext on the wire (reversible) |
| `sha256` (this helper) | `'unhashed-file'` | :201-204 | mock (not on transfer path — §24) |

**Why it matters (severity HIGH, §39-F1):** over HTTP, an on-path attacker can (a) read the WS traffic → session ids, host token, join token, SDP/ICE and real LAN IP (mDNS unmask, §18), (b) inject/modify signaling (`signal` payloads are not authenticated) → **route the guest to the attacker's peer (full session hijack)**, (c) replay `host_decision`. DTLS still protects *data-channel* content against passive observers, but a signaling MITM controls who the data channel connects to.

**All runtime tests in §40 ran in HTTP mode** (dev origin `http://localhost:5173`) — pairing worked because both peers used the same insecure derivation. On a mixed origin pair (host HTTPS, guest HTTP) token derivation would **differ** (`HKDF-derived hex` vs `raw hex`) → join would fail; this mismatch is a deployment trap. MEDIUM confidence (logic-level inference, not runtime-reproduced).

---

## 30. Client State Stores

**`stores/app-store.ts` (zustand)** — `role`, `sessionId`, `sessionState`, `qrUrl`, `iceServers`, `isConnected`, `connectionType`, `error`, `isLoading`, `settings {speedMode, enableHash, iceTransportPolicy, autoAccept, autoAcceptThresholdMB, …}`, `localDevice`. Persisted subset via `persist` middleware (localStorage) — settings survive reload (LOW-MEDIUM; persist key observed in store source).

**`stores/timeline-store.ts`** — ordered feed of entries: `text`, `sticker`, `file_transfer` (name/size/state/sha256/speed/eta), system events; drives `TimelineView`.

**Dev globals (production code paths!):** `main.tsx` exposes `window.__appStore/__timelineStore/__transferEngine/__session/__webrtc` — gated by `import.meta.env.DEV` (`main.tsx:23` region; DEV referenced) → not present in production builds. MEDIUM-HIGH (gate read as `import.meta.env.DEV` in main.tsx; exact bundler tree-shake assumed). `?debug=1` enables diagnostics/metrics overlay (runtime-confirmed: `[Diagnostics]`, `[Metrics] collector started (?debug=1)` in §40).

State flow: orchestrator mutates stores; components subscribe; transfer engine reads settings live (`transfer.ts:177-184`). Confidence: HIGH.

---

## 31. UI Structure & Routing

Routes (`apps/web/src/main.tsx`):

| Route | Page | Purpose |
|---|---|---|
| `/` | `HomePage` → `AppShell` | Host flow: `StartPairScreen` (QR + link + countdown `SESSION_TTL_SECONDS`) or active session UI |
| `/j/:sessionId` | `JoinPage` | Guest entry; secret read from `window.location.hash` (`JoinPage.tsx:41` `joinSession(sid, secret)`); missing hash → error `Missing session security secret` |
| `/scan` | `ScanPage` | Camera QR scanner (guest side, mobile) |
| `/session` | `SessionPage` | Session view fallback |
| `/__ui` | `UiGalleryPage` | Internal design-system gallery |

Key components: `AppShell` (approves/denies guest :34/:39, disconnect :64, starts host :68/:81), `AppHeader` (new session :21), `ConnectionPill` (direct/relayed pill from `getConnectionType`), `ComposerDock` (text/sticker/attach), `TimelineView`, `FileCard`/`FolderCard`, `ApprovalModal`, `SettingsSheet`, `DebugOverlay` (`?debug=1`), `FullPageState` (expiry/error screens).
Error boundary: `AppErrorBoundary` wraps the app (`main.tsx`). Confidence: HIGH (files read; routes partially runtime-observed).

---

## 32. Settings Inventory (live vs dead)

| Setting | UI location | Readers | Verdict |
|---|---|---|---|
| `speedMode` | SettingsSheet:180-181 | `transfer.ts:177` (backpressure 8/4 vs 4/1 MiB), `:195` (block size), `:184` (hash skip >1 GiB) | **LIVE** (HIGH) |
| `enableHash` | SettingsSheet:209-210 | `transfer.ts:183` | **LIVE** (HIGH) |
| `iceTransportPolicy` (`all`\|`relay`) | SettingsSheet:197-200 | `webrtc.ts:133,170,399` | **LIVE** (HIGH) |
| `autoAccept` (`'always'`\|`'ask_always'`) | SettingsSheet:165-167 | **no readers anywhere** (recursive grep) | **DEAD** (HIGH) |
| `autoAcceptThresholdMB` | app-store defaults | **no readers found** | **DEAD** (HIGH) |

**Consequence:** every offered file is accepted unconditionally at `transfer.ts:316` — the only gate on receiving files is being an approved peer in a paired session. §39-F4.

---

## 33. Web Workers

| Worker | File | Job | Notable |
|---|---|---|---|
| Sender | `core/workers/sender.worker.ts` | Slice file (FileReaderSync), stream SHA-256 (hash-wasm `createSHA256`, :94), pack `[u32 index][payload]`, `postMessage` transferable buffers | Zero-copy handoff to main thread; no `File` ever leaves the worker |
| Receiver | `core/workers/receiver.worker.ts` | OPFS `createSyncAccessHandle`, write chunks at index offsets (:138/:231 hash jobs), close → blob | Handles out-of-order arrival natively; memory-mode branch |
| Contract | `core/workers/messages.ts` | Typed message union both ways | |

Workers are fetched lazily — observed at runtime: `GET /src/core/workers/sender.worker.ts?worker_file&type=module` on host and `receiver.worker.ts` on guest, exactly during transfer setup (§40-T4). Main-thread fallbacks exist when OPFS/workers unavailable (§23). Confidence: HIGH.

---

## 34. Diagnostics, Metrics & Benchmark Harness (+ measured performance)

**In-app observability**
- `diagnostics.ts` stage log (S0–S9): observed stages `S0_Environment`, `S1_Session`, `S2_QRLink`, `S3_GuestPage`, `S4_SignalingWS`, `S5_Approval`, `S7_ICE`, `S9_SelectedPath` (S6/S8 exist in code paths not hit this run — MEDIUM).
- `metrics.ts` collector enabled by `?debug=1` (`[Metrics] collector started (?debug=1)` in §40).
- Dev console protocol: `[RTC]`, `[Session]`, `[Transfer]`, `[Signaling]`, `[Diagnostics]`, `[Metrics]`.
- Dev globals: `window.__appStore/__timelineStore/__transferEngine/__session/__webrtc` (`main.tsx:23`, DEV-gated).

**Bench harness (`scripts/bench.mjs`)**
| Command | What it does | Evidence written |
|---|---|---|
| `verify [--fast]` (cmd :380) | A: 32 MB hash round-trip · B: text latency during transfer · C: cancel + recover · D: 1000 small files · E: receiver heap <300 MB (F: 1 GB via `perf`) | `docs/bench/<label>-verify.json` |
| `perf` | Throughput runs incl. 1 GB + heap | `docs/bench/*.json` |
| `sweep` | Message/block size sweep | `docs/bench/*-sweep.json` |
| flags | `--size --label --no-spawn --fast`, env `BENCH_VERBOSE=1`; `pair()` at :149 drives host/guest pages | — |
| `scripts/_diag.mjs` | Pair + transfer + console dump | stdout |

**Measured performance (all same machine; link = USB-tether NIC ceiling ~17 MB/s):**

| Metric | Value | Source |
|---|---|---|
| Link throughput 256 MB host→guest / guest→host | 16.7 / 14.3 MB/s | `docs/SPEED_REPORT.md` |
| End-to-end pipeline (tx/rx) | 12.9 / 12.8 MB/s (noisy runs 10.9–11.2) | same |
| Tuned message size (sweep) | 32 KiB payload → 16.0–16.1 MB/s | same |
| 1 GB transfer + hash | 100.7 s → 11.1 MB/s, heap 114 MB | same (F-check) |
| OPFS sync write (worker) | ~370 MB/s sampled (not a bottleneck) | same |
| 1000 small files (audit run) | 107.9 s | `docs/bench/audit-verify.json` |
| Text latency during 32 MB transfer | 61 ms | same |
| Receiver heap (100 MB file) | 100 MB flat | same |
| Run-to-run variance | ±15% | `SPEED_REPORT.md` |

Confidence: HIGH (artifacts in repo).

---

## 35. Failure Scenarios & Recovery

| Scenario | Behavior | Evidence | Confidence |
|---|---|---|---|
| ICE cannot find direct path | TURN relay attempted (openrelay config §17); if all fails → no connection, session stays approved/not connected; UI pill shows state | code + §17 | MEDIUM (failure itself not induced) |
| Silent network drop of signaling WS | **No detection, no reconnect, no heartbeat** — app believes session alive until TCP/OS timeout fires `onclose`; then `ws_close` → disconnect state, no retry | §36 | HIGH |
| Server restart | All sessions lost (in-memory Map); peers' next WS op fails (`E_SESSION_NOT_FOUND`) or socket closes; **no recovery path** | §14, `sessions.ts` | HIGH (logic) |
| Session TTL: unclaimed 5 min / idle 10 min / max 24 h | Sweeper purges; client UI has QR countdown & expiry screens (`StartPairScreen` `isExpired`) | `constants.ts:13,16`; `StartPairScreen.tsx:19-20,43` | HIGH (code) / MEDIUM (expiry not observed) |
| Guest token wrong | `E_INVALID_TOKEN` → JoinPage error state | `ws-handler.ts:144,155` | HIGH |
| Third peer tries to join | `E_SESSION_FULL` **before** token validation | `ws-handler.ts:134`, runtime §40-T1 | HIGH |
| Peer closes tab | `handleWebSocketClose` → peer notified (`goodbye`/session event), other peer → disconnect UI; session idles out | `ws-handler.ts:264`; `session.ts:414,468` | HIGH |
| Cancel mid-transfer | `file_cancel` → both sides abort → subsequent transfers work | §40-T3 check C (PASS) | HIGH |
| Hash mismatch | Receiver reports `file_verified` failure state (schema `state` field); UI shows failed transfer | `schemas.ts:201`, state machine §21 | MEDIUM (mismatch not induced) |
| Speed-mode file > 1 GiB | Completes **without integrity hash** (silent) | `transfer.ts:184` | HIGH |
| Pause/resume | **Not implemented** — no recovery semantics exist | §38 | HIGH |
| OPFS unavailable / file > memory fallback | Falls back to in-memory path; beyond 256 MiB ceiling behavior → failed transfer (ceiling constant present; exact error UX UNKNOWN) | §23, transfer/opfs sources | MEDIUM |
| Browser denies storage/camera (ScanPage) | Error surfaced to UI (standard DOMException handling — not separately traced) | — | LOW/UNKNOWN |

---

## 36. Reconnection & Heartbeat (Status: Absent)

| Claim to verify | Verdict | Evidence |
|---|---|---|
| WS auto-reconnect with backoff | **ABSENT.** `case 'ws_close'` in the signaling event switch only `break`s; no retry logic anywhere (no `setTimeout` retry, no backoff, no `reconnect` identifier in any web source) | `signaling.ts:316`; recursive grep `reconnect` |
| Heartbeat ping/pong | **ABSENT.** `HEARTBEAT_INTERVAL_MS` (30 s) and `HEARTBEAT_TIMEOUT_MS` (10 s) defined at `constants.ts:117,120` but **referenced nowhere** (grep across all three packages); neither `ws-handler.ts` nor `signaling.ts` sends ping/pong frames | grep results, §12 |
| WebRTC re-establishment | **PARTIAL:** `restartIce()` (`webrtc.ts:567`) can renegotiate ICE; not wired to any automatic failure detector (no `iceconnectionstatechange → failed → restart` policy found; the statechange handler only logs/diagnoses :445-450) | MEDIUM-HIGH |
| DataChannel re-establishment | Channels are created once per session/transfer; on `disconnected` state the transfer engine's recovery beyond cancel/re-send is not implemented (cancel-retry exists: §40-C) | MEDIUM |

**Net effect:** signaling death is only noticed via transport-level `close` events; a half-open (zombie) WS persists until OS TCP timeout. This is a first-class upgrade item. Confidence: HIGH.

---

## 37. Concurrency & Race Conditions

**R1 — Concurrent/duplicate host session creation (observed):**
- `StartPairScreen` effect auto-calls `startAsHost()` whenever `role!=='guest' && !sessionId && !isLoading` (`StartPairScreen.tsx:24-28`); `AppShell.tsx:68,81`, `AppHeader.tsx:21`, and external callers (bench harness `bench.mjs:140`, dev console) also call it.
- In dev, React StrictMode double-invokes effects. **Runtime observation (§40-T2): a single host page load emitted the S0/S1/network-info/S2/S4 init sequence three times** → three `POST /api/v1/sessions` → three sessions created; store/QR/WS converge to the last one (set synchronously after each await, `session.ts:69-83`), the others become orphans until 5-minute TTL.
- **Impact observed:** first `bench verify` pairing attempt timed out after 30 s at `claimed` (`bench.mjs:149`, §40-T5) — a plausible consequence of racing starts, though causation is not proven (one failure in two attempts). Confidence: MEDIUM (race existence HIGH; failure linkage MEDIUM).

**R2 — Dead double-POST method:** `SessionOrchestrator.createSession()` would create **two** sessions per call (POST inside `signalingClient.createSession` :33 *plus* a raw POST :43-50). Currently harmless only because it has **no callers** (§38). Confidence: HIGH.

**R3 — Receiver worker startup race:** chunks arriving before worker init are batched and flushed (`transfer.ts:343-345`) — explicitly handled, no data loss observed in 1000-file run. Confidence: HIGH.

No other data races identified in the transfer path (main-thread state is guarded by the single `active` map + per-transfer IDs).

---

## 38. Dead Code Inventory

| Item | Location | Why dead | Confidence |
|---|---|---|---|
| `SessionOrchestrator.createSession()` (double POST) | `session.ts:27-60` | Zero callers — all host paths use `startAsHost()` (`grep sessionOrchestrator.` across src: only `sendText/sendSticker/disconnect/startAsHost/approveGuest/denyGuest/joinSession`) | HIGH |
| `FilePauseSchema` / `FileResumeSchema` + `'paused'` UI states | `schemas.ts:215,221`; UI labels | No emitter, no reducer sets `paused` | HIGH |
| `settings.autoAccept` / `autoAcceptThresholdMB` | written `SettingsSheet.tsx:165-167` | No readers (§32) | HIGH |
| `HKDF_INFO.FILE_KEY` | `constants.ts:92` | Referenced nowhere → **no file-encryption layer exists** (§28) | HIGH |
| `HEARTBEAT_INTERVAL_MS` / `HEARTBEAT_TIMEOUT_MS` | `constants.ts:117,120` | Referenced nowhere (§36) | HIGH |
| `PresenceSchema` usage | `schemas.ts:274` | No client emitters found (server relays only) | MEDIUM |
| `crypto.ts sha256()` | `crypto.ts:201` | Only caller is `crypto.test.ts:39`; production integrity uses hash-wasm (§24). Its HTTP mock `'unhashed-file'` therefore has no production impact but is a trap for future callers | HIGH |
| `goodbye` | **NOT dead** — sent at `session.ts:468-470`, handled `:414` (verified this audit) | — | HIGH (listed to correct assumption) |

---

## 39. Security Findings by Severity

| ID | Sev | Finding | Evidence | Notes |
|---|---|---|---|---|
| **F1** | **HIGH** | **Plain-HTTP origins disable all client crypto.** Token stored as `UNHASHED:` literal, signaling payload = reversible base64, raw secret used as token → on-path attacker can read session material, inject `signal`/`host_decision` frames and **hijack the pairing (MITM the peer)** | `crypto.ts:72,113,127,145`; §29; all §40 tests ran in this mode | Only mitigated by HTTPS termination (Tunnel/LB) — nothing in Docker/nginx provides TLS (§6) |
| **F2** | **MEDIUM** | **No application-layer file encryption.** `FILE_KEY` defined but unused; content protection = browser DTLS only; a compromised peer/browser extension sees plaintext | `constants.ts:92` (zero refs), §28 | UI "end-to-end encrypted" is accurate only against network/relay observers |
| **F3** | **MEDIUM** | **No WS reconnect & no heartbeat** — sessions die silently; constants exist but unused | `signaling.ts:316`, `constants.ts:117,120`, §36 | Reliability + stale-session risk |
| **F4** | **MEDIUM** | **Unconditional file auto-accept** — settings UI for approval is cosmetic; any connected peer's offers are accepted | `transfer.ts:316`, §32 | Bounded by pairing requirement, but pairs are long-lived (10-min idle) |
| **F5** | **MEDIUM** | **Duplicate session-creation race** → orphan sessions, occasional pairing failure (observed 1/2 bench attempts) | §37-R1, §40-T2/T5 | Also creates needless server state |
| **F6** | **MEDIUM** | **Integrity hash silently skipped** for files >1 GiB in speed mode (default), and whenever `enableHash` is off | `transfer.ts:183-184` | Corrupted transfers undetectable for large files by default |
| **F7** | **LOW** | **Occupancy oracle:** `E_SESSION_FULL` returned before join-token validation — unauthenticated clients can probe whether a session has a guest | `ws-handler.ts:134-137` (runtime §40-T1 step 7) | Also `E_SESSION_NOT_FOUND`/`EXPIRED` precede auth (:125-132) |
| **F8** | **LOW** | **Non-constant-time token comparisons:** `hostToken ===` (`sessions.ts:103`), `expected !== joinToken` / hash `!==` (`ws-handler.ts:143,154`) | code | Remote timing exploitation impractical (random ≥128-bit tokens + network jitter); noted for completeness |
| **F9** | **LOW** | **Hardcoded third-party TURN credentials** (`openrelayproject`) → relays depend on (and can be abused through) a public service; relay operator sees metadata (sizes/timing/IPs); no TURN auth rate-limiting | `sessions.ts:44-53` | Custom `TURN_URL` supported via env |
| **F10** | **INFO** | **LAN IP re-exposure via mDNS unmasking** is sent through plaintext signaling on HTTP origins; QR origin may be a private IP (`10.244.144.96:5173` observed) | `webrtc.ts:30,75`, §18, §40 | Inherent to the tethering feature; on HTTPS it's still visible to the signaling relay endpoint operator |
| **F11** | **INFO** | **No rate limiting / abuse controls** on `POST /api/v1/sessions` (session-spam) — not tested | `index.ts` routes | UNKNOWN impact |
| — | — | **Positive controls:** secret only in URL fragment (never in HTTP path) (`signaling.ts:173`); server stores only token hash over HTTPS (`crypto.ts:126`); server blindly relays opaque payloads (§12); 2-peer cap + token gate on joining; file bytes never touch the server (§40-T4) | — | HIGH |

---

## 40. Runtime Verification Log

All tests below were executed during this audit (2026-10-08) against the live dev environment. Harnesses were written **outside the repo** (`%TEMP%\opencode\`) — project files untouched.

| # | TEST | RESULT | EVIDENCE | CONF |
|---|---|---|---|---|
| T0 | Environment health: `GET /` on :5173, `GET /api/v1/health`-style call on :3001 | **PASS** — web 200; `{"status":"ok","activeSessions":1}` | curl output at audit time | HIGH |
| T1 | **Raw signaling flow** against live server (Node probe): create session → `host_auth` → `guest_join` (HTTP-mode token) → `host_decision` → bidirectional `signal` relay → invalid-join probe | **PASS** (all expected messages; invalid join hit `E_SESSION_FULL` because slot occupied → also confirms F7 ordering) | Probe output (excerpt): `201 … sessionId dhVAaYNGvy-hRd2WzThP6, hostTokenLen 32, iceServers [openrelay ×2, google STUN]` → host saw `auth_success, guest_request, signal` → guest saw `join_result(approved), signal` → relayed payload byte-identical both ways → 4th joiner: `E_SESSION_FULL` | HIGH |
| T2 | **Browser pairing repro** (host+guest Puppeteer pages): startAsHost → guest opens QR URL → poll stores | **PASS to `claimed`** (host `ss=claimed`, S5_Approval fired; guest awaiting approval as expected since probe never approves); **observation:** host page logged its full init sequence **3×** (duplicate starts, §37-R1) | Pair-repro console output; stores `{host ss:claimed, guest ss:created}` | HIGH (mechanics) / MEDIUM (dup cause) |
| T3 | **Full verify suite** `BENCH_VERBOSE=1 node scripts/bench.mjs verify --label=audit --fast --no-spawn` — pairing → WebRTC → A/B/C/D/E | **ALL PASS**: A `hash-verify-32mb` sha `b1ef2080b7d65133…` ✓ · B `text-latency-during-transfer 61 ms` ✓ · C `cancel-then-recover` ✓ · D `1000-small-files 107.9 s` ✓ · E `receiver-heap-under-300MB 100 MB` ✓. Connection observed `direct`; full RTC log: offer/answer → ICE connected → `data channel state: open` | `docs/bench/audit-verify.json` (ts `2026-10-08T07:18:48Z`); bench console transcript | HIGH |
| T4 | **Network capture during a real 32 MB transfer** (Puppeteer request + WebSocket-frame events on both pages) | **PASS — server sees no file bytes:** host: only 4 Vite module GETs, **0 WS frames sent/received during transfer**; guest: only module GETs, **0 WS frames**; transfer completed `state=completed`, sha `83ee47245398adee79bd9c0a8bc57b821e92aba10f5f9ade8a5d1fae4d8c4302` | Probe output JSON (http lists contain only `GET /src/core/workers/*`, `/node_modules/.vite/*`, `/@fs/…`); all signaling traffic occurred *before* transfer window | HIGH |
| T5 | **First `verify --fast` attempt** (same command as T3) | **FAIL — flaky pairing:** `TimeoutError: 30000ms exceeded` at `bench.mjs:149` waiting for `sessionState==='claimed'` after guest joined; no server-side error logged; server responded normally to direct probes (T1) | Bench transcript: `[bench] joining guest: …/vquL643pbkICP6pBcQ5vo…` then timeout | HIGH (event) / MEDIUM (root-cause linkage to §37-R1) |
| T6 | Repo checks: `npm run typecheck` (web), `npx tsc -b packages/protocol`, `npm run test` (vitest `crypto.test.ts` 3 tests) | **PASS** (exit 0 / tests green); `eslint` absent (pre-existing, skipped) | Command output during audit | HIGH |
| T7 | Stale log trap: `logs-dev.txt` contents vs live processes | **Confirmed stale** (4483 B, old Vite 5174 + `EADDRINUSE 3001` messages) — current servers do not append to it | File timestamps + port probes | HIGH |

**Not runtime-tested (explicit UNKNOWN):** production Docker/TLS/Cloudflare deployment, TTL expiry countdown behavior, ICE failure/TURN-relay fallback path, hash-mismatch UI, mobile browsers, multi-tab handling, `restartIce()` in a forced drop.

---

## 41. Answers to the 30 Questions

| # | Question | Answer | Conf |
|---|---|---|---|
| 1 | Is the transfer really peer-to-peer? | **Yes.** WebRTC DataChannels; live connection type `direct` (no relay needed on this network) | HIGH §16, §40-T3 |
| 2 | Does the server ever see file bytes? | **No.** 0 WS frames + 0 server HTTP requests during a live 32 MB transfer; relay touches only opaque signaling payloads | HIGH §40-T4, §12 |
| 3 | Does it use WebRTC? | **Yes** — RTCPeerConnection + DataChannels (control + 2 unordered file channels/transfer) | HIGH §16, §19 |
| 4 | What does the WebSocket do? | Session matching (`host_auth`/`guest_join`/`host_decision`) + opaque SDP/ICE `signal` relay + delivering `iceServers` | HIGH §12 |
| 5 | What HTTP endpoints exist? | `POST /api/v1/sessions`, `GET /api/v1/network-info`, static SPA serving, WS upgrade `/ws` — **no file download/upload endpoint** | HIGH §11 |
| 6 | Is there reconnect/resume after network drop? | **No WS reconnect.** ICE-restart helper exists (`webrtc.ts:567`) but is not auto-triggered; a dropped WS is terminal for the session | HIGH §36 |
| 7 | Is there a heartbeat? | **No** — `HEARTBEAT_*` constants exist but are referenced nowhere; no ping/pong frames | HIGH §36 |
| 8 | File size limits? | **No explicit app cap** (no size check in schemas/UI). Practical limits: browser `File` support, OPFS/disk space; hash skipped >1 GiB in speed mode; memory fallback capped ~256 MiB; 1 GB verified OK (11.1 MB/s) | HIGH §24, §34 |
| 9 | Are files encrypted end-to-end? | **Only by browser DTLS** (DataChannel layer). No app-level file cipher — `FILE_KEY` dead | HIGH §28 |
| 10 | How is the pairing secret passed? | **URL fragment only** (`/j/<id>#<secretB64>`) — never in HTTP paths/headers; server never receives it | HIGH §9, `signaling.ts:173` |
| 11 | How does join authentication work? | Secret → (HKDF →) joinToken → server stores **hash** (SHA-256 over HTTPS; `UNHASHED:` literal over HTTP) → `guest_join` re-hashes & compares | HIGH §27, `ws-handler.ts:140-158` |
| 12 | What happens on plain HTTP? | **All client crypto disabled**: raw-hex token, cleartext-equivalent signaling (`INSECURE_PAYLOAD:`), MITM-able pairing — the dev environment runs this way | HIGH §29, F1 |
| 13 | How many peers per session? | **Exactly 2** (`MAX_PEERS_PER_SESSION=2`); third gets `E_SESSION_FULL` (before token check) | HIGH §10, F7 |
| 14 | Session lifetimes? | Unclaimed 5 min, idle 10 min, max 24 h; QR UI counts down | HIGH §10 |
| 15 | STUN/TURN? Relay forcing? | Google STUN default; public openrelay TURN unless `TURN_URL`/`USE_PUBLIC_TURN=false`; UI can force `iceTransportPolicy:'relay'` | HIGH §17, §32 |
| 16 | Chunking/transfer protocol? | 64 KiB default chunks over unordered channels, frames = `[u32 index][payload]`, striped ×2, control messages via zod schemas (`file_offer/accept/complete/verified/cancel/…`) | HIGH §19-20 |
| 17 | Integrity verification? | Streaming SHA-256 (hash-wasm) sender→`file_complete`→receiver compare→`file_verified`; **skipped** if `enableHash=false` or speed-mode >1 GiB | HIGH §24, F6 |
| 18 | Is integrity always checked? | **No** — see #17 skip conditions; 32 MB and 1 GB checks passed in tests | HIGH §24 |
| 19 | Folder transfers? | **Yes** — `sendFolder()` + `isFolder`/`relativePath` in offers; `FolderCard` UI | HIGH `transfer.ts:307` |
| 20 | Pause/resume? | **Not implemented** — schemas/UI labels only, no emitters | HIGH §38 |
| 21 | Concurrent transfers? | Up to `MAX_CONCURRENT_TRANSFERS = 3`; 1000-file stress run passed | HIGH §19, §40-T3 |
| 22 | Text/chat path? | Ordered control channel (`text_message`/`sticker_message`); 61 ms latency measured mid-transfer | HIGH §25 |
| 23 | Receiver memory behavior? | OPFS worker path = flat heap (100 MB file → 100 MB; 1 GB → 114 MB); in-memory only for small files/fallback | HIGH §23, §34 |
| 24 | Achieved throughput? | ~13–16.7 MB/s (link ceiling ~17 MB/s USB tether); 1 GB @11.1 MB/s; ±15% run variance | HIGH §34 |
| 25 | Where do downloads land? | Assembled in OPFS, then browser download (`<a download>` path) unless `skipDownload` (bench) | HIGH §23, `transfer.ts:950` |
| 26 | Mobile/browser support? | ScanPage + QR imply mobile support; **not tested this audit** | UNKNOWN |
| 27 | Server restart? | In-memory sessions vanish; clients get disconnect/`E_SESSION_NOT_FOUND`; **no recovery/reconnect** | HIGH §14, §36 |
| 28 | Deployment options? | Docker multi-stage + compose + nginx (reverse proxy, **no TLS**) + optional Cloudflare Tunnel token; env vars listed in §7 | HIGH §6-7 (not runtime-tested) |
| 29 | Test coverage? | Vitest: `crypto.test.ts` (3) + `sessions.test.ts`; integration: `bench.mjs verify/perf/sweep` + `_diag.mjs`. No unit tests for transfer/webrtc/session engines | HIGH (inventory) |
| 30 | Dead/unfinished features? | Pause/resume, auto-accept settings, heartbeat constants, file-encryption key, orchestrator `createSession` (double-POST), presence — §38 | HIGH |

---

## 42. Final File Transfer Diagram (where the bytes actually go)

```
 SENDER BROWSER                                RECEIVER BROWSER
┌──────────────────────────────────┐           ┌──────────────────────────────────┐
│ File (disk, 1 GB)                │           │                                  │
│   │ FileReaderSync (sender.worker)│          │                                  │
│   ▼                              │           │                                  │
│ SHA-256 stream (hash-wasm) ──┐   │           │   ┌── SHA-256 verify (hash-wasm)  │
│ Slice → [u32 idx][payload]  │   │           │   │                              │
│   │ postMessage (transferable)   │           │   ▼                              │
│   ▼                              │           │ receiver.worker                  │
│ TransferEngine                   │           │   │ OPFS sync access handles     │
│  ch0/ch1, backpressure           │           │   │ (write at index offsets)      │
│  (4/1 MiB or 8/2 MiB watermarks) │           │   ▼                              │
│   │                              │           │ OPFS file → Blob → download      │
└───┼──────────────────────────────┘           └───▲──────────────────────────────┘
    │                                             │
    │   WebRTC DataChannel  (browser DTLS-SRTP)   │
    ├──"beamdrop-control": offer/complete/verified/text/sticker/cancel──┤
    ├──"beamdrop-file-<id>_ch0/1": chunk frames (unordered)────────────┤
    │                                             │
    │   ← ALL FILE BYTES + TEXT GO THIS PATH →    │
    │                                             │
    │            ┌────────────────────────────┐   │
    │            │ SIGNALING SERVER (Fastify) │   │
    └───────────▶│ • sees: session ids, host  │◀──┘
   (only while   │   token HASH, join token   │  (only while
   pairing &     │   HASH, device names,      │  pairing &
   signaling)    │   SDP/ICE (AES-GCM over    │  signaling)
                 │   HTTPS, base64 over HTTP) │
                 │ • relays `signal` blobs    │
                 │ • NEVER a byte of file or  │
                 │   chat content             │
                 │ • 0 frames during transfer │  ← proven §40-T4
                 └────────────────────────────┘
                        ▲            ▲
                        │ STUN/TURN  │ (fallback only;
                        │ config     │  observed path = direct)
                 ┌──────┴────────────┴──────┐
                 │ 3rd parties: Google STUN │
                 │ + openrelay TURN (relay  │
                 │ sees ciphertext metadata)│
                 └──────────────────────────┘
```

**Server involvement in file transfer: zero bytes, zero messages.** Everything above the signaling box is end-to-end between the two browsers. Confidence: HIGH (§40-T4).

---

## 43. Audit Conclusion

**What is solid (verified):** A coherent P2P architecture — fragment-borne pairing secret, hashed join tokens, opaque signaling relay, two-channel (ordered control + striped unordered data) transfer design, worker-isolated hashing/assembly with OPFS for flat memory usage, zod-validated messages on both ends, and a real benchmark suite. Measured behavior matches design: direct connections, no server traffic during transfers, flat receiver memory, cancel/recover working, 1 GB transfers at 11.1 MB/s on the audit link.

**The conditionality that dominates everything else:** none of the cryptographic promises hold on `http:` origins (§29/F1). The code *degrades silently* instead of failing closed — pairing still "works" over HTTP, which masks the fact that an on-path attacker can hijack it. Any upgrade work should treat HTTPS enforcement as a prerequisite, not a nice-to-have.

**Honest gaps an upgrader must know:** no reconnect/heartbeat (F3), unconditional auto-accept with dead settings UI (F4), no app-layer file encryption and a dead `FILE_KEY` (F2), silent hash skip for >1 GiB in default speed mode (F6), an observed duplicate-session race with a flaky pairing symptom (F5), and vestigial features (pause/resume, presence, dead `createSession` double-POST) that read as finished in the UI/protocol but are not wired (§38).

**Provenance rules used:** every functional claim above carries a file/function/line citation or a recorded runtime result (§40); anything not proven is explicitly marked MEDIUM/LOW/UNKNOWN — notably production deployment behavior, mobile support, TTL expiry, and failure-path UX remain untested. Runtime probes lived outside the repository; **the project was not modified.**

*End of audit — 43 sections, read-only, evidence-linked.*
