<div align="center">

# 📡 Adaptive Video Calling Platform

### Low-Bandwidth Adaptive Video Calling & Clinical Consultation for Rural Healthcare

![Next.js](https://img.shields.io/badge/Next.js_14-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?style=for-the-badge&logo=webrtc&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)

[Overview](#-overview) •
[Problem](#-problem-statement) •
[Features](#-key-features) •
[How It Works](#-how-the-adaptive-engine-works) •
[Tech Stack](#-tech-stack) •
[Architecture](#-system-architecture) •
[Structure](#-project-structure) •
[Quick Start](#-quick-start) •
[API](#-api--signaling-reference) •
[Troubleshooting](#-troubleshooting)

</div>

---

## ⚡ Overview

**Adaptive Video Calling Platform** (`telemed-adaptive`) is a full-stack, adaptive-bandwidth, 1-to-1 video consultation platform built for **rural and low-connectivity healthcare environments**.

Standard video-calling apps freeze or drop entirely on weak 2G/3G or rural broadband links. This platform continuously monitors live WebRTC telemetry (`bitrateKbps`, `packetLossPercent`, `rttMs`, `fps`) through `RTCPeerConnection.getStats()` and reacts automatically:

| Network condition | Platform behaviour |
|---|---|
| Bandwidth **< 300 kbps** for 3 consecutive samples | Pauses continuous video, **keeps live voice audio running**, and sends **1280×720 JPEG diagnostic snapshots every 6 seconds** over a reliable `RTCDataChannel` |
| Bandwidth recovers **> 450 kbps** | Seamlessly **restores HD video** |

### Two persistence modes

| Mode | Description |
|---|---|
| 🖥️ **Localhost Mode** (zero setup) | Built-in Next.js API routes + local JSON database (`data/pulsecare-local.json`), `scrypt` password hashing, one-click Demo Doctor / Demo Patient, and per-tab `sessionStorage` auth so you can test both roles in two tabs of one browser |
| ☁️ **Cloud Mode** (Supabase) | PostgreSQL schema (`profiles`, `consultations`), Row-Level Security, signup triggers, and a `consultation-records` storage bucket for archived snapshots |

---

## 🎯 Problem Statement

Rural clinics often have unstable internet. When bandwidth drops, regular video calls freeze, and the doctor loses both the visual and, often, the audio channel. This platform guarantees that **voice never drops** and that the doctor still receives **clear, timestamped still images** (a wound, rash, or X-ray, for example) even on very poor links.

---

## 🚀 Key Features

### 📡 Adaptive Bandwidth Engine
- Polls `pc.getStats()` every **1 second** with hysteresis guards to avoid flapping
- Switches `HD_VIDEO` → `LOW_BANDWIDTH` below **300 kbps** (3 samples) and restores above **450 kbps**
- Manual **Simulate <300kbps** toggle for demos and testing

### 📸 RTCDataChannel Diagnostic Snapshots
- Captures high-resolution canvas frames with clinical timestamp watermarks
- Backpressure check at **64 KB** (`bufferedAmount`) so the channel is never flooded
- Sent peer-to-peer over an ordered `RTCDataChannel` every 6 seconds
- Lightbox inspection and one-click archival

### 🩺 Live Clinical Notes & Rx Sync
- Doctor edits **Chief Complaint, Clinical Observations, Prescriptions (Rx), Follow-Up Advice** in the room
- Synced to the patient in real time via `RTCDataChannel` (primary) and `Socket.IO` (fallback)
- Timestamp-based conflict protection ignores stale, out-of-order packets

### 📅 Session Creation & Management
- Create scheduled or immediate consultation rooms
- Assign a counterpart or leave the room open, and copy invite links
- Track status: `scheduled` → `in_progress` → `completed`
- Export downloadable `.txt` **Clinical Summary Memos**

### 🔐 Dual Auth & Multi-Tab Isolation
- Full Sign Up / Sign In (hashed with Node `crypto.scryptSync`) or 1-click Demo login
- Per-tab `sessionStorage` lets Doctor and Patient run side by side on localhost

### 🎥 Graceful Hardware Fallback
Automatically steps down if a webcam is missing or locked by another tab:

```text
HD video + audio → standard video + audio → audio-only → receive-only (recvonly)
```

---

## 🧬 How the Adaptive Engine Works

```mermaid
stateDiagram-v2
    [*] --> HD_VIDEO
    HD_VIDEO --> LOW_BANDWIDTH : Below 300 kbps for 3 samples
    LOW_BANDWIDTH --> HD_VIDEO : Above 450 kbps
```

**Why two different thresholds (300 / 450)?** Using a higher recovery threshold than the drop threshold creates *hysteresis*, which prevents the call from rapidly flipping between modes when bandwidth hovers near a single boundary.

**Key design detail:** the local camera track is **cloned** into a separate outgoing track. Pausing outgoing video in low-bandwidth mode therefore does not stop the local camera, which is still needed to capture canvas snapshots.

---

## 🧠 Tech Stack

| Technology | Role | Why it was chosen |
|---|---|---|
| **TypeScript 5.6** | UI, WebRTC hook, state store, API routes | Strict typing for complex WebRTC payloads (`RTCSessionDescriptionInit`, `RTCIceCandidateInit`), Supabase schemas, and prescription models |
| **Next.js 14 (App Router)** | Full-stack framework (`/`, `/login`, `/dashboard`, `/room/[id]`, `/api/*`) | UI pages and REST APIs in one codebase, with no separate backend needed locally |
| **React 18** | Components and lifecycle | Reactive real-time UI (live video, telemetry badges, tabs, modals) and the custom `useWebRTC` hook |
| **Node.js (JavaScript)** | Signaling server (`server/signaling.js`) | Lightweight event-driven Socket.IO rooms with no build step |
| **WebRTC** | P2P audio, video, telemetry, snapshots | Sub-second direct media streaming without routing heavy media through a server |
| **Socket.IO 4.8** | Signaling relay and fallback sync | Reliable WebSocket/polling transport for SDP/ICE, reconnection, chat fallback, call termination |
| **Zustand 4.5** | Client state and auth persistence | Minimal boilerplate, and accessible outside React via `useAppStore.getState()` (prevents stale closures in WebRTC intervals) |
| **Tailwind CSS 3.4** | Styling | Rapid, responsive glassmorphic dark clinical UI |
| **PostgreSQL (Supabase)** | Cloud schema, triggers, RLS, storage | Row-level security so users only see their own consultations |

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    subgraph BrA["Browser A - Doctor"]
        A1["Next.js UI"]
        A2["useWebRTC hook"]
        A3["Zustand store"]
    end

    subgraph BrB["Browser B - Patient"]
        B1["Next.js UI"]
        B2["useWebRTC hook"]
        B3["Zustand store"]
    end

    S["Signaling Server - Socket.IO :3001"]
    N["Next.js API Routes :3000"]
    L[("Local JSON DB")]
    SB[("Supabase Postgres + Storage")]

    A2 <-->|SDP and ICE| S
    B2 <-->|SDP and ICE| S
    A2 <==>|P2P audio, video, snapshots, notes| B2

    A1 --> N
    B1 --> N
    N --> L
    N -.->|optional| SB
```

**Flow summary**
1. Both users join a room through the signaling server (max **2 distinct users** per room).
2. The server relays the SDP offer/answer and ICE candidates, then steps aside.
3. Media, snapshots, and clinical notes flow **directly peer-to-peer**.
4. Session data (status, Rx, summary) is persisted via the Next.js API (local JSON or Supabase).

---

## 📂 Project Structure

```text
MegaProject/
├── app/
│   ├── api/
│   │   ├── auth/
│   │   │   ├── demo/route.ts          # One-click Demo Doctor / Demo Patient auth
│   │   │   ├── signin/route.ts        # Email + scrypt password verification
│   │   │   ├── signup/route.ts        # Local account registration (UUID + hash)
│   │   │   └── users/route.ts         # List registered users by role
│   │   └── sessions/
│   │       ├── route.ts               # List & create consultation sessions
│   │       └── [roomId]/route.ts      # Get, update (status/Rx/summary), delete session
│   ├── dashboard/page.tsx             # Session queue, Create Session modal, record viewer
│   ├── login/page.tsx                 # Sign In, Create Account, Demo bypass
│   ├── room/[id]/page.tsx             # Live room, Rx drawer, snapshots, chat, summary modal
│   ├── globals.css                    # Tailwind directives & glassmorphism utilities
│   ├── layout.tsx                     # Root dark-mode layout & metadata
│   └── page.tsx                       # Session router (/dashboard vs /login)
├── hooks/
│   └── useWebRTC.ts                   # Connection, adaptive engine, DataChannel, media fallback
├── lib/
│   ├── localDb.ts                     # JSON database + scrypt auth + seeded demo records
│   ├── socket.ts                      # Singleton Socket.IO client wrapper
│   ├── storage.ts                     # Snapshot upload & Clinical Memo generator
│   ├── store.ts                       # Zustand store with per-tab sessionStorage persistence
│   ├── supabase.ts                    # Typed Supabase client, config flag, UUID validator
│   └── webrtcConfig.ts                # Thresholds (300/450 kbps), ICE/STUN/TURN config
├── server/
│   └── signaling.js                   # Socket.IO signaling server (:3001) + /health & /stats
├── supabase/
│   └── schema.sql                     # Tables, handle_new_user() trigger, RLS, storage bucket
├── types/
│   └── webrtc.ts                      # Interfaces for signaling, chat, telemetry, snapshots
├── .env.local.example                 # Environment variable template
├── next.config.mjs                    # Next.js configuration
├── package.json                       # Scripts & dependencies
└── tailwind.config.ts                 # Tailwind theme extensions
```

---

## 🛠️ Quick Start

**Prerequisites:** Node.js 18+ and npm, plus a modern browser (Chrome, Edge, or Firefox) with camera and microphone access.

### 1. Install Dependencies

```bash
# Install all packages
npm install
```

### 2. Configure Environment Variables

```bash
# Create your local env file
# Windows (PowerShell):
copy .env.local.example .env.local
# Linux/macOS:
cp .env.local.example .env.local
```

Make sure `.env.local` contains:

```env
NEXT_PUBLIC_SIGNALING_URL=http://localhost:3001
NEXT_PUBLIC_STUN_SERVER=stun:stun.l.google.com:19302
SIGNALING_PORT=3001
```

### 3. Start the Project

```bash
# Starts the Next.js web app (:3000) and the signaling server (:3001) together
npm run dev
```

> 🌐 **Web App:** http://localhost:3000
> 🩺 **Signaling Health Check:** http://localhost:3001/health
> 📊 **Live Room Stats:** http://localhost:3001/stats

### 4. Test a Two-User Consultation

```text
Tab 1 (Doctor)
  1. Open http://localhost:3000/login
  2. Click "Demo Doctor"
  3. Click "Create New Session" -> "Create & Enter Room"

Tab 2 (Patient)
  1. Open http://localhost:3000/login
  2. Click "Demo Patient"
  3. Click "Enter Room" on the session (or paste the room code in Quick Join)
```

> 📉 **Test the adaptive engine:** click **Simulate <300kbps** inside the room to watch video pause and diagnostic snapshots begin.

### Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Runs Next.js and the signaling server together |
| `npm run build` | Production build |
| `npm run start` | Starts the production server |
| `npm run signaling` | Runs only the signaling server |
---

## 🔌 API & Signaling Reference

### Next.js REST endpoints (`localhost:3000`)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/signup` | Registers a Doctor or Patient account (scrypt-hashed password) |
| `POST` | `/api/auth/signin` | Verifies email and password, returns the user profile |
| `POST` | `/api/auth/demo` | Returns seeded Demo Doctor (`demo-doctor-001`) or Demo Patient (`demo-patient-001`) |
| `GET` | `/api/auth/users` | Lists users filtered by `?role=doctor` or `?role=patient` |
| `GET` | `/api/sessions` | Lists consultations for `?userId=...` or fetches one via `?roomCode=...` |
| `POST` | `/api/sessions` | Creates a session with a custom or auto-generated room code |
| `GET` / `PATCH` / `DELETE` | `/api/sessions/[roomId]` | Reads, updates (clinical records/status), or deletes a session |

### Signaling server events (`localhost:3001`)

| Event / Route | Direction | Purpose |
|---|---|---|
| `GET /health`, `GET /stats` | HTTP | Health check and active room/participant diagnostics |
| `join-room` → `room-joined` / `peer-joined` | Client ↔ Server | Identity-aware join (replaces stale sockets on refresh, caps at 2 distinct users) |
| `offer` / `answer` / `ice-candidate` | Client ↔ Client | WebRTC SDP negotiation and ICE exchange |
| `chat-message` | Client ↔ Client | Socket.IO chat relay alongside `RTCDataChannel` |
| `relay-notes` / `clinical-notes-sync` | Client ↔ Client | Clinical notes and Rx sync fallback |
| `end-consultation` → `consultation-ended` | Client ↔ Client | Ends the call and opens the summary modal on both ends |

---

## 🔍 Code Walkthrough

<details>
<summary><b>WebRTC & Signaling Layer</b></summary>

- **`server/signaling.js`**: Node + Socket.IO server on port 3001. Keeps `Map<roomId, Map<userId, participant>>`, enforces a **max of 2 distinct users** (`room-full`), and replaces stale sockets (`superseded`) when a user refreshes.
- **`lib/webrtcConfig.ts`**: Central constants: `LOW_BANDWIDTH_THRESHOLD_KBPS = 300`, `RECOVERY_THRESHOLD_KBPS = 450`, `CONSECUTIVE_SAMPLES_THRESHOLD = 3`, `SNAPSHOT_INTERVAL_MS = 6000`, `MAX_DATA_CHANNEL_BUFFERED_AMOUNT = 65536`, plus media constraints and ICE server helpers.
- **`lib/socket.ts`**: Singleton `socket.io-client` manager (`getSocket`, `connectSocket`, `disconnectSocket`) with WebSocket + polling and auto-reconnect.
- **`types/webrtc.ts`**: Interfaces for connection status, adaptive tiers, participants, snapshots, telemetry, chat, and clinical notes.
- **`hooks/useWebRTC.ts`**: Core real-time engine:
  - `initLocalMedia`: HD → basic → audio-only → receive-only fallback
  - `createPeerConnection`: builds the peer connection, clones the video track, handles remote tracks, ICE, and the `clinical-snapshots` data channel
  - `collectWebRTCStats` / `processAdaptiveBandwidth`: 1-second stats polling and mode switching using live refs
  - `captureAndSendSnapshot`: canvas capture → timestamp watermark → JPEG (0.82) → backpressure check → send
  - `syncClinicalNotes` / `applyIncomingNotes`: DataChannel-first sync with Socket.IO fallback and stale-packet rejection
  - `toggleLowBandwidthSimulation`, `toggleAudio`, `toggleVideo`, `sendChatMessage`, `notifyEndConsultation`, `cleanupCall`

</details>

<details>
<summary><b>State, Database & Storage Layer</b></summary>

- **`lib/store.ts`**: Zustand store (`AuthSlice` + `RoomSlice`) persisted to `sessionStorage` so each tab has an independent session.
- **`lib/localDb.ts`**: JSON persistence with `scryptSync` + 16-byte random salt and `timingSafeEqual` comparison. Seeds demo users and sample sessions, and provides user/session CRUD.
- **`lib/supabase.ts`**: Typed client, `isSupabaseConfigured` flag, and `isValidUuid()` to stop non-UUID demo IDs reaching Postgres UUID columns.
- **`lib/storage.ts`**: Snapshot upload (Supabase Storage, or localStorage fallback), consultation record saving, and clinical memo generation/download.
- **`supabase/schema.sql`**: Tables, signup trigger, RLS policies, and storage bucket.

</details>

<details>
<summary><b>API Routes & Pages</b></summary>

- **Auth APIs**: signup, signin, demo bypass, role-filtered user list
- **Session APIs**: list, create, update (status/notes/Rx/telemetry), delete
- **`app/page.tsx`**: redirects to `/dashboard` or `/login`
- **`app/login/page.tsx`**: Sign In / Create Account / Demo bypass, with `?redirect=` invite link support
- **`app/dashboard/page.tsx`**: Create Session modal, Quick Join, filtered queue, record viewer, memo download, auto-refresh on tab focus
- **`app/room/[id]/page.tsx`**: Live room with PiP video, telemetry bar, simulation toggle, 3-tab drawer (Rx & Notes / Snapshots / Chat), snapshot lightbox, and post-consultation summary modal

</details>

---

## 🧯 Troubleshooting

| Problem | Fix |
|---|---|
| Camera or mic not working | Allow browser permissions. If another tab holds the camera, the app falls back to audio-only or receive-only automatically |
| Peers never connect | Confirm the signaling server is running at `http://localhost:3001/health` and `NEXT_PUBLIC_SIGNALING_URL` is correct |
| Works on LAN but not across networks | Add a **TURN server** (STUN alone cannot traverse strict NATs) |
| `room-full` error | A room allows only 2 distinct users, so use a new room code |
| Doctor and Patient overwrite each other's login | Use **separate tabs**, not separate windows sharing one `localStorage` flow |
| Supabase UUID errors | Demo IDs are not UUIDs, so use Localhost Mode for demos or real accounts in Cloud Mode |

---

## 🗺️ Roadmap

- [ ] TURN server integration for production deployments
- [ ] Multi-party consultations (specialist referral)
- [ ] Adaptive audio bitrate (Opus tuning) for extreme low bandwidth
- [ ] Offline-first session queue with background sync
- [ ] Multilingual UI for regional languages
- [ ] E2E tests (Playwright) with network throttling profiles

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add your feature"`
4. Push the branch: `git push origin feature/your-feature`
5. Open a Pull Request

---

## 📄 License

Built as an adaptive telemedicine academic/capstone project for low-bandwidth rural healthcare delivery. Add a `LICENSE` file (for example MIT) if you want to allow reuse.

---

<div align="center">

**⭐ If this project helped you, consider giving it a star!**

</div>
