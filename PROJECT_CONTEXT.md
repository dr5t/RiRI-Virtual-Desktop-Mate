# DeskMate — Project Context

## Overview
DeskMate is a local-first cross-platform Electron desktop assistant with an off-white/charcoal/tomato-red/acid-green radio-desk UI, in-memory offline `"Hey RiRI"` wake matching and Hindi/Hinglish/English Whisper STT (`sherpa-onnx-node`), follow-up voice turn support with `"stop"` / `"that's all"` / timeout exit, `Asia/Kolkata` reminders with overdue handling/snooze/dismissal, `Start with computer` tray mode, allowlisted OS adapters (`darwin`, `win32`, `linux`), optional Ollama / user-configured LLM conversation & intent routing, and an optional multi-tenant SQLite cloud reminder scheduler.

## Stable Decisions & Security Model
- **UI, Icons & Sound Cues**: Keep `Desk` focused on explicit states (`ASLEEP`, `WAKE ARMED`, `LISTENING` / `FOLLOW-UP`, `SPEAKING`, `MUTED`, `MIC DENIED`, `UNSUPPORTED`), transcript/status, quick chips, and today's pending tasks; `Tasks`, `Notes`, `Log`, and `Setup` stay in secondary tabs. Use Tabler outline icons (`assets/tabler/` -> `src/renderer/services/icons.mjs`, MIT License; no Lucide or emojis), `assets/deskmate-mark.svg` / `assets/icon.png` for UI/window/tray/packages, restrained Web Audio activation & deactivation cues (`cues-toggle`, zero startup sounds), and `prefers-reduced-motion` compliance.
- **Voice & Built-In Offline AI**: Wake detector (`speechEngine.js` + `wakeWord.mjs`) uses Silero VAD + Whisper Small/Base int8 (`en`) regex phrase matching; command STT (`stt.mjs`) uses Whisper Small/Base int8. Raw audio stays strictly in memory (`Float32Array`, IPC chunks capped `<= 32768`) and clears on stop/quit. For general Q&A, `src/main/localLlm.js` runs **Qwen 2.5 1.5B Instruct (`Q4_K_M`, Apache-2.0, ~1.04 GiB)** offline via `node-llama-cpp` (`^3.22.4` Metal/CPU), downloaded through DeskMate's Setup UI (progress, cancel, retry) or `npm run setup:models -- llm` outside the packaged installer. Optional Ollama / user-entered HTTPS LLM endpoints (`llm.mjs`) stay opt-in with session-only keys and strict `validateIntent` gating. Short-term conversation history stays in memory only.
- **Reminders & OS Controls**: Local store (`store.js`) persists tasks, `dismissTaskReminder`, and `snoozeTask` atomically (`0600`). Overdue reminders alert once cleanly across restarts and offer Complete, Snooze 10m, and Dismiss. Unavailable OS app buttons in Setup are disabled cleanly.
- **IPC & Cloud Hardening**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `webviewTag: false`, popup denial, strict CSP, main-frame exact-URL `isTrustedSender`, `shell: false` allowlisted adapters. Cloud API (`cloud/server.js`) enforces multi-tenant `owner_id`, `DESKMATE_USER_TOKENS`, separate `DESKMATE_SWEEP_SECRET`, strict JSON allowlists, bounded socket-IP rate limiting, DNS-pinned `postJsonPinned` SSRF checks with `redirect: 'manual'`, and `120s` stale claim-lease non-overlap recovery.
- **Documentation & License**: Root `LICENSE` is MIT (`Copyright (c) 2026 Shaurya Tiwari`). `README.md` uses local SVG assets (`assets/logos/` Simple Icons CC0 1.0, `assets/icons/`, `assets/deskmate-logo.svg`) and valid Mermaid flowcharts.

## Run Commands
- Download models (~1.7 GB extracted in `models/`): `npm run setup:models`
- Start desktop app: `npm start`
- Run unit + security tests: `npm test`
- Run cloud scheduler: `npm run cloud`
- Build unpacked OS bundles: `npm run package:mac`, `npm run package:win`, `npm run package:linux`

## Verified & Open Items
- Verified: `npm test` (`tests/deskmate.test.mjs` + `tests/security.test.mjs`), headless Electron launch & IPC isolation checks on macOS, synthetic Indian/US speech benchmarks, and closed-app SQLite reminder sweep against local HTTP test sink.
- Unverified / Needs Confirmation: Physical macOS microphone wake/STT capture (TCC returned `NotAllowedError` in headless sessions); live Windows x64 and Linux x64 runtime execution; external hosted email/WhatsApp delivery to real user inboxes; rebuilding Windows/Linux unpacked bundles after latest edits (`package:mac` verified locally if rebuilt).
