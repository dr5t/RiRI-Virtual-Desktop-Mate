# DeskMate

DeskMate is a local-first desktop virtual assistant with an editorial college-desk and radio-console interface. Built with Electron, it runs as a real desktop app with a system tray / menu-bar controller, optional Start on login, opt-in local wake-word detection (`"Hey RiRI"`), push-to-talk speech capture, typed command fallback, cross-OS adapters for macOS, Windows, and Linux, local notes and reminders, and validated command routing.

## ![Console](assets/icons/console.svg) Features

- **System Tray & Start on Login**: Lives in the macOS menu bar or Windows/Linux system tray (`Show/Hide`, `Hands-Free Wake`, `Mute Mic`, `Spoken Replies`, `Start on Login`, `Quit`). Closing the window hides DeskMate to the tray until you quit explicitly.
- **Hands-Free Wake Mode ("Hey RiRI")**: Disabled by default until enabled by the user. Plays a subtle listening cue, says `"Hmm, what’s on today?"`, captures a single command, shows the transcript, performs the validated action, and shows/speaks the result. Includes Pause Wake, Mute Mic, live local RMS mic-level meter, and a `Test "Hey RiRI" Cue` button. Raw microphone audio is never saved or uploaded.
- **Push-to-Talk & Always-On Typed Fallback**: Single-utterance capture on click plus a persistent typed command bar, clickable example chips, and graceful error states for denied mic access or unsupported speech engines.
- **Separated Assistant Pipeline**:
  - Wake-word detection (`src/renderer/services/wakeWord.mjs`)
  - Listening cue (`src/renderer/services/audioCue.mjs`)
  - Single-command speech-to-text (`src/renderer/services/stt.mjs`)
  - Text-to-speech (`src/renderer/services/tts.mjs`)
  - Optional local/user-configured LLM fallback (`src/renderer/services/llm.mjs`, off by default)
  - Strict allowlisted intent validation and routing (`src/renderer/services/router.mjs`)
  - OS-specific adapters (`src/main/adapters/darwin.js`, `win32.js`, `linux.js`)
- **First Command Set**:
  - Open detected desktop apps (`Notes`/`Notepad`, `Calculator`, `Terminal`, `VS Code`, `Spotify`, `Music`, `Finder`/`Explorer`, `Settings`, `Brave`, `Chrome`, `Safari`, `Edge`, `Firefox`)
  - Search YouTube or the web in `Brave`, `Chrome`, `Safari`, `Edge`, `Firefox`, or `Default Browser` (with one-click Default Browser fallback if missing)
  - Treat `"play music"` as opening YouTube search results without claiming playback started
  - Date and current time
  - Local scratch notes (create, view, delete, or confirm clearing all notes)
  - Today's board tasks and reminders with live in-session desktop notifications
  - OS media controls (`pause music`, `resume music`, `next track`, `previous track`, `mute`, `unmute`, `volume up`, `volume down`) — only confirms playback when the OS player reports status
- **Destructive Action Confirmation**: Voice or typed destructive commands (such as `Delete all notes` or `Clear command history`) pause and ask for explicit `Confirm` / `Cancel` button approval before running.

## ![Stack](assets/icons/stack.svg) Tech Stack

- **Desktop Runtime**: Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- **OS Adapters**: Dedicated Node adapters for `darwin`, `win32`, and `linux`
- **Renderer**: Modular HTML, CSS, and ES Modules (`src/renderer/`)
- **Persistence**: Local atomic JSON store (`app.getPath('userData')/deskmate-data.json`)
- **Audio & Speech**: Web Audio API listening cue, `AnalyserNode` mic meter, Web Speech API (`SpeechRecognition` / `speechSynthesis`)
- **Packaging & Tests**: `electron-builder` (`mac`, `win`, `linux` targets) and `node --test`

## ![Browser](assets/icons/browser.svg) Installation

1. Install Node.js (v20+) and npm.
2. Install dependencies:

```bash
npm install
```

3. On npm 11+, if install scripts for Electron are skipped, extract the Electron binary and create `node_modules/electron/path.txt`, or approve Electron install scripts via `npm install-scripts approve electron`.

## ![Mic](assets/icons/mic.svg) Run, Test & Package

Start the desktop app:

```bash
npm start
```

Run the unit test suite (covers wake phrase matching, command parsing, OS adapters, safety validation, and local storage):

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

| Category | Example Commands |
| --- | --- |
| Wake Phrase | `Hey RiRI` (when Hands-Free Wake is enabled) |
| Desktop Apps | `Open Calculator`, `Open Notes`, `Open Terminal`, `Open VS Code` |
| YouTube & Web | `Open Brave and search YouTube for lo-fi study music`, `Search YouTube for Arijit Singh in Chrome`, `Open Chrome and search for HTML form tutorials` |
| Music Results | `Play music`, `Play lo-fi study music` |
| Media Controls | `Pause music`, `Resume music`, `Next track`, `Previous track`, `Mute volume`, `Volume up` |
| Notes | `Save a note about normalization`, `Delete all notes` (asks confirmation) |
| Reminders & Tasks | `Remind me to finish DBMS at 6:30 PM`, `Remind me in 15 minutes to stretch`, `Show today's tasks` |
| Desk Info | `What time is it?`, `What's today's date?`, `Help`, `Clear command history` (asks confirmation) |

