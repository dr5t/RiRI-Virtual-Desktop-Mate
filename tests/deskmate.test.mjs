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

const require = createRequire(import.meta.url);
const { createStore } = require('../src/main/store.js');
const {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl,
  buildSearchUrl
} = require('../src/main/adapters');

test('wake phrase detector matches Hey RiRI and extracts trailing command', () => {
  assert.equal(matchesWakePhrase('Hey RiRI'), true);
  assert.equal(matchesWakePhrase('hey, riri pause music'), true);
  assert.equal(matchesWakePhrase('Hey Siri what time is it'), false);
  assert.equal(extractPostWakeCommand('Hey RiRI, open Calculator'), 'open Calculator');
  assert.equal(extractPostWakeCommand('Hey RiRI'), '');
});

test('parseCommand handles apps, media, Brave/Chrome search, notes, reminders, and confirmations', () => {
  const now = new Date('2026-12-06T14:00:00');

  assert.deepEqual(parseCommand('Open Calculator', { now }), {
    type: 'open_app',
    appName: 'calculator',
    raw: 'Open Calculator'
  });

  assert.equal(parseCommand('Pause music', { now }).type, 'media_control');
  assert.equal(parseCommand('Pause music', { now }).action, 'pause');
  assert.equal(parseCommand('Next track', { now }).action, 'next');

  const braveYt = parseCommand('Open Brave and search YouTube for lo-fi study music.');
  assert.equal(braveYt.type, 'open_browser_search');
  assert.equal(braveYt.browser, 'brave');
  assert.equal(braveYt.site, 'youtube');
  assert.equal(braveYt.query, 'lo-fi study music');

  const chromeYt = parseCommand('Search YouTube for Arijit Singh in Chrome.');
  assert.equal(chromeYt.browser, 'chrome');
  assert.equal(chromeYt.query, 'Arijit Singh');

  const playMusic = parseCommand('Play music', { preferredBrowser: 'brave' });
  assert.equal(playMusic.type, 'open_browser_search');
  assert.equal(playMusic.isMusicIntent, true);

  const note = parseCommand('Save a note about normalization', { now });
  assert.equal(note.type, 'save_note');
  assert.equal(note.text, 'normalization');

  const reminder = parseCommand('Remind me to finish DBMS at 6:30 PM.', { now });
  assert.equal(reminder.type, 'create_reminder');
  assert.equal(reminder.title, 'finish DBMS');

  const destructive = parseCommand('Delete all notes', { now });
  assert.equal(destructive.type, 'clear_notes');
  assert.equal(destructive.requiresConfirmation, true);

  assert.equal(parseCommand('What time is it?', { now }).type, 'time');
  assert.equal(parseCommand("What's today's date?", { now }).type, 'date');
  assert.equal(parseCommand("Show today's tasks", { now }).type, 'list_tasks');
  assert.equal(parseCommand('help', { now }).type, 'help');
});

