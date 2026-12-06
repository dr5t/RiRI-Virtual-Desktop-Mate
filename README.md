# DeskMate

DeskMate is a local-first desktop virtual assistant designed with an editorial college-desk and radio-console aesthetic. Built with Electron for a college mini project, it combines push-to-talk voice capture, typed command fallback, browser and YouTube search launching, local scratch notes, today's task board, and in-session due reminders without requiring cloud API keys.

## ![Console](assets/icons/console.svg) Features

- **Push-to-Talk Voice & Typed Command Bar**: Captures a single spoken command on mic click (never listens continuously), falls back cleanly when speech recognition or mic access is unavailable, and supports full keyboard command entry.
- **Spoken Replies Toggle**: Uses system/browser Speech Synthesis for concise confirmations only after an action succeeds, controlled by a persisted `ON`/`OFF` switch.
- **Browser & YouTube Launching**: Parses commands targeting Brave, Chrome, Safari, or the system default browser, detects installed browsers, opens encoded HTTPS search URLs, and offers a one-click Default Browser fallback if a requested browser is missing or fails to launch.
- **Local Scratch Notes**: Create, view, and delete notes via voice/typed commands or the inline composer, persisted locally with a real empty state.
- **Today's Board & Reminders**: Parse reminders with clock or relative times (for example `6:30 PM` or `in 15 minutes`), mark tasks complete or delete them, and trigger desktop notifications plus optional spoken alerts when due while the app is open.
- **Command Log & Utilities**: Supports current time, today's date, task summaries, built-in command help, and a persistent local command history.

## ![Stack](assets/icons/stack.svg) Tech Stack

- **Desktop Shell**: Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- **Frontend**: Modular HTML, CSS, and ES Modules (`src/renderer/`)
- **Persistence**: Atomic local JSON storage (`app.getPath('userData')/deskmate-data.json`)
- **Voice & Speech**: Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` + `speechSynthesis`)
- **Packaging & Tests**: `electron-builder` and Node.js built-in test runner (`node --test`)

## ![Browser](assets/icons/browser.svg) Installation

1. Ensure Node.js (v20+ recommended) and npm are installed.
2. Install dependencies:

```bash
npm install
```

3. If npm blocked postinstall scripts for Electron, verify or download the binary with:

```bash
node node_modules/electron/install.js
```

## ![Mic](assets/icons/mic.svg) Run & Package

Start the DeskMate desktop app:

```bash
npm start
```

Run the focused unit test suite:

```bash
npm test
```

Package an unpacked macOS `.app` build in `dist/`:

```bash
npm run package:mac
```

## ![Notes](assets/icons/notes.svg) Supported Commands

| Category | Example Commands |
| --- | --- |
| YouTube Search | `Open Brave and search YouTube for lo-fi study music` |
| Browser YouTube | `Search YouTube for Arijit Singh in Chrome` |
| Web Search | `Open Chrome and search for HTML form tutorials` |
| Music Results | `Play music` or `Play lo-fi study music` |
| Notes | `Save a note about normalization` |
| Reminders | `Remind me to finish DBMS at 6:30 PM` or `Remind me in 15 minutes to stretch` |
| Desk Info | `What time is it?`, `What's today's date?`, `Show today's tasks`, `Help` |

## ![Folder](assets/icons/folder.svg) Project Structure

```text
Virtual Desktop Mate/
├── assets/icons/           Custom editorial SVG icons
├── src/
│   ├── main/
│   │   ├── main.js         Electron window, IPC handlers, notifications
│   │   ├── preload.js      Validated contextBridge API (deskmateAPI)
│   │   ├── browsers.js     Browser detection & safe HTTPS URL launching
│   │   └── store.js        Local JSON persistence with validation
│   └── renderer/
│       ├── index.html      Editorial radio-console layout
│       ├── styles.css      Paper/charcoal/tomato/acid-green theme
│       ├── assistant.mjs   Parser, speech, command execution helpers
│       └── app.mjs         UI state, DOM events, active reminder timer
├── tests/
│   └── deskmate.test.mjs   Focused unit tests for core assistant flows
├── PROJECT_CONTEXT.md      Concise project context and architecture log
└── package.json
```

## ![Safety](assets/icons/safety.svg) Data & Safety

- Notes, tasks, settings, and command history are stored locally in the Electron `userData` directory.
- No notes, commands, or voice audio are sent to a custom backend server.
- IPC handlers validate senders and payloads, allow only `brave`, `chrome`, `safari`, or `default`, and restrict launched destinations to encoded `https://` YouTube or Google search URLs without shell command interpolation.

## ![Limits](assets/icons/limits.svg) Limitations

- **Reminders while closed**: Desktop notifications and spoken alerts fire only while DeskMate is running. Background OS scheduling when the app is closed is not implemented.
- **Voice recognition in Electron**: Electron builds often lack cloud speech-recognition keys required by Chromium's `SpeechRecognition` engine, or macOS may deny microphone access; in those cases DeskMate catches the error and falls back cleanly to the typed command bar.
- **Music playback**: Asking to play music opens YouTube search results in the chosen browser; DeskMate does not control YouTube playback or claim music is already playing.
- **Local rule parser**: Intent matching uses deterministic local rules rather than an LLM, so commands outside the supported patterns return an explicit unsupported-command message.
