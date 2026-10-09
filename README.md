# BeamDrop ⚡

> **High-speed, browser-based, peer-to-peer device-to-device file transfer and messaging tool.**  
> Transfers files directly over your local Wi-Fi or wired network at maximum wire speed without cloud storage, file size limits, or tracking.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?logo=react)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5.0-black?logo=fastify)](https://fastify.dev/)
[![WebRTC](https://img.shields.io/badge/WebRTC-P2P%20DataChannels-333333?logo=webrtc)](https://webrtc.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

---

## ✨ Features

- **🚀 Direct Peer-to-Peer (P2P):** Files transfer directly between devices using WebRTC SCTP DataChannels. No intermediate file servers or cloud uploads.
- **📱 Instant QR Code Pairing:** Scan a QR code from any phone, tablet, or secondary computer to pair in seconds.
- **🔒 End-to-End Encrypted Signaling:** Ephemeral session keys derived with the Web Cryptography API (`SubtleCrypto`) ensure zero-knowledge session setup.
- **📁 Large File Streaming (OPFS):** Transfers multi-gigabyte files with low RAM usage using the browser's Origin Private File System (OPFS) and dedicated Web Workers.
- **⚡ Parallel Multi-Channel Striping:** Parallel unordered data channels prevent SCTP head-of-line blocking and maximize Wi-Fi throughput.
- **🛡️ Integrity Verification:** Automatic real-time SHA-256 file hashing verifies complete file integrity before saving.
- **💬 Real-Time Clipboard & Text:** Instant text messaging, clipboard sharing, and links between paired devices alongside active file transfers.
- **🎨 Triple-A Console Dashboard UI:** Premium glassmorphic interface with mobile-first responsive layout, dual theme support (`#07080C` dark console & crisp light mode), and non-jittering tabular typography.
- **🌐 Local Multi-Adapter Routing:** Automatic detection and one-tap switching between Wi-Fi, Ethernet, and Mobile Hotspot interfaces.

---

## 🏗️ Architecture & Technology Stack

BeamDrop is built as an npm monorepo with strict separation of protocol, signaling, and client application:

```
beamdrop/
├── apps/
│   ├── web/           # React 19 + Vite frontend (WebRTC engine, UI, workers)
│   └── signaling/     # Fastify WebSocket server for encrypted SDP & ICE exchange
├── packages/
│   └── protocol/      # Shared TypeScript types, schemas (Zod), and constants
├── scripts/           # Benchmarks, cert generation, and automated testing
└── certs/             # Local root CA and SSL certificates for local LAN HTTPS
```

### Core Technologies

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Framer Motion, Zustand, Lucide React |
| **Transfer Engine** | WebRTC DataChannels, Web Workers (`sender.worker`, `receiver.worker`), OPFS, `crypto.subtle` |
| **Typography** | Inter Variable (`@fontsource-variable/inter`), JetBrains Mono (`@fontsource/jetbrains-mono`) |
| **Signaling Server** | Fastify 5, `@fastify/websocket`, `@fastify/cors`, Zod, Nanoid |
| **Integrity & Security** | SHA-256 (`SubtleCrypto` / `hash-wasm`), AES-GCM encrypted signal exchange |

---

## ⚡ Transfer Performance

Benchmarked via automated headless Chrome harnesses across real signaling flows:

| Transfer Metric | Baseline | BeamDrop Engine | Improvement |
|---|---|---|---|
| **256 MB Pipeline (Host → Guest)** | 11.1 MB/s | **14.3 MB/s** | **+29% throughput** |
| **256 MB Wall Clock Time** | 22.8 s | **17.9 s** | **−22% transfer time** |
| **1 GB Pipeline with Verification** | 11.0 MB/s | **12.8 MB/s** | **+16% throughput** |
| **Text Latency Under Transfer Load** | 156 ms | **15 ms** | **−90% latency** |
| **Receiver Peak Heap @ 1 GB** | 128 MB | **84 MB** | **−34% memory usage** |

*For deep benchmark analysis and methodologies, see [TRANSFER_PERFORMANCE_V2.md](./docs/TRANSFER_PERFORMANCE_V2.md).*

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) `>= 20.0.0`
- [npm](https://www.npmjs.com/) `>= 10.0.0`

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/kokaine56/beamdrop.git
cd beamdrop
npm install
```

### 2. Generate Local HTTPS Certificates (Recommended)

Browsers restrict high-speed streaming APIs (like OPFS and Web Cryptography) in insecure contexts. Generate local self-signed certificates for local LAN testing:

```bash
npm run certs
```

### 3. Start Development Servers

Start both the web client and signaling server concurrently:

```bash
npm run dev
```

- **Web Client:** `https://localhost:5173/` (and local network IP, e.g. `https://192.168.1.x:5173/`)
- **Signaling Server:** `http://localhost:3001/`

---

## 📲 Pairing Devices over Wi-Fi

1. **Connect to the Same Network:** Ensure both your PC and phone (or second device) are connected to the same Wi-Fi router or personal hotspot.
2. **Open BeamDrop on Host:** Open `https://localhost:5173/` on your computer.
3. **Scan QR Code:** Use your phone camera or QR scanner to scan the code displayed on screen.
4. **Approve Prompt:** Click **Approve** on your computer to initiate the direct WebRTC peer-to-peer data connection.
5. **Send & Receive:** Drag and drop files, select folders, or paste text to transfer instantly.

> **Note on Mobile Browser Warnings:**  
> When accessing a local LAN HTTPS IP for the first time on mobile, tap **Advanced → Proceed** to accept the local self-signed certificate. You can also download and install the Root CA certificate directly from the QR pairing screen to enable trusted HTTPS across all local devices.

---

## 🛠️ Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start web app, signaling server, and protocol watcher concurrently |
| `npm run build` | Compile all workspaces (`@beamdrop/protocol`, `@beamdrop/signaling`, `@beamdrop/web`) |
| `npm run typecheck` | Run TypeScript type checking across all workspaces |
| `npm run lint` | Run ESLint checks |
| `npm run test` | Run Vitest unit tests |
| `npm run certs` | Generate root CA and SSL certificates for local HTTPS development |
| `npm run bench:transfer`| Run automated headless performance benchmarks and generate matrix |

---

## 🔒 Security & Privacy

- **Zero Cloud Storage:** Files are never stored on a server, CDN, or third-party relay.
- **End-to-End Encryption:** Signaling offers/answers are encrypted using keys exchanged solely via the ephemeral pairing URL hash fragment (`#key`). The signaling server never learns the decryption key.
- **Direct P2P Data Path:** File chunks travel exclusively over local network UDP packets via WebRTC.
- **Integrity Validation:** SHA-256 checksums are calculated on both sides and verified before finalizing any file on disk.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](./LICENSE) file for details.
