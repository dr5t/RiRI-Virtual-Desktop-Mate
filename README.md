<div align="center">

![DeskMate — Editorial Voice Desk](assets/deskmate-logo.svg)

</div>

DeskMate is a local-first cross-platform Electron desktop assistant with an uncluttered off-white, charcoal, tomato-red, and acid-green editorial radio-desk interface. It helps students and desktop users manage today's tasks, notes, reminders (`Asia/Kolkata`), app launches, YouTube/web searches, and basic media controls through typed input or local voice processing without sending raw microphone audio off the device.

---

## ![Introduction](assets/icons/console.svg) Introduction

DeskMate targets users who want a quiet desktop desk utility rather than a cloud chatbot dashboard. It separates the renderer UI (`src/renderer/`), an isolated `contextBridge` preload boundary (`src/main/preload.js`), OS-specific main-process adapters (`src/main/adapters/`), local speech inference (`src/main/speechEngine.js`), and an optional self-hosted cloud reminder scheduler (`cloud/server.js`).

---

## ![Features](assets/icons/tasks.svg) Features

### Implemented in Source

- **Focused Radio-Desk Interface**: Keeps the `Desk` view centered on explicit assistant states (`ASLEEP`, `SETUP REQUIRED`, `WAKE ARMED`, `LISTENING` / `FOLLOW-UP`, `THINKING`, `SPEAKING`, `MUTED`, `MIC DENIED`, `UNSUPPORTED`), full-height readable conversation area, one command bar with language selection (`auto`, `en-IN`, `hi-IN`, `en-US`), quick action chips, and today's pending reminders, with `Tasks`, `Notes`, `Log`, and `Setup` in dedicated views, Tabler outline UI icons (`src/renderer/services/icons.mjs`), and `prefers-reduced-motion` support (`src/renderer/styles.css`).
- **System Tray, App Mark & Startup Control**: Optional `Start with computer` launches hidden into the system tray / menu bar (`--launched-at-login` / `openAsHidden`), with tray controls for voice input, wake listening, mic mute, spoken replies, sound cues, start-on-login, and clean Quit (`src/main/main.js`). Uses the DeskMate radio-desk mark (`assets/deskmate-mark.svg` / `assets/icon.png`) for window, tray, and packaged builds.
- **In-App Model Setup (No Terminal Needed)**: Users download models directly from **Setup** with verified sizes, progress bars, cancel, retry, disk-space checks, and disabled `Configured` states (`src/main/speechModels.js`, `src/main/localLlm.js`):
  - **Voice Models (`Silero VAD + Whisper Base int8`)**: `198.6 MiB (~208 MB)` download, `~445 MB` disk, `~450 MB` RAM (`MIT / Apache-2.0`; upgraded automatically if `Whisper Small` ~1.3 GB is present). Missing voice models report `SETUP REQUIRED` (not `UNSUPPORTED`), and typed commands keep working.
  - **Built-in Offline AI (`Qwen 2.5 1.5B Instruct Q4_K_M`)**: `1.04 GiB (~1.12 GB)` download, `~1.2 GB` disk, `~2.0 GB` RAM (`Apache-2.0`), running offline via `node-llama-cpp` (`^3.22.4`) without Ollama or API keys.
  - **Optional Offline Female Neural Voice Pack (`Piper Amy EN + Priyamvada HI`)**: `128.2 MiB (~134 MB)` download, `~160 MB` disk (`MIT`), synthesized offline via `sherpa-onnx-node` `OfflineTts`.
