# BeamDrop Local HTTPS & Android Trust Setup Guide

## 1. Why HTTPS Is Required

Modern web browsers enforce strict security boundaries. Certain powerful Web APIs are exclusively restricted to **Secure Contexts** (`window.isSecureContext === true`). These APIs include:

- **Origin Private File System (OPFS)**: `navigator.storage.getDirectory()` and `FileSystemSyncAccessHandle`.
- **High-quota Storage Allocation**: `navigator.storage.estimate()`.
- **Cryptographic Subsystems**: Certain `SubtleCrypto` operations and high-resolution timer access in workers.

On a desktop machine, `http://localhost` is specially treated as a secure origin by the W3C Secure Contexts specification. However, when an external device on the local network (such as an Android phone) accesses BeamDrop via `http://<LAN_IP>:5173`:
- The browser origin is `http://192.168.x.x:5173` or `http://10.x.x.x:5173`.
- Android Chrome evaluates `window.isSecureContext === false`.
- Chromium deliberately hides `navigator.storage.getDirectory` (it is `undefined`).
- Consequently, OPFS is unavailable on the phone, preventing disk-backed file streaming.

## 2. Why Android Cannot Use OPFS Over HTTP

BeamDrop's large-file engine relies on OPFS so that multi-gigabyte files (such as 2.1 GB MKV videos or 4K camera footage) are streamed chunk-by-chunk directly into disk storage inside a Dedicated Web Worker via synchronous access handles (`createSyncAccessHandle()`).

If a browser lacks OPFS:
1. The receiver must fall back to memory buffering (`Uint8Array` / in-RAM chunks).
2. Android Chrome has strict tab memory limits (typically 256 MiB to 512 MiB per tab).
3. Attempting to buffer a 2.1 GB file in RAM results in an immediate Out-Of-Memory (OOM) browser tab crash or OS killer termination.
4. To protect mobile devices from tab crashes, BeamDrop's safety guard immediately rejects files > 256 MiB when running in an insecure context:
   `"Receiver requires HTTPS for files > 256 MB (browser storage OPFS is restricted to Secure Contexts)"`

Enabling HTTPS on the LAN restores `window.isSecureContext === true`, making OPFS and `getDirectory()` available on Android Chrome.

---

## 3. How BeamDrop Starts Secure LAN Mode

BeamDrop includes an automated local PKI generator and certificate configuration:

1. **Automatic Certificate Generation**:
   Run the certificate generator once (or let `npm run dev` handle it):
   ```bash
   npm run certs
   ```
   This script:
   - Locates OpenSSL (included with Git for Windows or system OpenSSL).
   - Creates a dedicated local Root CA (`certs/ca.crt` and `certs/ca.key`).
   - Discovers all active private network adapters (Wi-Fi, Ethernet, USB tethering).
   - Generates and signs a server certificate (`certs/cert.pem` and `certs/key.pem`) containing Subject Alternative Names (SANs) for `localhost`, `*.localhost`, `beamdrop.local`, and all detected private LAN IPv4 addresses.

2. **Starting the Dev Server**:
   ```bash
   npm run dev
   ```
   - Vite detects `certs/cert.pem` and `certs/key.pem` and boots TLS on port 5173 (`https://0.0.0.0:5173`).
   - Fastify starts the signaling server on port 3001.
   - Vite proxies API calls (`/api`) and WebSocket connections (`/ws`) directly to Fastify, terminating TLS at the edge.

3. **Production Mode**:
   In production behind an external reverse proxy (Caddy, Nginx, or Cloudflare Tunnel), HTTPS is terminated upstream with publicly trusted certificates, requiring no local CA installation.

---

## 4. How to Find the Secure LAN URL

When BeamDrop starts, the console logs the detected HTTPS LAN address:

```text
  VITE v6.4.4  ready in 900 ms

  ➜  Local:   https://localhost:5173/
  ➜  Network: https://10.244.144.109:5173/
```

Additionally, in the BeamDrop Web UI on your PC:
- The top header displays a green `🔒 HTTPS` badge.
- The pairing card displays:
  ```text
  SECURE LAN · https://10.244.144.109:5173
  ```
- The generated QR code and "Copy link" button automatically embed the full HTTPS URL.

---

## 5. How to Connect Android

You have two reliable options to connect Android to BeamDrop with full Secure Context trust:

### Option A: Local Root CA Trust (Recommended for offline / pure LAN transfers)

To allow Android Chrome to trust `https://<LAN_IP>:5173` without security warnings:

1. **Download the CA Certificate**:
   - On the PC pairing screen, click **Download Android Root CA certificate** (or download it on your phone from `http://<PC_IP>:3001/ca.crt` or `https://<PC_IP>:5173/api/v1/ca.crt`).
   - The file is saved as `beamdrop-ca.crt`.
2. **Install on Android**:
   - Open Android **Settings** → **Security & privacy** (or **Security** / **Biometrics and security**).
   - Tap **More security settings** → **Encryption & credentials**.
   - Tap **Install a certificate** → **CA certificate**.
   - Android will display a warning: *"Your data won't be private... Install anyway"*. Tap **Install anyway**.
   - Select the downloaded `beamdrop-ca.crt`.
