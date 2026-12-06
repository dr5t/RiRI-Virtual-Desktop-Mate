import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
const { createCloudDb, runDueReminderSweep } = require('../cloud/server.js');
const {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl,
  buildSearchUrl
} = require('../src/main/adapters');

test('wake phrase detector matches Hey RiRI and STT falls back when unavailable', () => {
  assert.equal(matchesWakePhrase('Hey RiRI'), true);
  assert.equal(matchesWakePhrase('hey, riri pause music'), true);
  assert.equal(matchesWakePhrase('Hey Siri'), false);
  assert.equal(extractPostWakeCommand('Hey RiRI, open Calculator'), 'open Calculator');

  let errCode = null;
  const session = startListening({ onError: (e) => { errCode = e.code; } });
  assert.equal(session.started, false);
  assert.equal(errCode, 'UNSUPPORTED');
});

test('parseCommand handles Hindi, Hinglish, and English commands accurately', () => {
  const now = new Date('2026-12-06T09:00:00.000Z');

  const tasksQuery = parseCommand('Aaj mere kya tasks hain?', { now });
  assert.equal(tasksQuery.type, 'list_tasks');
  assert.equal(tasksQuery.replyLang, 'hi');

  const pendingQuery = parseCommand('Mera pending kaam bata.', { now });
  assert.equal(pendingQuery.type, 'list_tasks');
  assert.equal(pendingQuery.pendingOnly, true);
  assert.equal(pendingQuery.replyLang, 'hi');

  const hiReminder = parseCommand('RiRI, DBMS revision shaam 6 baje yaad dila dena.', { now });
  assert.equal(hiReminder.type, 'create_reminder');
  assert.equal(hiReminder.title, 'DBMS revision');
  assert.equal(hiReminder.replyLang, 'hi');
  assert.equal(hiReminder.dueAt, '2026-12-06T12:30:00.000Z');
  assert.match(formatTimeIST(hiReminder.dueAt), /6:00\s*pm/i);

  const braveYtHi = parseCommand('Brave kholo aur YouTube par lo-fi music search karo.', { now });
  assert.equal(braveYtHi.type, 'open_browser_search');
  assert.equal(braveYtHi.browser, 'brave');
  assert.equal(braveYtHi.site, 'youtube');
  assert.equal(braveYtHi.query, 'lo-fi music');

  const chromeWebHi = parseCommand('Chrome mein HTML form tutorials search karo.', { now });
  assert.equal(chromeWebHi.type, 'open_browser_search');
  assert.equal(chromeWebHi.browser, 'chrome');
  assert.equal(chromeWebHi.site, 'web');
  assert.equal(chromeWebHi.query, 'HTML form tutorials');

  const noteHi = parseCommand('Normalization par note save karo.', { now });
  assert.equal(noteHi.type, 'save_note');
  assert.equal(noteHi.text, 'Normalization');

  const devNote = parseCommand('नॉर्मलाइजेशन पर नोट सेव करो', { now });
  assert.equal(devNote.type, 'save_note');
  assert.equal(devNote.replyLang, 'hi');

  const completeCmd = parseCommand('Complete DBMS revision', { now });
  assert.equal(completeCmd.type, 'complete_task');
  assert.equal(completeCmd.query, 'DBMS revision');

  const timeParsed = parseDueTimeIST('shaam 6 baje', now);
  assert.equal(timeParsed, '2026-12-06T12:30:00.000Z');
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
  const calc = await launchAllowedApp('Calculator', { adapter: darwin });
  assert.equal(calc.ok, true);
  assert.equal((await launchAllowedApp('sh -c ls', { adapter: darwin })).code, 'UNSUPPORTED_APP');
  assert.equal((await runMediaControl('pause', { adapter: darwin })).code, 'NO_ACTIVE_PLAYER');

  const ytUrl = buildSearchUrl({ site: 'youtube', query: 'lo-fi music' });
  assert.equal(ytUrl, 'https://www.youtube.com/results?search_query=lo-fi%20music');
  assert.equal((await openBrowserSearch({ browser: 'curl', site: 'web', query: 'x' }, { adapter: darwin })).code, 'INVALID_BROWSER');

  const rejected = validateIntent({ type: 'exec', cmd: 'rm -rf /' });
  assert.equal(rejected.type, 'unsupported');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('cloud reminders sync only opted-in tasks, prevent duplicate sends, and sync completions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-cloud-'));
  const store = createStore(path.join(tmpDir, 'desktop.json'));
  const cloudDb = createCloudDb(path.join(tmpDir, 'cloud-db.json'));

  const unconfigured = getCloudStatus(store.loadState().settings);
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.status, 'unavailable');

  const localOnly = store.createTask({ title: 'Local task', dueAt: '2026-12-06T12:30:00.000Z', cloudSync: false });
  const cloudTask = store.createTask({
    title: 'Cloud DBMS exam',
    dueAt: '2026-12-06T12:30:00.000Z',
    cloudSync: true,
    cloudChannels: { email: true, whatsapp: false }
  });

  store.saveSettings({
    cloudEnabled: true,
    cloudEndpoint: 'http://127.0.0.1:8787',
    cloudEmail: 'student@example.com'
  });

  const syncRes = await syncCloudReminders(store, async (_url, opts) => {
    const payload = JSON.parse(opts.body);
    assert.equal(payload.tasks.length, 1);
    assert.equal(payload.tasks[0].id, cloudTask.task.id);
    assert.equal(payload.tasks.some((t) => t.id === localOnly.task.id), false);
    const merged = cloudDb.upsertSync(payload);
    return { ok: true, json: async () => ({ tasks: merged }) };
  });
  assert.equal(syncRes.ok, true);

  let emailCount = 0;
  const dueMs = new Date('2026-12-06T12:31:00.000Z').getTime();
  const sweep1 = await runDueReminderSweep(cloudDb, {
    nowMs: dueMs,
    sendEmail: async () => {
      emailCount += 1;
      return { ok: true };
    }
  });
  assert.equal(sweep1.length, 1);
  assert.equal(sweep1[0].sent, true);
  assert.equal(emailCount, 1);

  const sweep2 = await runDueReminderSweep(cloudDb, {
    nowMs: dueMs + 60000,
    sendEmail: async () => {
      emailCount += 1;
      return { ok: true };
    }
  });
  assert.equal(sweep2.length, 0);
  assert.equal(emailCount, 1);

  const futureTask = store.createTask({ title: 'Cross-device task', dueAt: '2026-12-06T14:00:00.000Z', cloudSync: true });
  cloudDb.upsertSync({
    tasks: [{ id: futureTask.task.id, title: futureTask.task.title, dueAt: futureTask.task.dueAt, completed: false, updatedAt: futureTask.task.updatedAt }]
  });
  cloudDb.markCompleted(futureTask.task.id);
  const sweepAfterComplete = await runDueReminderSweep(cloudDb, {
    nowMs: new Date('2026-12-06T14:05:00.000Z').getTime(),
    sendEmail: async () => {
      emailCount += 1;
      return { ok: true };
    }
  });
  assert.equal(sweepAfterComplete.length, 0);
  assert.equal(emailCount, 1);

  store.applyCloudTasks(Object.values(cloudDb.read().tasks));
  assert.equal(store.loadState().tasks.find((t) => t.id === futureTask.task.id).completed, true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('styles.css respects prefers-reduced-motion', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/renderer/styles.css'), 'utf8');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