- **Natural Female Voice Selection & Preview (`src/renderer/services/tts.mjs`)**: Prioritizes installed natural female voices (`Tara` / `Samantha` / `Karen` / `Lekha` / `Neerja`) over alphabetical male/robotic system defaults (`Albert` / `Aman`), includes a voice selector + English & Hindi preview buttons in **Setup**, and uses `pitch = 1.0`.
- **Local Wake Detection & Follow-Up Loop**: Uses **Silero VAD** plus **Whisper Small int8 / Whisper Base int8 (`en`)** transcript phrase matching (`WAKE_REGEX`) on in-memory 16 kHz PCM audio (`src/main/speechEngine.js`). On wake activation, DeskMate plays a subtle activation tone (respecting mute & sound-cue toggle, never on startup), says `"Hmm, what’s on today?"`, captures commands, and supports configurable follow-up turns (`0s`, `8s`, `15s`) until the user says `"stop"` / `"that's all"` / `"bas"` / `"bas ho gaya"` or times out.
- **Offline Multilingual Command STT & OS TTS**: Captures spoken commands using **Silero VAD** and **Whisper Small int8 / Base int8** across English, Hinglish, and Hindi, then speaks responses via Web Speech / OS voices (preferring `hi-IN` voices such as `Lekha` when available, with fallback).
- **Validated Command Router**: Supports typed and voice commands for tasks, IST reminders, local notes, task completion, app launching (disabled in Setup when not detected on the device), media controls, time/date (`Asia/Kolkata`), and browser searches in Chrome/Brave/Safari/Edge/Firefox/default browser. `"Play music"` opens YouTube search results and never claims media playback started unless an OS player adapter confirms state.
- **Persistent Overdue Reminders & Actions**: Stores notes, tasks, settings, and command history in atomic local JSON files (`src/main/store.js`, `0600` temp-file permissions on POSIX). Local reminders (`Asia/Kolkata`) fire overdue and due alerts once across restarts and support **Complete**, **Snooze 10m**, and **Dismiss** without duplicates.

### Optional, Experimental, or Unverified

- **Optional Conversation & Intent LLM (`llmEnabled`)**: Can probe a local Ollama instance (`GET /api/tags` on `127.0.0.1:11434`) or call an explicitly user-configured HTTPS chat-completions endpoint (`src/renderer/services/llm.mjs`, session-only optional API key) for `chat_reply` conversation or JSON intent fallback, always constrained by `validateIntent` (`src/renderer/services/router.mjs`). Never fakes an AI response when no chat model is configured.
- **Optional Cloud Reminder Scheduler (`cloud/server.js`)**: Separate Node.js HTTP + `node:sqlite` (with JSON fallback) service for opt-in (`cloudSync: true`) reminders when your PC is off, via Resend email or official Meta WhatsApp Cloud API templates. Unconfigured by default (`Unavailable` in the UI).
- **Physical Hardware Microphone & External Cloud Delivery**: Still require interactive desktop mic permission and an external deployed host with real provider credentials to verify end-to-end.

---

## ![Architecture](assets/icons/architecture.svg) Architecture & Trust Boundaries

### 1. Desktop Command & Speech Path

```mermaid
flowchart LR
  User["Mic PCM / Typed Command"] --> Renderer["Sandboxed Renderer (index.html, app.mjs, router.mjs)"]
  Renderer -->|"Validated IPC via window.deskmateAPI"| Preload["Preload Bridge (preload.js)"]
  Preload -->|"Sender + Type Checks"| Main["Electron Main Process (main.js)"]
  Main --> Speech["Speech Engine (speechEngine.js: Silero VAD + Whisper)"]
  Main --> Store["Local Store (store.js JSON)"]
  Main --> Adapters["OS Adapters (darwin.js / win32.js / linux.js)"]
```

- **Renderer → Preload → Main boundary**: `nodeIntegration` is `false`, `contextIsolation` is `true`, and `sandbox` is `true`. The renderer can only call fixed methods on `window.deskmateAPI`; raw `ipcRenderer` and Node APIs are never exposed. Main verifies `event.senderFrame === event.sender.mainFrame` and exact renderer URL equality (`isTrustedSender`), rejects navigation/popups/webviews, bounds PCM payloads to `<= 32768` samples per IPC message, and restricts OS/browser execution to static allowlists and HTTPS search URLs (`/results`, `/search`) with `shell: false`.

### 2. Optional Off-PC Cloud Reminder Path

```mermaid
flowchart LR
  Desktop["DeskMate Desktop (cloudSync.js)"] -->|"HTTPS + Per-User Bearer Token (Opt-in Tasks + Recipient)"| CloudAPI["Cloud API (cloud/server.js)"]
  CloudAPI --> SQLite["SQLite DB (owner_id Scoped Tasks & Recipients)"]
  Scheduler["Always-On Cron / Scheduler + DESKMATE_SWEEP_SECRET"] -->|"POST /api/sweep"| CloudAPI
  CloudAPI -->|"SSRF-Checked HTTPS Providers"| EmailWA["Resend Email API / Official WhatsApp Cloud API"]
```

