# DeskMate — Project Context

## Overview
DeskMate is a local-first Electron desktop virtual assistant with an editorial radio-console UI, tray/menu-bar presence, optional Start on login, opt-in `"Hey RiRI"` wake-word controller, separated STT/TTS/cue/LLM/router services, and OS-specific adapters for macOS, Windows, and Linux.

## Architecture
- `src/main/main.js`: Electron window (hide-to-tray on close), `Tray` menu synced with renderer state, `Start on Login` (`app.setLoginItemSettings` on macOS/Windows, `~/.config/autostart/deskmate.desktop` on Linux), and validated IPC handlers.
- `src/main/preload.js`: Narrow `contextBridge` API (`window.deskmateAPI`) with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- `src/main/adapters/`: `shared.js`, `darwin.js`, `win32.js`, `linux.js`, `index.js` — installed browser/app detection, safe `https://` search URL launching, allowlisted app launching, and OS media controls.
- `src/main/store.js`: Atomic JSON persistence in `userData/deskmate-data.json` for `notes`, `tasks`, `history`, and `settings`.
- `src/renderer/services/`: `wakeWord.mjs`, `audioCue.mjs`, `stt.mjs`, `tts.mjs`, `llm.mjs`, and `router.mjs`.
- `src/renderer/assistant.mjs`, `app.mjs`, `index.html`, `styles.css`: Editorial console UI, `Desk | Tasks | Notes | Log | Setup` views, confirmation prompt for destructive actions, and active-session reminder checker.

## Important Run Commands
- Start desktop app: `npm start`
- Run unit tests: `npm test`
- Build unpacked OS targets: `npm run package:mac`, `npm run package:win`, `npm run package:linux`

## Completed & Pending
- Completed cross-OS adapter refactor, Tray + Start on Login support, separated wake/STT/TTS/cue/LLM/router modules, destructive action confirmation UI, expanded unit tests (5/5 passing), Electron E2E verification, and macOS/Windows/Linux unpacked packaging checks.
- Pending: manual live desktop testing on native Windows and Linux machines (only macOS runtime is directly runnable here).