## ![Folder](assets/icons/folder.svg) Project Structure

```text
Virtual Desktop Mate/
├── assets/
│   ├── icons/                 Custom editorial SVG icons for documentation
│   └── tray/                  Menu-bar / system tray PNG icons
├── src/
│   ├── main/
│   │   ├── adapters/
│   │   │   ├── shared.js      Allowlists, URL builder, app alias normalizer
│   │   │   ├── darwin.js      macOS browser/app/AppleScript media adapter
│   │   │   ├── win32.js       Windows browser/app/PowerShell media adapter
│   │   │   ├── linux.js       Linux browser/app/playerctl/pactl adapter
│   │   │   └── index.js       Platform adapter selector and safe wrappers
│   │   ├── main.js            Electron window, Tray, login item, IPC handlers
│   │   ├── preload.js         Validated contextBridge API (deskmateAPI)
│   │   └── store.js           Local JSON persistence for data and settings
│   └── renderer/
│       ├── services/
│       │   ├── audioCue.mjs   Subtle Web Audio activation chime
│       │   ├── wakeWord.mjs   Local "Hey RiRI" wake monitor & mute/pause gate
│       │   ├── stt.mjs        Single-command speech-to-text capture
│       │   ├── tts.mjs        System/browser speech synthesis & wait helper
│       │   ├── llm.mjs        Optional local/HTTPS JSON intent fallback
│       │   └── router.mjs     Rule parser, strict validator, action executor
│       ├── assistant.mjs      Unified renderer assistant facade
│       ├── index.html         Editorial radio-console layout
│       ├── styles.css         Paper/charcoal/tomato/acid-green theme
│       └── app.mjs            UI state, tray sync, reminder loop, DOM wiring
├── tests/
│   └── deskmate.test.mjs      Unit tests for parser, adapters, store, safety
├── PROJECT_CONTEXT.md         Concise project context and verification status
└── package.json
```

## ![Safety](assets/icons/safety.svg) Permissions, Model Downloads & Optional Keys

- **Microphone Permission**: Required only when you enable `Wake "Hey RiRI"` or click `Push to Talk`. On macOS, `NSMicrophoneUsageDescription` is included in packaged builds (`extendInfo`), and macOS prompts via System Settings (`Privacy & Security > Microphone`).
- **Notifications**: Uses native OS notifications for reminders due while DeskMate is running.
- **Start on Login**:
  - macOS & Windows: Uses Electron `app.setLoginItemSettings`.
  - Linux: Writes/removes `~/.config/autostart/deskmate.desktop`.
- **Model Downloads & Optional Keys**:
  - **No API key is required** for DeskMate's core desktop assistant, rule-based commands, notes, tasks, browser launching, app launching, or media controls.
  - **Optional Local LLM**: Off by default in the `Setup` tab. If you want natural-language fallback beyond fixed command patterns, install [Ollama](https://ollama.com) locally, pull a model (for example `ollama pull llama3.2:3b`), and enable `Local LLM Fallback` pointing to `http://127.0.0.1:11434/api/generate`. LLM output is strictly parsed as JSON and passed through `validateIntent` before any action runs; shell execution is never permitted.
  - **Speech Recognition in Electron**: Chromium's built-in `SpeechRecognition` engine in stock Electron binaries typically requires Google Speech API keys (not bundled here) or may return `network`/`service-not-allowed` errors. When unavailable, DeskMate disables wake capture gracefully and keeps `Test "Hey RiRI" Cue` and typed commands active.

## ![Limits](assets/icons/limits.svg) Limitations & Unsupported Actions

- **Cross-OS Verification Scope**: Automated unit tests verify macOS, Windows, and Linux adapter logic with mocked filesystem/process calls, and `electron-builder` builds `mac-arm64`, `win-arm64-unpacked`, and `linux-arm64-unpacked` targets. Live runtime execution was verified on macOS; native Windows and Linux desktop UI/tray runs require running on Windows or a Linux desktop session.
- **Wake-Word Engine**: Without an external offline speech binary or speech-enabled browser engine, stock Electron cannot run offline wake-word transcription on its own and falls back cleanly to an explicit `unsupported` state with `Test "Hey RiRI" Cue` and typed commands.
- **Media Playback Confirmation**:
  - macOS confirms playback state for running `Spotify` or `Apple Music` via AppleScript.
  - Linux confirms playback state via `playerctl` (requires `playerctl` installed and an active MPRIS player; `pactl` required for volume/mute).
  - Windows sends virtual media keys via PowerShell `SendKeys`, which cannot verify which player received the keystroke, so playback confirmation is reported as unconfirmed.
  - Browser YouTube `"play music"` commands open search results and do not auto-play or confirm track playback.
- **Reminders While Closed**: Reminders fire notifications only while DeskMate is open (running in the window or system tray).
- **Arbitrary Commands / Unlisted Apps**: Only allowlisted desktop apps and `https://` search URLs can launch; arbitrary shell commands and unlisted binaries are blocked.
