import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import {
  parseCommand,
  validateIntent,
  executeCommand,
  speakResponse,
  startListening,
  matchesWakePhrase,
  extractPostWakeCommand,
  isStopConversationPhrase,
  detectLocalOllama,
  proposeIntentWithLLM,
  validateLlmEndpoint
} from '../src/renderer/assistant.mjs';
import { parseDueTimeIST, formatTimeIST } from '../src/renderer/services/time.mjs';
import {
  detectLanguage,
  pickVoiceForLanguage,
  listSelectableVoices,
  getSpeechVoiceCapabilities
} from '../src/renderer/services/tts.mjs';

const require = createRequire(import.meta.url);
const { createStore } = require('../src/main/store.js');
const { getCloudStatus, syncCloudReminders } = require('../src/main/cloudSync.js');
const { createCloudServer, runDueReminderSweep } = require('../cloud/server.js');
const { createSpeechEngine } = require('../src/main/speechEngine.js');
const { createLocalLlmManager } = require('../src/main/localLlm.js');
const {
  createPackDownloadManager,
  resolveSpeechPackReady,
  checkFreeDiskSpace
} = require('../src/main/speechModels.js');
const {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl,
  buildSearchUrl
} = require('../src/main/adapters');

test('offline speechEngine wake detection across Indian voices, zero false activations, and Hinglish/Hindi STT -> parseCommand', () => {
  const engine = createSpeechEngine({ searchDirs: [path.resolve('models')] });
  const status = engine.getStatus();
  assert.equal(status.ready, true);

  if (process.platform === 'darwin') {
    const sherpa = require('sherpa-onnx-node');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-audio-'));
    const synth = (voice, phrase) => {
      const aiff = path.join(tmpDir, 'in.aiff');
      const wav = path.join(tmpDir, 'in.wav');
      execFileSync('say', ['-v', voice, '-o', aiff, phrase]);
      execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);
      const w = sherpa.readWave(wav, false);
      const padded = new Float32Array(w.samples.length + 40000);
      padded.set(w.samples, 3200);
      return padded;
    };

    for (const [voice, phrase] of [['Daniel', 'Hey Ri Ri'], ['Rishi', 'Hey Ree-Ree'], ['Samantha', 'Hey Ri Ri']]) {
      engine.startWake();
      const pcm = synth(voice, phrase);
      let hit = null;
      for (let i = 0; i < pcm.length; i += 2048) {
        const r = engine.pushWakeAudio(pcm.subarray(i, i + 2048));
        if (r.detected) {
          hit = r;
          break;
        }
      }
      assert.ok(hit && hit.detected, `Expected wake hit for ${voice} saying ${phrase}`);
    }

    for (const [voice, neg] of [['Rishi', 'Hey Siri'], ['Aman', 'Hey Siri'], ['Tara', 'Hey Riya'], ['Rishi', 'Hey really']]) {
      engine.startWake();
      const pcm = synth(voice, neg);
      let hit = false;
      for (let i = 0; i < pcm.length; i += 2048) {
        if (engine.pushWakeAudio(pcm.subarray(i, i + 2048)).detected) hit = true;
      }
      assert.equal(hit, false, `Unexpected false activation for ${voice} saying ${neg}`);
    }
    engine.stopWake();

    const runStt = (voice, lang, phrase) => {
      engine.startCommand({ lang });
      const pcm = synth(voice, phrase);
      let out = null;
      for (let i = 0; i < pcm.length; i += 2048) {
        const r = engine.pushCommandAudio(pcm.subarray(i, i + 2048));
        if (r.done) {
          out = r;
          break;
        }
      }
      return out || engine.finishCommand();
    };

    const dbmsSpoken = runStt('Rishi', 'auto', 'DBMS revision shaam 6 baje yaad dila dena');
    const dbmsIntent = parseCommand(dbmsSpoken.text, { now: new Date('2026-12-06T09:00:00.000Z') });
    assert.equal(dbmsIntent.type, 'create_reminder');
    assert.equal(dbmsIntent.dueAt, '2026-12-06T12:30:00.000Z');

    const ytSpoken = runStt('Rishi', 'auto', 'Brave kholo aur YouTube par lo-fi music search karo');
    const ytIntent = parseCommand(ytSpoken.text);
    assert.equal(ytIntent.type, 'open_browser_search');
    assert.equal(ytIntent.browser, 'brave');
    assert.equal(ytIntent.site, 'youtube');

    const hiSpoken = runStt('Lekha', 'hi-IN', 'आज मेरे क्या काम हैं');
    assert.equal(parseCommand(hiSpoken.text).type, 'list_tasks');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('wake phrase text matcher and STT Electron-bridge fallback', () => {
  assert.equal(matchesWakePhrase('Hey, Riri.'), true);
  assert.equal(matchesWakePhrase('Hairiri'), true);
  assert.equal(matchesWakePhrase('Hey Siri'), false);
  assert.equal(extractPostWakeCommand('Hey, Riri. open Calculator'), 'open Calculator');

  let errCode = null;
  const session = startListening({ onError: (e) => { errCode = e.code; } });
  assert.equal(session.started, false);
  assert.equal(errCode, 'UNSUPPORTED');
});

test('parseCommand handles Hindi, Hinglish, and English commands accurately', () => {
  const now = new Date('2026-12-06T09:00:00.000Z');

  assert.equal(parseCommand('Aaj mere kya tasks hain?', { now }).type, 'list_tasks');
  assert.equal(parseCommand('आज मेरे क्या काम है', { now }).type, 'list_tasks');
  assert.equal(parseCommand('Mera pending kaam bata.', { now }).pendingOnly, true);

  const hiReminder = parseCommand('RiRI, DBMS revision shaam 6 baje yaad dila dena.', { now });
  assert.equal(hiReminder.type, 'create_reminder');
  assert.equal(hiReminder.title, 'DBMS revision');
  assert.equal(hiReminder.dueAt, '2026-12-06T12:30:00.000Z');
  assert.match(formatTimeIST(hiReminder.dueAt), /6:00\s*pm/i);

  const braveYtHi = parseCommand('Brave kholo aur YouTube par lo-fi music search karo.', { now });
  assert.equal(braveYtHi.browser, 'brave');
  assert.equal(braveYtHi.site, 'youtube');
  assert.equal(braveYtHi.query, 'lo-fi music');

  const chromeWebHi = parseCommand('Chrome mein HTML form tutorials search karo.', { now });
  assert.equal(chromeWebHi.browser, 'chrome');
  assert.equal(chromeWebHi.site, 'web');
  assert.equal(chromeWebHi.query, 'HTML form tutorials');

  const noteHi = parseCommand('Normalization par note save karo.', { now });
  assert.equal(noteHi.type, 'save_note');
  assert.equal(noteHi.text, 'Normalization');

  assert.equal(parseCommand('Complete DBMS revision', { now }).type, 'complete_task');
  assert.equal(parseDueTimeIST('shaam 6 baje', now), '2026-12-06T12:30:00.000Z');
});

test('TTS language detection and Hindi system voice selection with fallback', () => {
  assert.equal(detectLanguage('Aaj mere kya tasks hain?'), 'hi');
  assert.equal(detectLanguage('Show my tasks'), 'en');

  const withHindi = pickVoiceForLanguage([
    { name: 'Albert', lang: 'en-US' },
    { name: 'Aman', lang: 'en-IN' },
    { name: 'Lekha', lang: 'hi-IN' },
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Tara', lang: 'en-IN' }
  ], 'hi');
  assert.equal(withHindi.hindiVoiceAvailable, true);
  assert.equal(withHindi.voice.name, 'Lekha');

  const pickedEn = pickVoiceForLanguage([
    { name: 'Albert', lang: 'en-US' },
    { name: 'Aman', lang: 'en-IN' },
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Tara', lang: 'en-IN' }
  ], 'en');
  assert.equal(pickedEn.voice.name, 'Tara');

  const selectable = listSelectableVoices({
    synth: {
      getVoices: () => [
        { name: 'Albert', lang: 'en-US' },
        { name: 'Aman', lang: 'en-IN' },
        { name: 'Tara', lang: 'en-IN' },
        { name: 'Lekha', lang: 'hi-IN' }
      ]
    },
    offlinePiperReady: true
  });
  assert.equal(selectable.some((v) => v.value === 'Albert'), false);
  assert.equal(selectable.some((v) => v.value === 'Tara'), true);
  assert.equal(selectable.some((v) => v.value === 'piper-female'), true);

  const withoutHindi = pickVoiceForLanguage([{ name: 'Samantha', lang: 'en-US' }], 'hi');
  assert.equal(withoutHindi.hindiVoiceAvailable, false);
  assert.ok(withoutHindi.fallbackReason);

  assert.equal(speakResponse('Namaste', { enabled: false }).spoken, false);
});

test('task completion, OS adapters, and browser search safety checks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-cmd-'));
  const store = createStore(path.join(tmpDir, 'data.json'));
  const created = store.createTask({ title: 'DBMS revision', dueAt: '2026-12-06T12:30:00.000Z' });

  const doneRes = await executeCommand(
    parseCommand('Complete DBMS revision'),
    {
      listTasks: async () => store.loadState().tasks,
      completeTask: async (id) => store.toggleTask(id)
    }
  );
  assert.equal(doneRes.ok, true);
  assert.equal(store.loadState().tasks.find((t) => t.id === created.task.id).completed, true);

  const darwin = getPlatformAdapter('darwin', {
    existsSync: (p) => p === '/Applications/Brave Browser.app' || p === '/System/Applications/Calculator.app',
    execFile: async () => ({ stdout: 'NONE', stderr: '' })
  });
  assert.equal((await launchAllowedApp('Calculator', { adapter: darwin })).ok, true);
  assert.equal((await launchAllowedApp('sh -c ls', { adapter: darwin })).code, 'UNSUPPORTED_APP');
  assert.equal((await runMediaControl('pause', { adapter: darwin })).code, 'NO_ACTIVE_PLAYER');

  assert.equal(buildSearchUrl({ site: 'youtube', query: 'lo-fi music' }), 'https://www.youtube.com/results?search_query=lo-fi%20music');
  assert.equal((await openBrowserSearch({ browser: 'curl', site: 'web', query: 'x' }, { adapter: darwin })).code, 'INVALID_BROWSER');
  assert.equal(validateIntent({ type: 'exec', cmd: 'rm -rf /' }).type, 'unsupported');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('cloud server requires secret auth, secures /api/sweep, prevents duplicate sends, and syncs completions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-cloud-'));
  const store = createStore(path.join(tmpDir, 'desktop.json'));
  const sqlitePath = path.join(tmpDir, 'cloud-db.sqlite');

  assert.equal(getCloudStatus(store.loadState().settings).status, 'unavailable');

  const unconfiguredServer = createCloudServer({ dbPath: path.join(tmpDir, 'no-secret.sqlite'), secret: '' });
  await new Promise((r) => unconfiguredServer.server.listen(0, '127.0.0.1', r));
  const noSecPort = unconfiguredServer.server.address().port;
  const secRes = await fetch(`http://127.0.0.1:${noSecPort}/api/sweep`, { method: 'POST' });
  assert.equal(secRes.status, 503);
  unconfiguredServer.db.close();
  await new Promise((r) => unconfiguredServer.server.close(r));

  const receivedEmails = [];
  const emailSink = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      receivedEmails.push({ auth: req.headers.authorization, payload: JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":"email_1"}');
    });
  });
  await new Promise((r) => emailSink.listen(0, '127.0.0.1', r));
  const emailPort = emailSink.address().port;

  const { server: cloudServer, db } = createCloudServer({
    dbPath: sqlitePath,
    secret: 'test-secret',
    sweepSecret: 'test-sweep-secret',
    allowLocalTestProvider: true,
    env: {
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'DeskMate <noreply@deskmate.local>',
      EMAIL_API_URL: `http://127.0.0.1:${emailPort}/emails`
    }
  });
  await new Promise((r) => cloudServer.listen(0, '127.0.0.1', r));
  const cloudPort = cloudServer.address().port;

  const unauthSweep = await fetch(`http://127.0.0.1:${cloudPort}/api/sweep`, { method: 'POST' });
  assert.equal(unauthSweep.status, 401);
  const clientSweep = await fetch(`http://127.0.0.1:${cloudPort}/api/sweep`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-secret' }
  });
  assert.equal(clientSweep.status, 403);
  const unauthSync = await fetch(`http://127.0.0.1:${cloudPort}/api/tasks/sync`, { method: 'POST', body: '{}' });
  assert.equal(unauthSync.status, 401);

  const dueSoon = new Date(Date.now() - 1000).toISOString();
  store.createTask({ title: 'Local-only task', dueAt: dueSoon, cloudSync: false });
  const optedIn = store.createTask({
    title: 'Cloud DBMS reminder',
    dueAt: dueSoon,
    cloudSync: true,
    cloudChannels: { email: true, whatsapp: false }
  });

  store.saveSettings({
    cloudEnabled: true,
    cloudEndpoint: `http://127.0.0.1:${cloudPort}`,
    cloudToken: 'test-secret',
    cloudEmail: 'student@example.com'
  });

  const syncRes = await syncCloudReminders(store);
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.syncedCount, 1);

  const authSweep1 = await fetch(`http://127.0.0.1:${cloudPort}/api/sweep`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-sweep-secret' }
  });
  assert.equal(authSweep1.status, 200);
  const body1 = await authSweep1.json();
  assert.equal(body1.results.length, 1);
  assert.equal(body1.results[0].sent, true);
  assert.equal(receivedEmails.length, 1);

  const sweep2 = await runDueReminderSweep(db, {
    nowMs: Date.now() + 60000,
    allowLocalTestProvider: true,
    env: {
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'DeskMate <noreply@deskmate.local>',
      EMAIL_API_URL: `http://127.0.0.1:${emailPort}/emails`
    }
  });
  assert.equal(sweep2.length, 0);
  assert.equal(receivedEmails.length, 1);

  const syncAfterSend = await syncCloudReminders(store);
  assert.ok(syncAfterSend.tasks.find((t) => t.id === optedIn.task.id).cloudSentAt);

  db.close();
  await new Promise((r) => cloudServer.close(r));
  await new Promise((r) => emailSink.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('styles.css respects prefers-reduced-motion', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/renderer/styles.css'), 'utf8');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('reminder snooze, dismissal, follow-up stop phrases, and LLM chat fallback behave reliably', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-remind-'));
  const storePath = path.join(tmpDir, 'desktop.json');
  const store = createStore(storePath);

  const overdueIso = new Date(Date.now() - 120_000).toISOString();
  const created = store.createTask({ title: 'Submit OS lab', dueAt: overdueIso });
  store.markTaskReminded(created.task.id);

  const dismissed = store.dismissTaskReminder(created.task.id);
  assert.equal(dismissed.task.dismissed, true);
  assert.equal(dismissed.task.reminded, true);

  const snoozed = store.snoozeTask(created.task.id, 10);
  assert.equal(snoozed.task.dismissed, false);
  assert.equal(snoozed.task.reminded, false);
  assert.ok(Date.parse(snoozed.task.dueAt) > Date.now() + 8 * 60_000);
  assert.throws(() => store.snoozeTask(created.task.id, 0), /Snooze minutes/);

  const reloaded = createStore(storePath).loadState();
  assert.equal(reloaded.tasks.length, 1);
  assert.equal(reloaded.tasks[0].dueAt, snoozed.task.dueAt);

  assert.equal(isStopConversationPhrase("That's all."), true);
  assert.equal(isStopConversationPhrase('Hey RiRI, stop'), true);
  assert.equal(isStopConversationPhrase('Bas ho gaya'), true);
  assert.equal(isStopConversationPhrase('Open Calculator'), false);

  const chatRes = await executeCommand(validateIntent({ type: 'chat_reply', reply: 'Here is a short answer.' }));
  assert.equal(chatRes.ok, true);
  assert.equal(chatRes.intent, 'chat_reply');
  assert.equal(chatRes.speakText, 'Here is a short answer.');

  assert.equal(validateLlmEndpoint('http://127.0.0.1:11434/api/generate').isLocal, true);
  assert.equal(validateLlmEndpoint('http://example.com/api/generate'), null);
  const ollamaInfo = await detectLocalOllama({
    endpoint: 'http://127.0.0.1:11434/api/generate',
    fetchFn: async () => ({ ok: true, json: async () => ({ models: [{ name: 'llama3.2:3b' }] }) })
  });
  assert.equal(ollamaInfo.detected, true);
  assert.deepEqual(ollamaInfo.models, ['llama3.2:3b']);

  const llmChat = await proposeIntentWithLLM(
    'What is normalization?',
    { llmEnabled: true, llmEndpoint: 'http://127.0.0.1:11434/api/generate', llmModel: 'llama3.2:3b' },
    { fetchFn: async () => ({ ok: true, json: async () => ({ response: '{"type":"chat_reply","reply":"Normalization reduces redundancy."}' }) }) }
  );
  assert.equal(llmChat.type, 'chat_reply');
  assert.equal(llmChat.reply, 'Normalization reduces redundancy.');

  const html = fs.readFileSync(path.join(process.cwd(), 'src/renderer/index.html'), 'utf8');
  assert.equal(/lucide/i.test(html), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('built-in localLlm manager reports missing state, streams download with cancel/retry, and saves cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-localllm-'));
  const events = [];
  const fakePayload = Buffer.alloc(1024 * 1024, 65);
  let failOnce = true;

  const modelServer = http.createServer((req, res) => {
    if (failOnce) {
      failOnce = false;
      res.writeHead(503);
      res.end('unavailable');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(fakePayload.length) });
    res.end(fakePayload);
  });
  await new Promise((r) => modelServer.listen(0, '127.0.0.1', r));
  const port = modelServer.address().port;

  const mgr = createLocalLlmManager({
    searchDirs: [tmpDir],
    minValidBytes: 512 * 1024,
    modelSpec: {
      id: 'test-model',
      name: 'Test Qwen GGUF',
      filename: 'test-qwen.gguf',
      url: `http://127.0.0.1:${port}/model.gguf`,
      sizeBytes: fakePayload.length,
      license: 'Apache-2.0'
    },
    onProgress: (st) => events.push(st.state)
  });

  assert.equal(mgr.getStatus().state, 'missing');
  const missingReply = await mgr.answerQuestion({ prompt: 'Hello?' });
  assert.equal(missingReply.ok, false);
  assert.equal(missingReply.code, 'MODEL_MISSING');

  const firstAttempt = await mgr.startDownload();
  assert.equal(firstAttempt.state, 'error');

  const retryAttempt = await mgr.startDownload();
  assert.equal(retryAttempt.state, 'ready');
  assert.equal(fs.existsSync(path.join(tmpDir, 'llm', 'test-qwen.gguf')), true);
  assert.ok(events.includes('downloading'));

  modelServer.closeAllConnections?.();
  await new Promise((r) => modelServer.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('speechModels verifies real non-empty files, handles cancel/retry, and checks disk space', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-packs-'));
  fs.writeFileSync(path.join(tmpDir, 'silero_vad.onnx'), 'too-small');
  assert.equal(resolveSpeechPackReady([tmpDir]).ready, false);

  const mgr = createPackDownloadManager({ searchDirs: [tmpDir] });
  assert.equal(mgr.getStatus('speech').state, 'missing');
  assert.equal(mgr.getStatus('tts').state, 'missing');

  const diskFail = checkFreeDiskSpace(tmpDir, 1024 ** 5);
  assert.equal(diskFail.ok, false);
  assert.match(diskFail.error, /Insufficient disk space/);

  const bigChunk = Buffer.alloc(120 * 1024, 1);
  let failOnce = true;
  const packServer = http.createServer((req, res) => {
    if (failOnce) {
      failOnce = false;
      res.writeHead(500);
      res.end('err');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(bigChunk);
  });
  await new Promise((r) => packServer.listen(0, '127.0.0.1', r));
  const port = packServer.address().port;

  const customMgr = createPackDownloadManager({
    searchDirs: [tmpDir],
    extractTarFn: async (_archive, destDir) => {
      const whisperDir = path.join(destDir, 'sherpa-onnx-whisper-base');
      fs.mkdirSync(whisperDir, { recursive: true });
      fs.writeFileSync(path.join(whisperDir, 'base-encoder.int8.onnx'), Buffer.alloc(1100 * 1024, 2));
      fs.writeFileSync(path.join(whisperDir, 'base-decoder.int8.onnx'), Buffer.alloc(1100 * 1024, 3));
      fs.writeFileSync(path.join(whisperDir, 'base-tokens.txt'), Buffer.alloc(2048, 65));
    }
  });

  const testFiles = [
    { url: `http://127.0.0.1:${port}/silero_vad.onnx`, dest: path.join(tmpDir, 'silero_vad.onnx'), extractDir: null },
    { url: `http://127.0.0.1:${port}/whisper.tar.bz2`, dest: path.join(tmpDir, 'w.tar.bz2'), extractDir: path.join(tmpDir, 'whisper') }
  ];

  const errRes = await customMgr.startDownload('speech', testFiles);
  assert.equal(errRes.state, 'error');

  const okRes = await customMgr.startDownload('speech', testFiles);
  assert.equal(okRes.state, 'ready');
  assert.equal(customMgr.getStatus('speech').state, 'ready');

  packServer.closeAllConnections?.();
  await new Promise((r) => packServer.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('2s silence capture, Hinglish Whisper normalization, offline Piper TTS, and background wake config', async () => {
  const phonetic = parseCommand('Dbms revision, Shyam 6 Bhaje Yaad Dilla Dena', {
    now: new Date('2026-12-06T09:00:00.000Z')
  });
  assert.equal(phonetic.type, 'create_reminder');
  assert.equal(phonetic.title, 'Dbms revision');
  assert.equal(phonetic.dueAt, '2026-12-06T12:30:00.000Z');

  const caps = getSpeechVoiceCapabilities(
    { getVoices: () => [{ name: 'Rishi', lang: 'en-IN' }] },
    { preferredVoice: 'auto', offlinePiperReady: true }
  );
  assert.equal(caps.englishVoiceName, 'Amy (en-US Piper)');
  assert.equal(caps.hindiVoiceName, 'Priyamvada (hi-IN Piper)');

  const autoVoice = speakResponse('Hello', { enabled: true, preferredVoice: 'auto', offlinePiperReady: true });
  assert.equal(autoVoice.voiceName, 'Amy (en-US Piper)');

  const engine = createSpeechEngine({ searchDirs: [path.resolve('models')] });
  const noSpeechStart = engine.startCommand({ lang: 'en', silenceSec: 2.0, noSpeechSec: 2.0 });
  assert.equal(noSpeechStart.ok, true);
  assert.equal(noSpeechStart.silenceSec, 2.0);
  let timedOut = null;
  const zeroChunk = new Float32Array(2048);
  for (let n = 0; n < 20; n += 1) {
    const res = engine.pushCommandAudio(zeroChunk);
    if (res.done) {
      timedOut = res;
      break;
    }
  }
  assert.equal(timedOut?.done, true);
  assert.equal(timedOut?.timedOut, true);

  const pm = createPackDownloadManager({ searchDirs: [path.resolve('models')] });
  if (pm.getStatus('tts').state === 'ready') {
    const enOut = await pm.synthesizeOfflineTts({ text: "Hmm, what's on today?", lang: 'en', source: 'piper' });
    const hiOut = await pm.synthesizeOfflineTts({ text: 'नमस्ते, शाम 6 बजे याद दिला दूँगी।', lang: 'hi', source: 'piper' });
    assert.equal(enOut.ok, true);
    assert.equal(hiOut.ok, true);
    assert.ok(enOut.samples.length > 8000);
    assert.ok(hiOut.samples.length > 8000);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-silence-'));
  const store = createStore(path.join(tmpDir, 'data.json'));
  const saved = store.saveSettings({ silenceSec: 2.5 });
  assert.equal(saved.silenceSec, 2.5);
  assert.equal(store.saveSettings({ silenceSec: 99 }).silenceSec, 5);
  const mainSrc = fs.readFileSync(path.join(process.cwd(), 'src/main/main.js'), 'utf8');
  assert.match(mainSrc, /backgroundThrottling:\s*false/);
  const speechSrc = fs.readFileSync(path.join(process.cwd(), 'src/main/speechEngine.js'), 'utf8');
  assert.equal(/\.front\(\s*\)/.test(speechSrc), false);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Electron IPC wake-audio and stt-audio transcribe after 2s silence without external buffer errors', () => {
  if (process.platform !== 'darwin') return;
  const electronBin = path.resolve('node_modules/.bin/electron');
  if (!fs.existsSync(electronBin)) return;
  const sherpa = require('sherpa-onnx-node');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-ipc-stt-'));
  const toPcm = (voice, phrase, padTail = 36800) => {
    const aiff = path.join(tmpDir, 'in.aiff');
    const wav = path.join(tmpDir, 'in.wav');
    execFileSync('say', ['-v', voice, '-o', aiff, phrase]);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);
    const w = sherpa.readWave(wav, false);
    const out = new Float32Array(w.samples.length + 3200 + padTail);
    out.set(w.samples, 3200);
    return Array.from(out);
  };
  const wakePcm = toPcm('Samantha', 'Hey Ri Ri', 20000);
  const cmdPcm = toPcm('Samantha', 'What time is it', 36800);
  fs.writeFileSync(path.join(tmpDir, 'pcm.json'), JSON.stringify({ wakePcm, cmdPcm }));
  const entry = path.join(tmpDir, 'ipc_test.js');
  fs.writeFileSync(entry, `
    const { app, BrowserWindow } = require('electron');
    const fs = require('node:fs');
    const path = require('node:path');
    app.setPath('userData', ${JSON.stringify(path.join(tmpDir, 'ud'))});
    process.env.DESKMATE_MODELS_DIR = ${JSON.stringify(path.resolve('models'))};
    require(${JSON.stringify(path.resolve('src/main/main.js'))});
    app.whenReady().then(() => {
      setTimeout(async () => {
        try {
          const win = BrowserWindow.getAllWindows()[0];
          const data = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(tmpDir, 'pcm.json'))}, 'utf8'));
          const res = await win.webContents.executeJavaScript(\`
            (async () => {
              const payload = \${JSON.stringify(data)};
              await window.deskmateAPI.startWakeDetector();
              let wakeHit = null;
              for (let i = 0; i < payload.wakePcm.length; i += 2048) {
                const r = await window.deskmateAPI.pushWakeAudio(payload.wakePcm.slice(i, i + 2048));
                if (r?.detected) { wakeHit = r; break; }
              }
              await window.deskmateAPI.stopWakeDetector();
              await window.deskmateAPI.startCommandCapture({ lang: 'auto', silenceSec: 2 });
              let sttRes = null;
              for (let i = 0; i < payload.cmdPcm.length; i += 2048) {
                const r = await window.deskmateAPI.pushCommandAudio(payload.cmdPcm.slice(i, i + 2048));
                if (r?.done) { sttRes = r; break; }
              }
              return { wakeDetected: Boolean(wakeHit?.detected), sttDone: Boolean(sttRes?.done), sttText: sttRes?.text || '' };
            })()
          \`);
          process.stdout.write(JSON.stringify(res) + '\\n');
        } catch (err) {
          process.stdout.write(JSON.stringify({ err: err.message }) + '\\n');
        }
        setTimeout(() => app.exit(0), 50);
      }, 1500);
    });
  `);
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  try {
    const out = execFileSync(electronBin, [entry], { env: cleanEnv, encoding: 'utf8', timeout: 30000 }).trim();
    const lastLine = out.split(/\r?\n/).pop();
    const parsed = JSON.parse(lastLine);
    assert.equal(parsed.err, undefined);
    assert.equal(parsed.wakeDetected, true);
    assert.equal(parsed.sttDone, true);
    assert.match(parsed.sttText, /time/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('whisper-base Hinglish/Hindi normalization, general Qwen routing, and mixed Hinglish TTS preparation', async () => {
  const now = new Date('2026-12-06T09:00:00.000Z');
  const ytBase = parseCommand('Brave Color or YouTube Palo-Fee Music Search Carro', { now });
  assert.equal(ytBase.type, 'open_browser_search');
  assert.equal(ytBase.browser, 'brave');
  assert.equal(ytBase.site, 'youtube');
  assert.equal(ytBase.query.toLowerCase(), 'lo-fi music');

  const dbmsBase = parseCommand('dbms revision shamsix bhajyeyad diladena', { now });
  assert.equal(dbmsBase.type, 'create_reminder');
  assert.equal(dbmsBase.title, 'dbms revision');
  assert.equal(dbmsBase.dueAt, '2026-12-06T12:30:00.000Z');

  const noteBase = parseCommand('Normalization per node save karo', { now });
  assert.equal(noteBase.type, 'save_note');
  assert.equal(noteBase.text, 'Normalization');

  const noteBaseShort = parseCommand('Normalization Paanote Save', { now });
  assert.equal(noteBaseShort.type, 'save_note');
  assert.equal(noteBaseShort.text, 'Normalization');

  const noteSmallHi = parseCommand('नोमलाईशेशन पानोट सेव करो', { now });
  assert.equal(noteSmallHi.type, 'save_note');
  assert.equal(noteSmallHi.text, 'Normalization');

  const generalQuestion = parseCommand('What is database normalization?', { now });
  assert.equal(generalQuestion.type, 'unsupported');

  const { prepareMixedHinglishForSpeech } = require('../src/main/phonemizer.js');
  const mixed = prepareMixedHinglishForSpeech('Reminder set kar diya, 6:00 pm: DBMS revision with Shaurya.', 'hi');
  assert.match(mixed, /DBMS revision with Shaurya/);
  assert.match(mixed, /6 PM/);
  assert.match(mixed, /सेट कर दिया/);

  const pm = createPackDownloadManager({ searchDirs: [path.resolve('models')] });
  if (process.platform === 'darwin') {
    const sysEn = await pm.synthesizeOfflineTts({
      text: 'What is database normalization? It reduces data redundancy.',
      lang: 'en',
      source: 'auto'
    });
    const sysHi = await pm.synthesizeOfflineTts({
      text: 'Abhi 7:35 pm IST ho rahe hain.',
      lang: 'hi',
      source: 'auto'
    });
    assert.equal(sysEn.ok, true);
    assert.match(sysEn.voiceName, /Tara|Samantha|Karen/);
    assert.equal(sysHi.ok, true);
    assert.match(sysHi.voiceName, /Lekha/);
  }
});