- **Desktop → Cloud API boundary**: Only tasks explicitly marked `cloudSync: true` plus recipient metadata (`email`, `whatsapp`, `whatsappOptIn`) leave the desktop when `cloudEnabled` is on and `isValidCloudEndpoint` accepts the URL.
- **Client vs. Sweep privilege boundary**: Client bearer tokens (`DESKMATE_USER_TOKENS` / `DESKMATE_CLOUD_SECRET`) isolate tasks and recipient settings per `owner_id` and receive `403` on `/api/sweep`. Only the server-side `DESKMATE_SWEEP_SECRET` can invoke `/api/sweep`. Provider API keys (`RESEND_API_KEY`, `WHATSAPP_TOKEN`) stay strictly on the server.

---

## ![Tech Stack](assets/icons/stack.svg) Tech Stack

| Component | Technology | Confirmed Purpose |
| --- | --- | --- |
| Desktop Shell | <img src="assets/logos/electron.svg" width="16" height="16" alt="Electron logo"> Electron (`^35.1.5`) | Main process, menu bar tray, `powerMonitor`, sandboxed BrowserWindow |
| Native Offline Speech | <img src="assets/logos/onnx.svg" width="16" height="16" alt="ONNX logo"> `sherpa-onnx-node` (`^2.0.3`) + Silero VAD + Whisper ONNX (`base` / `small` int8) | Local 16 kHz VAD segmentation, `"Hey RiRI"` wake check, Hindi/Hinglish/English STT |
| Built-in Offline Chat AI | <img src="assets/logos/nodedotjs.svg" width="16" height="16" alt="Node.js logo"> `node-llama-cpp` (`^3.22.4`) + Qwen 2.5 1.5B Instruct (`Q4_K_M`, Apache-2.0) | Zero-setup local Q&A in English, Hindi, and Hinglish outside the installer |
| Frontend UI | <img src="assets/logos/javascript.svg" width="16" height="16" alt="JavaScript logo"> Vanilla HTML / CSS / ES Modules | Editorial desk UI, audio worklet/script streaming, rule-based command parser, Web Speech TTS |
| OS Integration | <img src="assets/logos/nodedotjs.svg" width="16" height="16" alt="Node.js logo"> Node.js `child_process` (`execFile`, `shell: false`) | Allowlisted macOS (`darwin.js`), Windows (`win32.js`), Linux (`linux.js`) app/browser/media adapters |
| Cloud Persistence | <img src="assets/logos/nodedotjs.svg" width="16" height="16" alt="Node.js logo"> Node.js `http` + <img src="assets/logos/sqlite.svg" width="16" height="16" alt="SQLite logo"> built-in `node:sqlite` (JSON fallback) | Always-on multi-tenant task sync and duplicate-safe reminder sweep |
| Cloud Delivery (Optional) | <img src="assets/logos/resend.svg" width="16" height="16" alt="Resend logo"> Resend API & <img src="assets/logos/whatsapp.svg" width="16" height="16" alt="WhatsApp logo"> Official WhatsApp Cloud API | Off-PC email first and optional opted-in Meta utility templates |
| Packaging & Tests | <img src="assets/logos/nodedotjs.svg" width="16" height="16" alt="Node.js logo"> `electron-builder` (`^26.0.12`), `node --test` | Unpacked desktop builds in `dist/` and automated unit/security regression tests |

---

## ![Quick Start](assets/icons/browser.svg) Requirements and Quick Start

- **Node.js**: v22+ with built-in `node:sqlite` (verified locally on Node v26.13.1).
- **OS Permissions**: Microphone access when using voice modes, plus desktop notification permission.

End users install via packaged DeskMate builds and download models from **Setup** inside the app (no Terminal required). For developers running from source:

```bash
npm install
npm start
```

Developer CLI fallback `npm run setup:models` (or `npm run setup:models -- llm`) remains available in `scripts/setup-models.js`.

Verified `package.json` scripts:

