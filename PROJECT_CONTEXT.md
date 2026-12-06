# DeskMate — Project Context

## Overview
DeskMate is a local-first cross-platform Electron desktop virtual assistant with an off-white/charcoal/tomato-red/acid-green radio-desk UI, in-memory offline `"Hey RiRI"` wake matching and Hindi/Hinglish/English Whisper STT (`sherpa-onnx-node`), `Asia/Kolkata` timezone handling, `Start with computer` tray mode, allowlisted OS adapters (`darwin`, `win32`, `linux`), and an optional multi-tenant SQLite cloud reminder scheduler.

## Stable Decisions & Security Model
- **UI & Scope**: Keep main `Desk` focused on wake/listening status, one command bar with language selector, quick chips, and pending tasks; `Notes`, `Log`, and `Setup` stay in separate tabs with `prefers-reduced-motion` honored. Do not expand UI or add unrequested panels.
- **Speech Pipeline**: Wake detector (`speechEngine.js` + `wakeWord.mjs`) uses Silero VAD + Whisper Small/Base int8 (`en`) regex phrase matching; multilingual STT (`stt.mjs`) uses Whisper Small/Base int8. Raw audio stays strictly in-memory (`Float32Array`, IPC chunks capped `<= 32768`) and is cleared on stop/finish without disk writes or external uploads.
- **IPC & OS Isolation**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `webviewTag: false`, popup denial, strict CSP (`object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'`), main-frame exact-URL sender check (`isTrustedSender`), redacted IPC error messages, strict allowlists (`shared.js` `validateSafeSearchUrl`, `normalizeAppId`), and `execFile(..., { shell: false })`.
- **Cloud API (`cloud/server.js`)**: Multi-tenant `owner_id` task/recipient scoping, `DESKMATE_USER_TOKENS` / `DESKMATE_CLOUD_SECRET` client tokens (`timingSafeEqual`), dedicated `DESKMATE_SWEEP_SECRET` for `POST /api/sweep` (`403` for client tokens), atomic delivery claim with 120s stale-lease recovery (`pending:<epochMs>` + `sent_at` + `delivery_key`), strict schema/prototype-key/CRLF/size (`65536` bytes) validation, bounded socket-IP rate limiting (`429`, ignores forwarded headers), and SSRF validation (`validateProviderUrl`, DNS `resolveAndCheckProviderUrl`, and `redirect: 'manual'`) on Resend/WhatsApp endpoints.
- **Documentation & License**: Root `LICENSE` is MIT (`Copyright (c) 2026 Shaurya Tiwari`, matching `package.json` `author` and `license`), clarifying third-party packages/models keep their upstream licenses. README uses `assets/deskmate-logo.svg`, local SVGs in `assets/icons/`, authentic Simple Icons SVGs in `assets/logos/` (CC0 1.0), zero emojis, no fabricated screenshots, and valid Mermaid flowcharts.

## Run Commands
- Download models (~1.7 GB extracted in `models/`): `npm run setup:models`
- Start desktop app: `npm start`
- Run unit + security tests: `npm test`
- Run cloud scheduler: `npm run cloud`
- Build unpacked OS bundles: `npm run package:mac`, `npm run package:win`, `npm run package:linux`

## Verified & Open Items
- Verified: Unit + synthetic speech tests (`tests/deskmate.test.mjs`) and adversarial security tests (`tests/security.test.mjs`) — confirming clean exit after edits is the final check.
- Unverified / Needs Confirmation: Physical macOS microphone wake/STT capture (TCC returned `NotAllowedError` in headless sessions); live Windows x64 and Linux x64 execution (only unpacked builds verified); hosted external inbox email/WhatsApp delivery (requires external deployment and real `RESEND_API_KEY` / Meta WhatsApp credentials). Placeholder external domain `your-domain.example` used in README env example until deployed.
