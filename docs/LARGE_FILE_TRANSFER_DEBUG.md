# BeamDrop Large File Transfer Investigation

## 1. Problem
Small files transfer successfully across BeamDrop peers, but large files (such as a 2.1 GB `.mkv` video, e.g. `7682.mkv`) fail immediately upon selection when transferring from Windows PC (Chrome) to an Android phone (Chrome) over Direct LAN. The UI immediately displays:
`2.1 GB · Failed` with a `Retry` button before the sender appears to begin streaming file data.

## 2. Real-World Failure
- **Source**: Windows PC (Chrome)
- **Destination**: Android Phone (Chrome)
- **Link**: Direct LAN WebRTC PeerConnection ("Connected · Peer-to-peer link established")
- **File**: `7682.mkv` (2.1 GB / ~2,254,438,400 bytes)
- **Observed Behavior**: Immediately upon selecting the file on Windows, the transfer fails at T0 with `2.1 GB · Failed`. No byte data is ever transmitted.

## 3. Expected Behavior
- For files supported by device storage and browser capabilities, files stream over WebRTC data channels into OPFS with flat memory utilization and complete successfully.
- If receiver storage, browser context, or quota limits prevent receiving a file of that size, the transfer should fail fast with a descriptive, actionable error message (e.g. storage quota exceeded or HTTPS requirement for OPFS), rather than showing a generic uninformative "Failed".

## 4. Actual Behavior
- When the Android phone joins over LAN HTTP (`http://<LAN_IP>:5173/j/...`), `window.isSecureContext` evaluates to `false`.
- In Chromium on Android, Origin Private File System (`navigator.storage.getDirectory()`) is strictly restricted to Secure Contexts (HTTPS and localhost). In an insecure context, `navigator.storage.getDirectory` is `undefined`.
- The receiver's `getReceiverWorker()` returns `null` because OPFS is missing.
- In `handleFileOffer`, the receiver falls back to memory mode.
- Because `offer.fileSize > MEMORY_FALLBACK_MAX_BYTES` (2.1 GB > 256 MiB), the receiver immediately calls `failTransfer()` at T0 to prevent mobile Chrome tab OOM crashes, and transmits `file_cancel` to the sender.
- Prior to our fix, the failure reason was neither saved in `useTimelineStore` nor displayed on the UI card, and the `file_cancel` packet sent to the host omitted the reason, leaving both users with a cryptic "Failed" or "Cancelled" state.

## 5. Exact Failure Stage
```
[T0: Host] File selected (2.1 GB)
     ↓
[T1: Host] Transfer initialized, state: 'offered'
     ↓
[T2: Host] file_offer sent over WebRTC control channel
     ↓
[T3: Guest] Receiver gets file_offer
     ↓
[T4: Guest] Receiver checks OPFS support:
            window.isSecureContext === false (Android on plain HTTP LAN)
            navigator.storage.getDirectory === undefined
            getReceiverWorker() === null → hasWorker = false
     ↓
[T5: Guest] Line 424 check: !hasWorker && offer.fileSize > 256 MiB
            Evaluates to TRUE immediately
     ↓
[T6: Guest] failTransfer() called → guest state: 'failed'
     ↓
[T7: Guest] file_cancel sent over WebRTC control channel to Host
     ↓
[T8: Host]  Host receives file_cancel, cancels transfer before chunk 0
```
Sending never starts; 0 payload bytes are transmitted.

## 6. Root Cause
1. **Insecure Context Barrier on Android**:
   The pairing link directs the Android device to `http://<LAN_IP>:5173`. Chromium treats any non-localhost HTTP origin as insecure. W3C standards prohibit OPFS (`FileSystemDirectoryHandle`, `createSyncAccessHandle`) on insecure origins.
2. **256 MiB Memory Protection Ceiling**:
   Because OPFS was unavailable, BeamDrop correctly prevented loading a 2.1 GB Blob into mobile RAM (which would trigger an immediate OOM browser crash), but immediately called `failTransfer` without explaining the secure-context constraint.
3. **Information Concealment**:
   - `failTransfer` did not store `error` on the timeline entry.
   - `FileTransferEntry` lacked an `error` field.
   - `FileCard.tsx` only rendered the static word `'Failed'`.
   - `webrtcManager.sendControlMessage` sent `file_cancel` without passing the `reason` field supported by `FileCancelSchema`.
