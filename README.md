# DeskMate

DeskMate is a local-first Electron desktop virtual assistant with an uncluttered editorial radio-desk interface. It supports English, Hinglish, and Hindi commands, `Asia/Kolkata` (IST) reminders, system tray / menu-bar launch on login (`Start with computer`), opt-in `"Hey RiRI"` wake-word detection, separated speech-to-text and Hindi/English voice synthesis, OS adapters for macOS, Windows, and Linux, and an optional cloud reminder scheduler for reminders when your computer is off.

## ![Console](assets/icons/console.svg) Features

- **Focused Radio-Desk UI**: Keeps the main `Desk` screen uncluttered—showing wake/listening status, one command bar with language selector, quick actions, and today's real pending tasks—while placing `Notes`, `Log`, and `Setup` in their dedicated sections. Respects `prefers-reduced-motion` with restrained open, mic-ring, equalizer, and soft due-highlight animations.
- **System Tray & Start with Computer**: Optional `Start with computer` setting launches DeskMate quietly into the tray/menu bar without requiring any DeskMate account login. Closing the window hides it to the tray until explicit quit.
- **Separated Voice Pipeline**:
  - Wake-word detector (`src/renderer/services/wakeWord.mjs`) runs locally only while DeskMate is running and the computer is awake (`powerMonitor` suspend/resume aware), with Mute and Pause controls.
  - On `"Hey RiRI"`, brings the window forward, plays a subtle chime, says `"Hmm, what’s on today?"`, captures one command until a natural pause, and replies in voice and text.
  - Multilingual speech-to-text (`src/renderer/services/stt.mjs`) supports `Auto (HI/EN)`, `hi-IN`, `en-IN`, and `en-US`, keeping push-to-talk and typed commands available if wake detection is unavailable.
  - Text-to-speech (`src/renderer/services/tts.mjs`) selects an installed Hindi system voice (`hi-IN`, e.g., Lekha on macOS) for Hindi/Hinglish replies and falls back cleanly if unavailable.
  - Raw microphone audio is never saved or uploaded.
- **Hindi, Hinglish & English Commands**: Tasks, IST reminders (`shaam 6 baje`), local notes, task completion, Brave/Chrome/YouTube searches, date/time, installed app launching, and OS media controls (`"play music"` opens YouTube results without claiming playback started).
- **Reminders & Optional Cloud Delivery**:
  - Local reminders show a desktop notification, softly highlight the task row, and speak the reminder while DeskMate is open.
  - Optional cloud sync (`cloud/server.js`) syncs only tasks you explicitly opt in (`Cloud`), prevents duplicate sends, syncs task completions across devices, formats times in `Asia/Kolkata`, and supports **Email first** plus **optional official WhatsApp Cloud API**. When unconfigured, cloud fallback is clearly shown as `Unavailable`.

## ![Stack](assets/icons/stack.svg) Requirements & Tech Stack

- **Desktop App**: Node.js v20+, npm, Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- **OS Adapters**: `src/main/adapters/darwin.js` (macOS), `win32.js` (Windows), `linux.js` (Linux)
- **Cloud Scheduler (Optional)**: Node.js HTTP server + JSON DB (`cloud/server.js`)
- **Permissions**:
  - Microphone permission (prompted only when enabling wake listening or Push to Talk)
  - Desktop notifications (for due in-session reminders)

## ![Browser](assets/icons/browser.svg) Installation

```bash
npm install
```

On npm 11+, if install scripts for Electron are blocked, approve Electron install scripts (`npm install-scripts approve electron`) or extract the cached Electron zip into `node_modules/electron/dist` and create `node_modules/electron/path.txt`.

## ![Mic](assets/icons/mic.svg) Run, Test & Package

Start the desktop app:

```bash
npm start
```

