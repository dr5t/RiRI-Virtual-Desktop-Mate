# DeskMate

DeskMate is a local-first Electron desktop virtual assistant with an uncluttered editorial radio-desk interface. It runs a real offline `"Hey RiRI"` wake-word detector and offline multilingual Whisper speech-to-text (Hindi, Hinglish, English) via `sherpa-onnx-node`, speaks replies using OS voices (`Lekha hi-IN` when available), stores times in `Asia/Kolkata` (IST), supports `Start with computer` into the system tray/menu bar, and includes an optional server-side SQLite + email/official-WhatsApp cloud reminder scheduler for reminders while your computer is off.

## ![Console](assets/icons/console.svg) Features

- **Focused Radio-Desk UI**: Keeps the main `Desk` screen uncluttered—showing wake/listening status, one command bar with speech language selector, four quick actions, and today's real pending tasks—while placing `Notes`, `Log`, and `Setup` in their dedicated sections. Respects `prefers-reduced-motion` with restrained open, mic-ring, equalizer, and soft due-highlight animations.
- **System Tray & Start with Computer**: Optional `Start with computer` launches DeskMate quietly into the tray/menu bar (`--launched-at-login` / `openAsHidden`) with no DeskMate account login. Closing the window hides it to the tray until explicit quit.
- **Real Local Wake-Word Detector ("Hey RiRI")**:
  - Separate component (`src/main/speechEngine.js` + `src/renderer/services/wakeWord.mjs`) using **Silero VAD** (`silero_vad.onnx`) + **Whisper Small int8 (`language: 'en'`)** (falling back to Whisper Base int8) on in-memory 16 kHz PCM frames.
  - Chosen over `sherpa-onnx` `KeywordSpotter` (`gigaspeech-3.3M`), which returned zero matches for out-of-vocabulary `"Hey RiRI"` across thresholds `0.02..0.25`. Measured wake benchmarks: ~`0.55%` idle CPU over 3s silence, `760–866 ms` post-pause wake latency, and `0/4` false activations on `"Hey Siri"`, `"Hey Riya"`, and `"Hey really"`.
  - Runs locally only while DeskMate is running and the computer is awake (`powerMonitor` suspend/resume aware), with Mute and Pause controls.
  - On `"Hey RiRI"`, brings the window forward, plays a subtle chime, says `"Hmm, what’s on today?"`, captures one command until a natural pause, and replies in voice and text.
  - Never saves or uploads raw microphone recordings. Falls back cleanly to push-to-talk and typed commands when mic access or models are missing.
- **Real Offline Multilingual STT & Hindi TTS**:
  - Separate STT pipeline (`src/renderer/services/stt.mjs` + `speechEngine.js`) using **Silero VAD** + **Whisper Small int8** (or Whisper Base int8 fallback) supporting `Auto (HI/EN)`, `hi-IN`, `en-IN`, and `en-US` offline.
  - Text-to-speech (`src/renderer/services/tts.mjs`) picks an installed Hindi system voice (`hi-IN`) for Hindi/Hinglish replies and falls back to the default voice if none is installed.
- **Hindi, Hinglish & English Commands**: Tasks, IST reminders (`shaam 6 baje`), local notes, task completion, Brave/Chrome/YouTube searches, date/time, installed app launching, and OS media controls (`"play music"` opens YouTube results without claiming playback started).
- **Reminders & Cloud Fallback (PC Off)**:
  - In-session reminders trigger a desktop notification, softly highlight the pending task, and speak the reminder.
  - Optional cloud backend (`cloud/server.js`) persists tasks in SQLite (`node:sqlite`, with JSON fallback), syncs only tasks marked `Cloud`, prevents duplicate sends via `deliveryKey` + `sentAt`, syncs task completion across devices, formats times in `Asia/Kolkata`, and supports **Email first** plus **optional official WhatsApp Cloud API**. Displays `Unavailable` when unconfigured.

## ![Stack](assets/icons/stack.svg) Requirements & Tech Stack

- **Runtime**: Node.js v22+ (v26 tested; built-in `node:sqlite` used by `cloud/server.js`), npm, Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- **Offline Speech**: `sherpa-onnx-node` (prebuilt native N-API binaries for `darwin-arm64`, `darwin-x64`, `win32-x64`, `win32-arm64`, `win32-ia32`, `linux-x64`, `linux-arm64`) + Silero VAD + Whisper ONNX models
- **OS Adapters**: `src/main/adapters/darwin.js` (macOS), `win32.js` (Windows), `linux.js` (Linux)
- **Permissions**: Microphone permission (prompted when enabling wake listening or Push to Talk) and desktop notifications

## ![Browser](assets/icons/browser.svg) Installation & Model Setup

1. Install Node dependencies:

```bash
npm install
```

2. Download local offline speech models into `models/` (~800 MB total for `silero_vad.onnx`, `sherpa-onnx-whisper-base` for wake detection, and `sherpa-onnx-whisper-small` for multilingual Hindi/Hinglish/English STT):

```bash
npm run setup:models
```

On npm 11+, if Electron postinstall scripts were skipped, approve Electron install scripts (`npm install-scripts approve electron`) or extract the cached Electron zip into `node_modules/electron/dist` and create `node_modules/electron/path.txt`.

## ![Mic](assets/icons/mic.svg) Run, Test & Package

Start the desktop app:

```bash
npm start
```

Run focused tests (live `speechEngine` wake + Hindi/English audio, parser, IST time, TTS voice fallback, OS adapters, SQLite closed-app cloud sweep, reduced-motion CSS):

```bash
npm test
```

Build unpacked OS targets separately in `dist/`:

```bash
npm run package:mac
npm run package:win
npm run package:linux
```