3. **Open BeamDrop on Android**:
   - Scan the QR code or navigate to `https://<PC_IP>:5173`.
   - Android Chrome will display the secure lock icon (`🔒`).
   - Verify that `isSecureContext === true` and OPFS is enabled.

### Option B: Cloudflare Tunnel (Zero Phone Configuration)

If you prefer not to install a local CA certificate on your phone:
1. Run Cloudflare Tunnel on your PC pointing to port 5173:
   ```bash
   cloudflared tunnel --url https://localhost:5173 --no-tls-verify
   ```
2. Open the resulting public HTTPS URL (e.g., `https://beamdrop-xxxx.trycloudflare.com`) on your PC and Android.
3. Because Cloudflare Tunnels have public certificates signed by trusted authorities, Android Chrome trusts the origin immediately without any certificate installation.
4. **Important**: File transfers still travel directly peer-to-peer over WebRTC DataChannels on your local Wi-Fi; only signaling uses the tunnel.

---

## 6. Multiple Network Interfaces (Wi-Fi, Ethernet, USB)

Many developer machines have multiple network adapters:
- Ethernet (e.g. `10.244.144.109`)
- Wi-Fi (e.g. `192.168.1.50`)
- USB Tethering (e.g. `192.168.42.10`)
- Virtual adapters (WSL, Hyper-V, Docker)

BeamDrop handles this cleanly:
1. **Auto-Filtering**: Virtual adapters (WSL, veth, Docker, Hyper-V, VPNs) are automatically ignored.
2. **Priority Ranking**: USB Tethering is preferred first, followed by Wi-Fi, then Ethernet.
3. **UI Interface Switcher**: If multiple physical adapters are active, the pairing screen displays a clickable adapter switcher:
   `[ Ethernet: 10.244.144.109 ]  [ Wi-Fi: 192.168.1.50 ]`
   Clicking an adapter updates the pairing URL and QR code in real time without refreshing.

---

## 7. Windows Firewall Considerations

If your Android phone cannot open `https://<LAN_IP>:5173` (connection timed out):
1. Windows Firewall may be blocking inbound traffic on port 5173.
2. Allow Node.js through Windows Firewall:
   - Open **Windows Defender Firewall** → **Allow an app through firewall**.
   - Ensure **Node.js JavaScript Runtime** is checked for **Private networks**.
3. Or add an inbound firewall rule for ports 5173 and 3001 in PowerShell (Administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "BeamDrop Dev" -Direction Inbound -LocalPort 5173,3001 -Protocol TCP -Action Allow
   ```

---

## 8. HTTPS + WebSocket Architecture

```
 Android Chrome (Mobile)                     Windows PC (Host)
┌───────────────────────┐               ┌────────────────────────────────┐
│  Secure Context       │               │  Vite Dev Server (:5173)       │
│  window.isSecureContext│  HTTPS (TLS)  │  - Serves React Client assets │
│          │            │──────────────>│  - Terminates TLS with cert.pem│
│          ▼            │               │  - Proxies /api & /ws          │
│  OPFS disk streaming  │               └───────────────┬────────────────┘
│                       │                               │ Internal Loopback
│  Signaling Client     │    WSS (TLS)                  │ (ws://localhost:3001)
│  (wss://<IP>:5173/ws) │──────────────>                ▼
└──────────┬────────────┘               ┌────────────────────────────────┐
           │                            │  Fastify Signaling (:3001)    │
           │                            │  - Ephemeral room coordination │
           │                            │  - Serves /ca.crt & net-info   │
           │                            └────────────────────────────────┘
           │
           │ WebRTC PeerConnection (Direct P2P DataChannels)
           ▼
┌────────────────────────────────────────────────────────────────────────┐
│ High-Speed LAN File Transfer:                                          │
│ 3 File DataChannels · 256 KiB striped chunks · Flow credit window ·    │
│ Direct disk write via FileSystemSyncAccessHandle in receiver worker    │
└────────────────────────────────────────────────────────────────────────┘
```

1. **Client to Vite**: Uses HTTPS (`https://`) and secure WebSockets (`wss://`).
2. **Vite to Fastify**: Proxied over loopback (`http://localhost:3001` and `ws://localhost:3001`).
3. **File Data**: Never touches Vite or Fastify; streams directly device-to-device across WebRTC DataChannels.

---

## 9. Security Considerations

- **Private Keys**: All generated certificates (`certs/*.key`, `certs/*.pem`, `certs/*.crt`) are explicitly excluded in `.gitignore`. They are never committed to version control.
- **Root CA Storage**: The CA private key (`certs/ca.key`) resides solely on the host developer machine.
- **MIME Types**: CA certificate is served with `application/x-x509-ca-cert` for standard platform trust prompts.
- **CORS & Auth**: Ephemeral session tokens and HMAC join tokens prevent unauthorized signaling injection.