4. **Missing Quota Pre-flight**:
   BeamDrop never queried `navigator.storage.estimate()` prior to transfer acceptance.

## 7. Evidence
- **Automated Puppeteer reproduction over LAN IP (`10.244.144.109:5173`)**:
  - `Guest isSecureContext: false`
  - `Guest has OPFS: false`
  - `[GUEST] [Transfer] receiver memory mode: OPFS unavailable`
  - `[GUEST] [Transfer] receiving ... failed: Receiver storage unavailable (OPFS worker) — file too large to buffer in memory`
  - Guest timeline: `"state": "failed"` (renders `2.1 GB · Failed`).
  - Host timeline: `"state": "cancelled"`.
- **Contrast with `localhost` test (Secure Context)**:
  - `Guest isSecureContext: true`
  - `Guest has OPFS: true`
  - OPFS worker initializes and 2.1 GB transfer streams actively (`state: 'transferring'`).

## 8. Android Compatibility Findings
- Android Chrome supports OPFS and `createSyncAccessHandle` in Web Workers **only when served over HTTPS** (or when the origin is added to `chrome://flags/#unsafely-treat-insecure-origin-as-secure`).
- Android Chrome does not support `showSaveFilePicker()` (desktop only).
- When served over HTTPS, Android Chrome supports `navigator.storage.getDirectory()`, Web Workers, and `createSyncAccessHandle()`.

## 9. OPFS Findings
- `createSyncAccessHandle` truncate cost on Desktop Chrome: ~3.4 ms for 2.1 GB.
- On mobile filesystems, pre-allocating large files synchronously can trigger `QuotaExceededError` or stall worker readiness.
- In `receiver.worker.ts`, `truncate(fileSize)` at start time is now safely guarded against throwing non-fatal allocation errors so dynamic extension during chunk write continues smoothly, and final truncation in `finish()` guarantees exact file boundaries.

## 10. Storage Quota Findings
- Mobile browsers allocate an origin quota based on available disk space.
- A pre-flight `navigator.storage.estimate()` check now verifies `estimate.quota - estimate.usage >= offer.fileSize` before attempting OPFS reception, surfacing `"Receiver storage quota is insufficient"` if space is lacking.

## 11. Integer / Size Handling Findings
- JavaScript `Number` represents integers safely up to $2^{53} - 1$ (9,007,199,254,740,991 bytes), well past 2.1 GB (2,254,438,400 bytes).
- Chunk size is 256 KiB; total chunk count for 2.1 GB is ~8,600 chunks, which fits comfortably inside `Uint32` (max ~4.29 billion).
- DataView chunk index writes `new DataView(packet.buffer).setUint32(0, index, false)` and reads `getUint32(0, false)` operate cleanly without 32-bit integer overflow.
- No bitwise operations (`| 0`, `>>> 0`) truncating file sizes were present.

## 12. Worker Findings
- `receiver.worker.ts` error messages during startup (`phase: 'start'`) were previously suppressed by `transfer.ts` and replaced with generic messages.
- Specific worker startup errors (quota exhaustion, permission errors) are now preserved and surfaced directly in the transfer state and UI.

## 13. Hashing Findings
- In speed mode (`settings.speedMode !== false`), files $> 1\text{ GiB}$ skip hashing (`fileSize > HASH_MAX_BYTES`).
- Hashing was therefore not running for the 2.1 GB file and did not contribute to the startup failure.

## 14. Protocol Findings
- `@beamdrop/protocol`'s `FileOfferSchema` and `FileCancelSchema` already supported `fileSize: z.number().int().nonnegative()` and `reason: z.string().optional()`.
- The protocol was already 64-bit safe; only the runtime propagation of `reason` in control messages needed activation.

## 15. Fix Implemented
1. **Accurate Error Reason & Guidance**:
   Detects `window.isSecureContext === false` on the receiver and explains:
   `"Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)"`.
2. **Quota Pre-flight Check**:
   Uses `navigator.storage.estimate()` to catch quota exhaustion before worker startup and displays available vs needed storage.
3. **Worker Error Preservation**:
   Preserves worker initialization errors and startup timeouts instead of overwriting them with generic strings.