| Command | Purpose |
| --- | --- |
| `npm install` | Installs Node dependencies and Electron runtime |
| `npm run setup:models` | Downloads `silero_vad.onnx` (~632 KB), `sherpa-onnx-whisper-base` (~442 MB extracted), and `sherpa-onnx-whisper-small` (~1.3 GB extracted) into `models/` (~1.7 GB total). Optional: `npm run setup:models -- llm` pre-downloads `qwen2.5-1.5b-instruct-q4_k_m.gguf` (1.04 GiB) |
| `npm start` / `npm run dev` | Starts DeskMate desktop app via Electron |
| `npm run cloud` | Starts the optional `cloud/server.js` HTTP + SQLite reminder server |
| `npm test` | Runs `node --test tests/*.test.mjs` (`deskmate.test.mjs` + `security.test.mjs`) |
| `npm run package:mac` | Builds macOS Apple Silicon DMG and ZIP (`DeskMate-1.0.0-mac-arm64.dmg` / `.zip`) in `dist/` |
| `npm run package:mac:x64` | Builds macOS Intel x64 DMG and ZIP in `dist/` (requires Intel macOS or x64 CI runner) |
| `npm run package:win` | Builds Windows x64 NSIS installer (`.exe`) in `dist/` (native Windows host or CI runner) |
| `npm run package:linux` | Builds Linux x64 AppImage and DEB in `dist/` (native Linux host or CI runner) |

On npm 11+, if Electron postinstall scripts were skipped, approve scripts (`npm install-scripts approve electron`) or extract Electron into `node_modules/electron/dist` with `node_modules/electron/path.txt`.

---

## ![Example Commands](assets/icons/notes.svg) Example Commands

Verified against `src/renderer/services/router.mjs` and `tests/deskmate.test.mjs`:

| Intent | Verified English / Hindi / Hinglish Examples |
| --- | --- |
| Wake Phrase | `Hey RiRI` (Silero VAD + Whisper English phrase match) |
| List Today / Pending Tasks | `Show my tasks`, `Aaj mere kya tasks hain?`, `आज मेरे क्या काम है`, `Mera pending kaam bata.` |
| Set Reminder (`Asia/Kolkata`) | `Remind me to revise DBMS at 6:30 PM`, `RiRI, DBMS revision shaam 6 baje yaad dila dena.` |
| Complete Task | `Complete DBMS revision`, `DBMS revision complete karo` |
| Save Note | `Save a note about normalization`, `Normalization par note save karo.` |
| YouTube Search in Browser | `Search YouTube in Brave for lo-fi music`, `Brave kholo aur YouTube par lo-fi music search karo.` |
| Web Search in Browser | `Chrome mein HTML form tutorials search karo.` |
| Music Request | `Play music` (opens YouTube search results; never claims playback started) |
| Apps & Media Controls | `Open Calculator`, `Pause music`, `Next track`, `Mute`, `Volume up` |
| Time & Date (IST) | `What time is it?`, `Aaj ki date kya hai?` |

---

## ![Privacy and Security](assets/icons/safety.svg) Privacy and Security

Source-confirmed controls currently implemented:

- **Microphone & Speech Pipeline**: 16 kHz PCM frames remain in memory inside `Float32Array` buffers cleared on stop/finish; DeskMate never writes raw audio files to disk and never uploads microphone audio. Wake detection uses Silero VAD + Whisper `en` regex matching rather than a custom-trained wake model, and command STT uses stock multilingual Whisper ONNX rather than custom Hindi/Hinglish training.
- **Electron Renderer & IPC Isolation**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `webviewTag: false`, popup denial (`setWindowOpenHandler`), navigation/redirect blocking, strict CSP (`object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'`), main-frame exact-URL sender verification (`isTrustedSender`), and redacted IPC error messages.
- **Safe Command & URL Execution**: Typed, voice, and optional LLM outputs pass strict schema validation (`validateIntent`) before execution. Browser searches enforce HTTPS allowlisted hosts/paths (`www.youtube.com/results`, `www.google.com/search`) without userinfo, ports, fragments, or control characters. App/media execution uses static per-OS allowlists and `execFile(..., { shell: false })`.
- **Cloud API Isolation & Hardening**: Multi-tenant `owner_id` scoping (`403` on cross-owner sync/complete/delete), constant-time token matching (`timingSafeEqual` over SHA-256 digests), dedicated `DESKMATE_SWEEP_SECRET`, strict JSON allowlists blocking prototype/mass-assignment keys and CRLF headers, 64 KB body cap (`413`), bounded socket-IP rate limiting (`429`, ignoring `X-Forwarded-For` / `Forwarded`), SSRF checks (`validateProviderUrl` + `resolveAndCheckProviderUrl` DNS verification, socket-level IP pinning via `postJsonPinned` with TLS SNI, and `redirect: 'manual'` blocking `3xx` redirects), and timestamped atomic delivery claiming with a `120s` stale-lease recovery (`claimKey`-scoped finalization preventing overlapping sends after timeouts).

