# DeskMate — Project Context

## Overview
DeskMate is a local-first Electron desktop virtual assistant with an uncluttered editorial radio-desk UI, real offline `"Hey RiRI"` wake detection + offline Hindi/Hinglish/English Whisper STT (`sherpa-onnx-node`), `Asia/Kolkata` timezone handling, `Start with computer` into tray/menu bar, OS adapters (`darwin`, `win32`, `linux`), and an optional SQLite cloud reminder scheduler.

## Stable Decisions
- Main `Desk` screen stays focused on wake/listening status, one command bar with language selector, 4 quick chips, and today's real pending tasks; `Notes`, `Log`, and `Setup` live in dedicated tabs.
- Wake detection (`wakeWord.mjs` -> `speechEngine.js` Silero VAD + Whisper Base int8 EN) and multilingual command STT (`stt.mjs` -> `speechEngine.js` Silero VAD + Whisper Small int8) are separate components. Mic PCM flows in memory over IPC (`micStream.mjs`); raw audio is never saved or uploaded. No Hindi wake-word training is claimed.
- `Start with computer` launches DeskMate quietly into the tray/menu bar (`--launched-at-login` / `openAsHidden`); `powerMonitor` suspends wake listening during sleep.
- Cloud delivery (`cloud/server.js` with `node:sqlite` + `src/main/cloudSync.js`) is optional, requires per-task opt-in (`cloudSync: true`), keeps Resend/WhatsApp credentials server-side, prevents duplicate sends via `deliveryKey` + `sentAt`, syncs completions across devices, and displays `Unavailable` when unconfigured.

## Run Commands
- Download offline speech models (~800 MB): `npm run setup:models`
- Start desktop app: `npm start`
- Run focused tests: `npm test`
- Run optional cloud scheduler locally: `npm run cloud`
- Build unpacked OS targets: `npm run package:mac`, `npm run package:win`, `npm run package:linux`

## Completed & Limitations
- Completed real offline `"Hey RiRI"` wake-word + Hindi/Hinglish/English Whisper Small STT (`7/7` tests passing including real audio synthesis), live macOS Electron mic enumeration + tray `--launched-at-login` check, and live closed-app SQLite cloud reminder delivery test against a local test email sink.
- Limitations: Windows & Linux live runtime is untested (adapter unit tests + `electron-builder` dir builds verified only); external Resend email / official Meta WhatsApp delivery requires hosting `cloud/server.js` with server-side API keys.