## ![Notes](assets/icons/notes.svg) Supported Commands

| Language / Type | Example Command |
| --- | --- |
| Wake Phrase | `Hey RiRI` (local Silero VAD + Whisper Base EN wake gate) |
| Tasks (Hinglish/Hindi) | `Aaj mere kya tasks hain?`, `आज मेरे क्या काम हैं`, `Mera pending kaam bata.` |
| Reminders (IST) | `RiRI, DBMS revision shaam 6 baje yaad dila dena.` |
| Task Completion | `Complete DBMS revision`, `DBMS revision complete karo` |
| YouTube in Brave | `Brave kholo aur YouTube par lo-fi music search karo.` |
| Web Search in Chrome | `Chrome mein HTML form tutorials search karo.` |
| Local Notes | `Normalization par note save karo.`, `Save a note about normalization` |
| Music Results | `Play music` (opens YouTube results; never claims playback started) |
| Apps & Media | `Open Calculator`, `Terminal kholo`, `Pause music`, `Next track` |
| Date & Time (IST) | `What time is it?`, `Aaj ki date kya hai?` |

## ![Safety](assets/icons/safety.svg) Cloud Reminder Backend Setup (Email & Official WhatsApp)

Local tasks, notes, and in-session reminders require **no sign-in and no API keys**. For reminders when your computer is off:

1. Host `cloud/server.js` (for example on a VPS, Fly.io, Render persistent disk, or Railway) with `npm run cloud` and these server-side environment variables:
   - `DESKMATE_CLOUD_SECRET` — **required** shared bearer token protecting `/api/tasks`, `/api/tasks/sync`, `/api/tasks/:id/complete`, and `/api/sweep` (`503` if unset, `401` on invalid token)
   - `CLOUD_DB_PATH` — path to persistent SQLite database (defaults to `cloud/cloud-db.sqlite`)
   - `RESEND_API_KEY` and `EMAIL_FROM` — required for **Email** delivery via Resend (free tier available; API key stays server-side)
   - `EMAIL_API_URL` — optional override (defaults to `https://api.resend.com/emails`)
   - **Optional Official WhatsApp Cloud API** (never personal WhatsApp Web): requires Meta Business verification, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, approved utility template (`WHATSAPP_TEMPLATE_NAME`, default `deskmate_reminder_ist`), explicit user opt-in in DeskMate `Setup`, and Meta template charges where applicable.
2. In DeskMate **Setup -> Cloud Reminders**, enable **Enable Cloud Sync**, enter the HTTPS scheduler URL, bearer token, email, and optional WhatsApp opt-in.
3. Check **Cloud** on individual tasks you want delivered while your computer is off.

## ![Folder](assets/icons/folder.svg) Project Structure

```text
Virtual Desktop Mate/
├── assets/icons/ & assets/tray/   Custom SVG doc icons and tray PNG icons
├── cloud/server.js                Persistent SQLite sync API and reminder scheduler
├── scripts/setup-models.js        Downloads Silero VAD + Whisper Base & Small models
├── src/main/
│   ├── adapters/                  macOS, Windows, Linux browser/app/media adapters
│   ├── cloudSync.js               Desktop opt-in cloud sync client
│   ├── main.js                    Window, Tray, Start with computer, powerMonitor, IPC
│   ├── preload.js                 Validated contextBridge API
│   ├── speechEngine.js            Offline VAD + Hey RiRI wake gate + Whisper STT
│   └── store.js                   Local JSON persistence (Asia/Kolkata ready)
├── src/renderer/
│   ├── services/                  micStream, time, wakeWord, audioCue, stt, tts, llm, router
│   ├── assistant.mjs              Assistant facade
│   ├── index.html, styles.css, app.mjs
└── tests/deskmate.test.mjs        Focused test suite
```

## ![Limits](assets/icons/limits.svg) Limitations & Supported OSes

- **Wake-Word Model Scope**: `"Hey RiRI"` detection uses Silero VAD + Whisper Small int8 (`language: 'en'`), not `sherpa-onnx` `KeywordSpotter` (`gigaspeech-3.3M` failed to match `"Hey RiRI"`) and not a Hindi-trained wake model. No Hindi wake-word training is claimed.
- **Live Microphone Capture**: In this headless macOS test session, macOS TCC returned `status: denied` (`NotAllowedError`) for `Electron.app`; real interactive macOS microphone permission grant and live spoken voice capture from physical hardware remain to be confirmed in an interactive user desktop session. Offline wake and Hinglish/Hindi STT were verified using synthesized 16 kHz WAV audio (`macOS say` voices `Aman`, `Tara`, `Rishi`, `Lekha`, `Samantha`) fed through `speechEngine.js`.
- **OS Verification Scope**:
  - **macOS (`darwin-arm64`)**: Live Electron launch, `--launched-at-login` tray startup, `NotAllowedError` permission fallback, offline wake + Hindi/English audio transcription, `Lekha (hi-IN)` Hindi TTS detection, and closed-app local SQLite cloud sweep were verified.
  - **Windows x64 & Linux x64**: Unpacked builds (`dist/win-unpacked/DeskMate.exe` and `dist/linux-unpacked/deskmate`) succeeded and `sherpa-onnx-node` ships prebuilt x64 binaries, while **live runtime execution on Windows x64 and Linux x64 is untested** (no Windows/Linux/Docker host here).
- **PC-Off Hosted Delivery**: Closed-app sweep and duplicate-send prevention were verified locally with Electron quit against a local HTTP test email sink. **Hosted PC-off delivery to a real external inbox is unverified** until `cloud/server.js` is deployed with a real `RESEND_API_KEY` (and optional Meta WhatsApp credentials).