Automated unit and security regression suites (`tests/deskmate.test.mjs`, `tests/security.test.mjs`) run locally, but DeskMate has **not** undergone an independent third-party security audit or penetration test and should not be labeled production-hardened.

---

## ![Cloud Setup](assets/icons/cloud.svg) Reminders and Cloud Setup

- **Local Mode**: Works with no server or API keys while DeskMate is running (`cloudStatus: unavailable`), delivering in-app notifications, soft task highlights, and optional spoken alerts.
- **PC-Off Cloud Mode**: Deploy `cloud/server.js` (`npm run cloud`) on an always-running Node host with persistent storage and invoke `POST /api/sweep` on a schedule (e.g., cron every minute) while DeskMate is closed.

### Server Environment Variables (Placeholders Only)

```bash
PORT=8787
DESKMATE_CLOUD_DB=/var/data/deskmate.sqlite
DESKMATE_USER_TOKENS={"student1":"replace-with-user-bearer-token"}
DESKMATE_SWEEP_SECRET=replace-with-dedicated-sweep-secret
RESEND_API_KEY=replace-with-resend-api-key
EMAIL_FROM="DeskMate <reminders@your-domain.example>"
```

- Single-user fallback token: `DESKMATE_CLOUD_SECRET` (maps only to `owner_id = 'default'` and cannot call `/api/sweep`). Optional upstream override: `EMAIL_API_URL` (HTTPS public URLs only).
- **Optional Official WhatsApp Cloud API** (never personal WhatsApp Web automation): configure `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TEMPLATE_NAME` (default `deskmate_reminder`), `WHATSAPP_TEMPLATE_LANG` (default `en`), optional `WHATSAPP_GRAPH_URL` (default `https://graph.facebook.com`), plus explicit user opt-in (`whatsappOptIn`) in DeskMate `Setup` and `Cloud` toggled per task.
- A reminder will **not** reach your inbox when the PC is off unless this server is deployed externally and reachable over HTTPS with live provider credentials; local HTTP sink tests do not verify external inbox delivery.

---

## ![Platform Support](assets/icons/mic.svg) Platform Support & Verification Scope

| Platform / Scope | Build Status | Runtime Verification Status |
| --- | --- | --- |
| macOS ARM64 (`darwin-arm64`) | Built locally: `dist/DeskMate-1.0.0-mac-arm64.dmg` (155 MB), `dist/DeskMate-1.0.0-mac-arm64.zip` (151 MB), `dist/mac-arm64/DeskMate.app` (unsigned) | **Verified Partially Live**: packaged `.app` tray launch, 1440×900 responsive two-column UI, modal Help, tab switching, local Qwen 2.5 1.5B Metal inference, Hindi TTS detection, synthesized speech tests, and local SQLite sweep tested. **Unverified**: physical hardware microphone capture (TCC returned `NotAllowedError` / `denied` in headless session). |
| macOS Intel x64 (`darwin-x64`) | Configured via `.github/workflows/release-packages.yml` (`package:mac:x64`) | **CI Target — Untested Live**: needs Intel macOS runner so `sherpa-onnx-darwin-x64` and `@node-llama-cpp/mac-x64` native bindings match. |
| Windows x64 | Configured via `.github/workflows/release-packages.yml` (`package:win` -> NSIS `.exe`) | **CI Target — Untested Live**: native NSIS installer must build on Windows so `sherpa-onnx-win-x64` and `@node-llama-cpp/win-x64` native binaries match; live runtime not tested here. |
| Linux x64 | Configured via `.github/workflows/release-packages.yml` (`package:linux` -> `.AppImage`, `.deb`) | **CI Target — Untested Live**: native Linux build must run on Linux x64 so `sherpa-onnx-linux-x64` and `@node-llama-cpp/linux-x64` native binaries match; live runtime not tested here. |
| Synthetic Speech Benchmarks | `tests/deskmate.test.mjs` | **Limited Samples Only**: verified against macOS `say` voices (`Aman`, `Tara`, `Samantha`, `Rishi`, `Lekha`) — not a broad real-microphone accuracy guarantee. |