Run focused tests (wake-word/fallback, Hindi & English commands, IST reminders, task completion, browser/OS safety, cloud deduplication, reduced-motion CSS):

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
| Tasks (Hinglish/Hindi) | `Aaj mere kya tasks hain?`, `Mera pending kaam bata.` |
| Reminders (IST) | `RiRI, DBMS revision shaam 6 baje yaad dila dena.` |
| Task Completion | `Complete DBMS revision`, `DBMS revision complete karo` |
| YouTube in Brave | `Brave kholo aur YouTube par lo-fi music search karo.` |
| Web Search in Chrome | `Chrome mein HTML form tutorials search karo.` |
| Local Notes | `Normalization par note save karo.`, `Save a note about normalization` |
| Music Results | `Play music` (opens YouTube results; never claims playback started) |
| Apps & Media | `Open Calculator`, `Terminal kholo`, `Pause music`, `Next track` |
| Date & Time (IST) | `What time is it?`, `Aaj ki date kya hai?` |

## ![Safety](assets/icons/safety.svg) Optional Cloud Setup (Email & Official WhatsApp)

Local tasks, notes, and in-session reminders require **no sign-in and no API keys**. To receive reminders while your computer is off:

1. Host `cloud/server.js` (or run locally via `npm run cloud`) with server-side environment variables:
   - `DESKMATE_CLOUD_SECRET` — shared bearer token for desktop sync authentication
   - `RESEND_API_KEY` and `EMAIL_FROM` — required for **Email** delivery via Resend (free tier available; API key stays server-side)
   - **Optional Official WhatsApp Cloud API** (never automates personal WhatsApp Web): requires a Meta Business account, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, an approved utility template (`WHATSAPP_TEMPLATE_NAME`, default `deskmate_reminder_ist`), explicit user opt-in in DeskMate `Setup`, and Meta per-conversation template charges where applicable.
2. In DeskMate **Setup -> Cloud Reminders**, enable **Enable Cloud Sync**, enter your scheduler URL, bearer token, email, and (if opted in) WhatsApp E.164 number.
3. Check **Cloud** on individual tasks you want delivered while your computer is off.

## ![Folder](assets/icons/folder.svg) Project Structure

```text
Virtual Desktop Mate/
├── assets/icons/ & assets/tray/   Custom SVG doc icons and tray PNG icons
├── cloud/server.js                Optional cloud sync API, DB, and 30s scheduler
├── src/main/
│   ├── adapters/                  macOS, Windows, Linux browser/app/media adapters
│   ├── cloudSync.js               Desktop opt-in cloud sync client
│   ├── main.js                    Window, Tray, Start with computer, powerMonitor, IPC
│   ├── preload.js                 Validated contextBridge API
│   └── store.js                   Local JSON persistence (Asia/Kolkata ready)
├── src/renderer/
│   ├── services/                  time, wakeWord, audioCue, stt, tts, llm, router
│   ├── assistant.mjs              Assistant facade
│   ├── index.html, styles.css, app.mjs
└── tests/deskmate.test.mjs        Focused test suite
```

## ![Limits](assets/icons/limits.svg) Limitations

- **Wake-Word Engine in Electron**: Wake detection (`"Hey RiRI"`) and Hindi STT are separate components. Stock Electron builds typically lack cloud speech keys required by Chromium's `SpeechRecognition`, so live wake/STT may report `unsupported` in Electron; Push to Talk, `Test "Hey RiRI"`, and typed Hindi/Hinglish/English commands remain available. No Hindi wake-word model training is performed or claimed.
- **Cross-OS Verification**: Automated tests verify macOS, Windows, and Linux adapter logic with mocks, and `electron-builder` builds `mac-arm64`, `win-arm64-unpacked`, and `linux-arm64-unpacked` targets, while live runtime verification was performed on macOS only.
- **Media Controls**: macOS confirms state for running Spotify/Apple Music; Linux requires `playerctl` (`pactl` for volume); Windows `SendKeys` cannot confirm player playback state.
- **Cloud Delivery**: Disabled by default (`Unavailable`). Messages are sent only when an external `cloud/server.js` host with valid server-side credentials is configured and the task is explicitly opted in.