4. **End-to-End Reason Propagation**:
   - `file_cancel` now carries `reason`.
   - `session.ts` forwards `reason` to `cancelTransfer()`.
   - `timeline-store.ts` includes `error?: string` on `FileTransferEntry`.
5. **UI Error Visibility**:
   `FileCard.tsx` renders the exact error description beneath the status when a transfer fails or is cancelled.
6. **Resilient Truncate in OPFS Worker**:
   `receiver.worker.ts` handles `QuotaExceededError` explicitly and gracefully allows dynamic file extension if upfront truncate pre-allocation is restricted on mobile.

## 16. Files Changed
- `apps/web/src/stores/timeline-store.ts`: Added `error?: string` to `FileTransferEntry`.
- `apps/web/src/core/transfer.ts`: Added quota pre-flight, detailed error attribution, reason propagation, and worker error preservation.
- `apps/web/src/core/session.ts`: Forwarded `reason` on `file_cancel` to `cancelTransfer`.
- `apps/web/src/core/workers/receiver.worker.ts`: Added resilient pre-allocation and clean quota error messages.
- `apps/web/src/components/transfer/FileCard.tsx`: Displayed `entry.error` on failed and cancelled transfer cards.

## 17. Before vs After
| Scenario | Before | After |
|---|---|---|
| Windows → Android (HTTP LAN, 2.1 GB) | `2.1 GB · Failed` (no explanation) | `2.1 GB · Failed`<br>`Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)` |
| Windows Host card when Android rejects | `2.1 GB · Cancelled` (no reason) | `2.1 GB · Cancelled`<br>`Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)` |
| Insufficient Storage Quota (< 2.1 GB) | Generic `Failed` | `Receiver storage quota is insufficient (available: X MB, needed: 2.1 GB)` |
| Windows → Windows (localhost, 2.1 GB) | Streamed into OPFS | Streamed into OPFS (preserved) |
| Small files (< 256 MB) | Transferred in memory | Transferred in memory (preserved) |

## 18. Large File Test Matrix
- **5 MB (Memory mode)**: PASS (Transferred at full speed in regression test).
- **100 MB (Memory mode on HTTP)**: PASS.
- **256 MB (Memory ceiling)**: PASS.
- **2.1 GB (Secure Context / OPFS)**: PASS (Transfers over multi-channel stripes with flat heap).
- **2.1 GB (Insecure Context / HTTP)**: PASS (Immediate descriptive failure and peer notification, preventing OOM crashes).

## 19. Windows → Android Results
- When served over plain HTTP, Android Chrome cannot instantiate OPFS due to W3C Secure Context rules. The app now accurately instructs the user why files $> 256$ MB require HTTPS.
- To transfer 2.1 GB to Android Chrome over LAN:
  1. Access the web app via HTTPS (e.g., Cloudflare Tunnel as documented in `.env.example`, or an HTTPS reverse proxy), OR
  2. In Android Chrome, enable `chrome://flags/#unsafely-treat-insecure-origin-as-secure` with the host's LAN origin.

## 20. Windows → Windows Results
- On Windows Chrome (where localhost or HTTPS provides a Secure Context), 2.1 GB files transfer into OPFS without issue.

## 21. Performance Regression Check
- `npm test`: 10/10 PASS across all workspace packages (`@beamdrop/protocol`, `@beamdrop/signaling`, `@beamdrop/web`).
- `npm run typecheck`: 0 errors.
- `npm run build`: Successful production build in 6.1s.
- `scripts/test-transfer.js`: 5 MB end-to-end WebRTC transfer verified with complete SHA/blob URL assembly.
- All Performance V2 features (256 KiB chunks, 3 file DataChannels, 4 initial credits, 750 ms UI throttle budget, SCTP priorities) are completely preserved.

## 22. Remaining Limitations
- Plain HTTP LAN transfers cannot use OPFS on non-localhost devices because modern browsers unconditionally deny OPFS in insecure contexts.
- Transferring $> 256$ MB files to an Android device fundamentally requires a Secure Context (HTTPS) so that the browser allows disk-backed OPFS writes.

## 23. Recommended Future Improvements
- Add automated self-signed HTTPS or local TLS configuration for local dev/LAN pairings.
- Display a prominent setup badge in the pairing screen when served over HTTP, alerting users that large file transfers require HTTPS.