---

## ![Testing and Troubleshooting](assets/icons/limits.svg) Testing, Packaging, Troubleshooting, and License

- **Tests**: Run `npm test` to execute both `tests/deskmate.test.mjs` and `tests/security.test.mjs`. Local synthetic speech tests require macOS `say` / `afconvert` and downloaded models in `models/`.
- **Packaging & Installing**:
  - Large models (`models/whisper/` ~1.7 GB and `models/llm/` ~1.04 GiB) stay outside all installers (`package.json` `build.files`) while native addons (`sherpa-onnx*`, `@node-llama-cpp*`) are unpacked via `asarUnpack`.
  - **macOS (Apple Silicon)**: Run `npm run package:mac`, open `dist/DeskMate-1.0.0-mac-arm64.dmg` (or unzip `DeskMate-1.0.0-mac-arm64.zip`), drag `DeskMate.app` to Applications, and download models in **Setup** (unsigned local build — Gatekeeper may ask to Allow via Privacy & Security).
  - **macOS Intel / Windows x64 / Linux x64**: Trigger `.github/workflows/release-packages.yml` (`workflow_dispatch`) or run `npm run package:mac:x64`, `npm run package:win` (`.exe`), or `npm run package:linux` (`.AppImage` / `.deb`) directly on that target OS.
- **Troubleshooting**:
  - *Models missing / STT disabled*: Run `npm run setup:models` (~1.7 GB extracted in `models/`).
  - *Microphone denied on macOS*: Grant Microphone access to DeskMate / terminal host in System Settings -> Privacy & Security -> Microphone; typed commands stay usable at all times.
  - *Electron binary missing on npm 11+*: Approve Electron postinstall scripts or extract the Electron distribution into `node_modules/electron/dist` with `path.txt`.

### ![License](assets/icons/license.svg) License

DeskMate source code is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 Shaurya Tiwari`). DeskMate's MIT license applies only to repository source files created for DeskMate; third-party npm packages (`electron`, `sherpa-onnx-node`, `electron-builder`) and downloaded Silero VAD / Whisper ONNX model weights remain subject to their respective upstream licenses. UI action icons in `assets/tabler/` and `src/renderer/services/icons.mjs` use Tabler Icons (MIT License). Technology brand SVGs in `assets/logos/` (`electron.svg`, `nodedotjs.svg`, `sqlite.svg`, `onnx.svg`, `javascript.svg`, `resend.svg`, `whatsapp.svg`) are sourced from Simple Icons (CC0 1.0 Public Domain); trademarks belong to their respective owners.

---

## ![Project Structure](assets/icons/folder.svg) Repository Layout

```text
Virtual Desktop Mate/
├── assets/
│   ├── deskmate-logo.svg         Original radio-desk wordmark SVG
│   ├── deskmate-mark.svg         Radio-desk SVG app/tray mark
│   ├── icon.png                  512x512 desktop package icon
│   ├── icons/                    Custom SVG section icons
│   ├── logos/                    Local Simple Icons SVGs for Tech Stack
│   ├── tabler/                   Verified MIT Tabler outline icons
│   └── tray/                     Menu bar / tray PNG icons
├── cloud/server.js               Authenticated multi-tenant SQLite reminder server
├── scripts/setup-models.js       Downloads Silero VAD + Whisper Base & Small ONNX models
├── src/main/
│   ├── adapters/                 Allowlisted macOS, Windows, Linux OS adapters + URL validator
│   ├── cloudSync.js              Desktop opt-in cloud sync client
│   ├── main.js                   Electron main, tray, CSP/navigation guards, IPC handlers
│   ├── preload.js                Restricted window.deskmateAPI contextBridge
│   ├── speechEngine.js           In-memory Silero VAD + Whisper wake matcher & STT
│   └── store.js                  Atomic local JSON state persistence
├── src/renderer/
│   ├── services/                 micStream, wakeWord, stt, tts, router, time, llm, audioCue
│   └── index.html, styles.css, app.mjs, assistant.mjs
├── tests/
│   ├── deskmate.test.mjs         Unit, parser, adapter, speech, and cloud tests
│   └── security.test.mjs         Adversarial URL, IPC/injection, multi-tenant cloud, SSRF tests
└── LICENSE
```
