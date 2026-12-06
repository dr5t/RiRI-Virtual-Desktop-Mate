# DeskMate — Project Context

## Overview
DeskMate is a local-first desktop virtual assistant built as an Electron application with an editorial college-desk / radio-console aesthetic (off-white paper `#F4EFE4`, charcoal `#1D1C1A`, tomato-red `#D9412C`, acid-green `#B6EC2E`).

## Architecture
- `src/main/main.js`: Electron main process (`BrowserWindow` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`), validated IPC handlers, macOS microphone permission check, and native notifications.
- `src/main/preload.js`: Narrow `contextBridge` API (`window.deskmateAPI`) exposing only validated task, note, settings, history, notification, and browser-search methods.
- `src/main/store.js`: Atomic JSON persistence in Electron `app.getPath('userData')/deskmate-data.json` for `notes`, `tasks`, `history`, and `settings` (no demo seed data).
- `src/main/browsers.js`: Allowlisted browser detection (`brave`, `chrome`, `safari`, `default`) and safe `https://` search URL launcher (`execFile('/usr/bin/open', ...)` on macOS, `shell.openExternal` for default browser, no shell command interpolation).
- `src/renderer/assistant.mjs`: Local rule-based command parser (`parseCommand`), single-utterance Web Speech listener (`startListening`), speech synthesis (`speakResponse`), command dispatcher (`executeCommand`), and persistence wrappers.
- `src/renderer/app.mjs`, `src/renderer/index.html`, `src/renderer/styles.css`: Editorial radio-console UI, live clock, active-session reminder checker, keyboard focus and `prefers-reduced-motion` support.
- `assets/icons/*.svg`: Custom editorial SVG icons used in `README.md`.
- `tests/deskmate.test.mjs`: Node built-in test suite (`node --test`) verifying parser, URL safety/fallback, local persistence, spoken reply toggle, and voice fallback.

## Key Decisions
- Used Electron + modular vanilla ES modules instead of a heavy frontend bundler to keep dependencies minimal (`electron`, `electron-builder`) and make core logic directly testable with `node --test`.
- Used strict local rule-based parsing (`parseCommand`) with no cloud API keys or external voice/data transmission.
- Music commands open YouTube search results and never claim playback started automatically.
- Reminders notify only while DeskMate is open; no background OS daemon is installed.

## Run Commands
- Install dependencies: `npm install`
- Run desktop app: `npm start`
- Run unit tests: `npm test`
- Package macOS app: `npm run package:mac`

## Status & Next Step
- Implemented Electron main/preload/renderer architecture, local JSON persistence, safe browser launching, rule-based parser, editorial radio-console UI, custom SVG README icons, and `tests/deskmate.test.mjs`.
- Verified `npm test` (5/5 passing) and Electron runtime launch (`contextIsolation: true`, `nodeIntegration: false`, IPC preload bridge, notes, reminders, task completion, spoken toggle, browser fallback, and mic permission error handling).
- Note on npm 11+: if `npm install` skips `electron` postinstall scripts, ensure `node_modules/electron/dist` and `node_modules/electron/path.txt` are populated before running `npm start`.
- Next step: run `npm start` for manual desktop testing with microphone and browser launches, or `npm run package:mac` to build a `.app` directory in `dist/`.
