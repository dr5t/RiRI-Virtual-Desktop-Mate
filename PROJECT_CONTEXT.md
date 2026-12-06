# DeskMate — Project Context

## Overview
DeskMate is a local-first Electron desktop virtual assistant with an uncluttered editorial radio-desk UI, English/Hinglish/Hindi command support, `Asia/Kolkata` timezone handling, system tray launch on login (`Start with computer`), separated wake-word (`"Hey RiRI"`), STT, Hindi/English TTS, optional local LLM fallback, OS-specific adapters (`darwin`, `win32`, `linux`), and an optional server-side cloud reminder scheduler.

## Stable Decisions
- Main `Desk` screen shows wake/listening status, one command bar with speech language selector, quick actions, and today's real pending tasks; `Notes`, `Log`, and `Setup` live in dedicated tabs.
- Wake detection (`wakeWord.mjs`) and multilingual STT (`stt.mjs`) are kept separate; no audio is saved or uploaded, and no Hindi wake-word training is claimed.
- `Start with computer` launches DeskMate quietly into the tray/menu bar (`--launched-at-login` / `openAsHidden`); `powerMonitor` suspends wake listening during computer sleep.
- Cloud delivery (`cloud/server.js` + `src/main/cloudSync.js`) is strictly optional, requires per-task opt-in (`cloudSync: true`), keeps Resend/WhatsApp credentials server-side, prevents duplicate sends via `deliveryKey` + `sentAt`, syncs task completion across devices, and displays `Unavailable` when unconfigured.

## Run Commands
- Start desktop app: `npm start`
- Run focused tests: `npm test`
- Run optional cloud scheduler locally: `npm run cloud`
- Build unpacked OS targets: `npm run package:mac`, `npm run package:win`, `npm run package:linux`

## Completed & Limitations
- Completed UI declutter, restrained animations + `prefers-reduced-motion`, Hindi/Hinglish/English parser & IST time helpers, Hindi TTS voice selection (`Lekha (hi-IN)` detected on macOS), login-to-tray + `powerMonitor`, optional cloud scheduler (`cloud/server.js`), and focused tests (`6/6` passing) + Electron E2E verification.
- Limitations: live Windows/Linux runtime testing requires native Windows/Linux hosts; stock Electron `SpeechRecognition` lacks cloud speech keys; cloud reminders require hosting `cloud/server.js` with server-side `RESEND_API_KEY` (and optional official Meta WhatsApp Cloud API credentials).