test('OS adapters for darwin, win32, and linux enforce allowlists and report missing apps cleanly', async () => {
  const darwinMockCalls = [];
  const darwin = getPlatformAdapter('darwin', {
    existsSync: (p) => p === '/Applications/Brave Browser.app' || p === '/System/Applications/Calculator.app',
    execFile: async (cmd, args) => {
      darwinMockCalls.push({ cmd, args });
      if (cmd === '/usr/bin/osascript') return { stdout: 'NONE', stderr: '' };
      return { stdout: '', stderr: '' };
    }
  });
  assert.equal(darwin.detectBrowsers().find((b) => b.id === 'brave').available, true);
  assert.equal(darwin.detectBrowsers().find((b) => b.id === 'chrome').available, false);

  const calcOk = await launchAllowedApp('Calculator', { adapter: darwin });
  assert.equal(calcOk.ok, true);
  assert.equal(darwinMockCalls[0].cmd, '/usr/bin/open');

  const blockedApp = await launchAllowedApp('bash -c whoami', { adapter: darwin });
  assert.equal(blockedApp.ok, false);
  assert.equal(blockedApp.code, 'UNSUPPORTED_APP');

  const macNoPlayer = await runMediaControl('pause', { adapter: darwin });
  assert.equal(macNoPlayer.ok, false);
  assert.equal(macNoPlayer.code, 'NO_ACTIVE_PLAYER');

  const winCalls = [];
  const win32 = getPlatformAdapter('win32', {
    existsSync: (p) => p.endsWith('chrome.exe') || p.endsWith('calc.exe'),
    execFile: async (cmd, args) => {
      winCalls.push({ cmd, args });
      return { stdout: '', stderr: '' };
    }
  });
  assert.equal(win32.detectBrowsers().find((b) => b.id === 'chrome').available, true);
  const winMedia = await runMediaControl('play_pause', { adapter: win32 });
  assert.equal(winMedia.ok, true);
  assert.equal(winMedia.confirmedPlayback, false);
  assert.equal(winCalls[0].cmd, 'powershell.exe');

  const linux = getPlatformAdapter('linux', {
    existsSync: (p) => p === '/usr/bin/brave-browser' || p === '/usr/bin/playerctl',
    execFile: async (_cmd, args) => ({ stdout: args[0] === 'status' ? 'Playing' : '', stderr: '' })
  });
  assert.equal(linux.detectBrowsers().find((b) => b.id === 'brave').available, true);
  const linuxMedia = await runMediaControl('play', { adapter: linux });
  assert.equal(linuxMedia.ok, true);
  assert.equal(linuxMedia.confirmedPlayback, true);

  const ytUrl = buildSearchUrl({ site: 'youtube', query: 'lo-fi study music' });
  assert.equal(ytUrl, 'https://www.youtube.com/results?search_query=lo-fi%20study%20music');

  const blockedBrowser = await openBrowserSearch({ browser: 'rm -rf', site: 'web', query: 'test' }, { adapter: darwin });
  assert.equal(blockedBrowser.ok, false);
  assert.equal(blockedBrowser.code, 'INVALID_BROWSER');
});

test('validateIntent blocks unsafe proposals and executeCommand asks confirmation for destructive actions', async () => {
  const rejected = validateIntent({ type: 'shell_exec', command: 'rm -rf ~' });
  assert.equal(rejected.type, 'unsupported');

  const pending = await executeCommand(
    { type: 'clear_notes', requiresConfirmation: true, confirmationPrompt: 'Delete all saved local notes?' },
    { clearNotes: async () => [] }
  );
  assert.equal(pending.pendingConfirmation, true);
  assert.equal(pending.speakText, null);

  const confirmed = await executeCommand(
    { type: 'clear_notes', requiresConfirmation: true },
    { clearNotes: async () => [], confirmed: true }
  );
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.pendingConfirmation, undefined);
});

test('local store persists notes, tasks, history, and hands-free settings', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-test-'));
  const storePath = path.join(tmpDir, 'deskmate-data.json');

  const storeA = createStore(storePath);
  const initial = storeA.loadState();
  assert.equal(initial.settings.handsFreeWake, false);
  assert.equal(initial.settings.micMuted, false);
  assert.equal(initial.settings.startOnLogin, false);

  storeA.saveNote({ text: 'normalization' });
  storeA.createTask({ title: 'finish DBMS', dueAt: '2026-12-06T18:30:00.000Z' });
  storeA.saveSettings({ handsFreeWake: true, micMuted: true, startOnLogin: true, spokenReplies: false });

  const storeB = createStore(storePath);
  const reloaded = storeB.loadState();
  assert.equal(reloaded.notes.length, 1);
  assert.equal(reloaded.tasks.length, 1);
  assert.equal(reloaded.settings.handsFreeWake, true);
  assert.equal(reloaded.settings.micMuted, true);
  assert.equal(reloaded.settings.startOnLogin, true);
  assert.equal(reloaded.settings.spokenReplies, false);

  assert.equal(speakResponse('Hello', { enabled: false }), false);
  let errCode = null;
  const session = startListening({ onError: (e) => { errCode = e.code; } });
  assert.equal(session.started, false);
  assert.equal(errCode, 'UNSUPPORTED');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
