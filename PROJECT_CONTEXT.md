# DeskMate — Project Context

## Overview
DeskMate is a local-first Electron desktop virtual assistant with an uncluttered editorial radio-desk UI, offline `"Hey RiRI"` wake detection + offline Hindi/Hinglish/English Whisper STT (`sherpa-onnx-node`), `Asia/Kolkata` timezone handling, `Start with computer` into tray/menu bar, OS adapters (`darwin`, `win32`, `linux`), and an optional SQLite cloud reminder scheduler.

## Stable Decisions
- Main `Desk` screen keeps wake/listening status, one command bar with language selector, 4 quick chips, and today's real pending tasks; `Notes`, `Log`, and `Setup` stay in dedicated tabs.
- Wake detection (`wakeWord.mjs` -> `speechEngine.js` Silero VAD + Whisper Small int8 EN, fallback Base int8 EN) was chosen over `sherpa-onnx` `KeywordSpotter` (`gigaspeech-3.3M`), which failed to match out-of-vocabulary `"Hey RiRI"` across `0.02..0.25` thresholds. Measured wake metrics: `0.55%` idle CPU over 3s silence, `760–866 ms` post-speech wake latency, `0/4` false activations (`"Hey Siri"`, `"Hey Riya"`, `"Hey really"`). Multilingual command STT (`stt.mjs`) remains separate (`whisper-small-int8`). Mic PCM flows in memory only; raw audio is never saved or uploaded.
- `Start with computer` launches DeskMate quietly into the tray/menu bar (`--launched-at-login` / `openAsHidden`); `powerMonitor` suspends wake listening during sleep.
- Cloud delivery (`cloud/server.js` using `node:sqlite` + `src/main/cloudSync.js`) requires `DESKMATE_CLOUD_SECRET` (`503` if unset, `401` on invalid Bearer token via `timingSafeEqual`) on `/api/tasks`, `/api/tasks/sync`, `/api/tasks/:id/complete`, and `/api/sweep`, uses `BEGIN IMMEDIATE` claiming + `sentAt` to prevent duplicates, syncs completions across devices, and keeps Resend/WhatsApp keys server-side.

## Run Commands
- Download offline speech models (~800 MB): `npm run setup:models`
- Start desktop app: `npm start`
- Run focused tests: `npm test`
- Run optional cloud scheduler locally: `npm run cloud`
- Build unpacked OS targets: `npm run package:mac`, `npm run package:win` (x64), `npm run package:linux` (x64)

## Verification & Limitations
- Verified: `7/7` tests in `tests/deskmate.test.mjs` (synthesized Indian/US audio wake & Hinglish/Hindi STT -> `parseCommand`, `/api/sweep` & sync auth, SQLite deduplication, OS adapters, reduced-motion), `mac-arm64`, `win-unpacked` (x64), and `linux-unpacked` (x64) `electron-builder` builds, `--launched-at-login` tray startup on macOS, and closed-app local SQLite email sweep against a local test HTTP sink.
- Unverified / Needs Setup: Physical macOS microphone capture reported `NotAllowedError` (`status: denied`) in this headless session and needs interactive OS Microphone permission grant; live Windows x64 and Linux x64 execution is untested; hosted PC-off email/WhatsApp delivery to a real external inbox is unverified (no external host or `RESEND_API_KEY` configured).
