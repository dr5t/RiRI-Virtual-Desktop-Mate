import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import {
  parseCommand,
  validateIntent,
  executeCommand,
  speakResponse,
  startListening,
  matchesWakePhrase,
  extractPostWakeCommand
} from '../src/renderer/assistant.mjs';
import { parseDueTimeIST, formatTimeIST } from '../src/renderer/services/time.mjs';
import { detectLanguage, pickVoiceForLanguage } from '../src/renderer/services/tts.mjs';

const require = createRequire(import.meta.url);
const { createStore } = require('../src/main/store.js');
const { getCloudStatus, syncCloudReminders } = require('../src/main/cloudSync.js');
const { createCloudDb, createCloudServer, runDueReminderSweep } = require('../cloud/server.js');
const { createSpeechEngine } = require('../src/main/speechEngine.js');
const {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl,
  buildSearchUrl
} = require('../src/main/adapters');

test('offline speechEngine detects Hey RiRI wake phrase and transcribes Hindi/English audio', () => {
  const modelsDir = path.resolve('models');
  const engine = createSpeechEngine({ searchDirs: [modelsDir] });
  const status = engine.getStatus();
  assert.equal(status.ready, true);
  assert.equal(status.wakeReady, true);
  assert.equal(status.sttReady, true);

  if (process.platform === 'darwin') {
    const sherpa = require('sherpa-onnx-node');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-audio-'));
    const synth = (voice, phrase) => {
      const aiff = path.join(tmpDir, 'in.aiff');
      const wav = path.join(tmpDir, 'in.wav');
      execFileSync('say', ['-v', voice, '-o', aiff, phrase]);
      execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);
      const w = sherpa.readWave(wav);
      const padded = new Float32Array(w.samples.length + 20000);
      padded.set(w.samples, 3200);
      return padded;
    };

    engine.startWake();
    const wakePcm = synth('Rishi', 'Hey RiRI');
    let wakeHit = null;
    for (let i = 0; i < wakePcm.length; i += 2048) {
      const r = engine.pushWakeAudio(wakePcm.subarray(i, i + 2048));
      if (r.detected) {
        wakeHit = r;
        break;
      }
    }
    assert.ok(wakeHit && wakeHit.detected);
    assert.equal(wakeHit.trailingCommand, '');

    engine.startWake();
    const negPcm = synth('Rishi', 'Hey Siri');
    let negHit = false;
    for (let i = 0; i < negPcm.length; i += 2048) {
      if (engine.pushWakeAudio(negPcm.subarray(i, i + 2048)).detected) negHit = true;
    }
    assert.equal(negHit, false);
    engine.stopWake();

    engine.startCommand({ lang: 'hi-IN' });
    const hiPcm = synth('Lekha', 'आज मेरे क्या काम हैं');
    let hiOut = null;
    for (let i = 0; i < hiPcm.length; i += 2048) {
      const r = engine.pushCommandAudio(hiPcm.subarray(i, i + 2048));
      if (r.done) {
        hiOut = r;
        break;
      }
    }
    if (!hiOut) hiOut = engine.finishCommand();
    assert.ok(hiOut.text.length > 0);
    assert.equal(parseCommand(hiOut.text).type, 'list_tasks');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('wake phrase text matcher and STT Electron-bridge fallback', () => {
  assert.equal(matchesWakePhrase('Hey, Riri.'), true);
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

  const withHindi = pickVoiceForLanguage([{ name: 'Lekha', lang: 'hi-IN' }, { name: 'Samantha', lang: 'en-US' }], 'hi');
  assert.equal(withHindi.hindiVoiceAvailable, true);
  assert.equal(withHindi.voice.name, 'Lekha');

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

test('SQLite cloud reminders sync opted-in tasks, deliver while app closed, prevent duplicates, and sync completions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-cloud-'));
  const store = createStore(path.join(tmpDir, 'desktop.json'));
  const sqlitePath = path.join(tmpDir, 'cloud-db.sqlite');

  assert.equal(getCloudStatus(store.loadState().settings).status, 'unavailable');

  const receivedEmails = [];
  const emailSink = (await import('node:http')).default.createServer((req, res) => {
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
    env: {
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'DeskMate <noreply@deskmate.local>',
      EMAIL_API_URL: `http://127.0.0.1:${emailPort}/emails`
    }
  });
  await new Promise((r) => cloudServer.listen(0, '127.0.0.1', r));
  const cloudPort = cloudServer.address().port;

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

  const sweep1 = await runDueReminderSweep(db, {
    nowMs: Date.now(),
    env: {
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'DeskMate <noreply@deskmate.local>',
      EMAIL_API_URL: `http://127.0.0.1:${emailPort}/emails`
    }
  });
  assert.equal(sweep1.length, 1);
  assert.equal(sweep1[0].sent, true);
  assert.equal(receivedEmails.length, 1);
  assert.equal(receivedEmails[0].payload.to[0], 'student@example.com');
  assert.match(receivedEmails[0].payload.text, /IST/);

  const sweep2 = await runDueReminderSweep(db, {
    nowMs: Date.now() + 60000,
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
