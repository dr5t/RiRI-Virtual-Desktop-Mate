import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  parseCommand,
  executeCommand,
  speakResponse,
  startListening
} from '../src/renderer/assistant.mjs';

const require = createRequire(import.meta.url);
const { createStore } = require('../src/main/store.js');
const {
  detectInstalledBrowsers,
  buildSearchUrl,
  openBrowserSearch
} = require('../src/main/browsers.js');

test('parseCommand handles Brave and Chrome YouTube/web queries', () => {
  const braveYt = parseCommand('Open Brave and search YouTube for lo-fi study music.');
  assert.equal(braveYt.type, 'open_browser_search');
  assert.equal(braveYt.browser, 'brave');
  assert.equal(braveYt.site, 'youtube');
  assert.equal(braveYt.query, 'lo-fi study music');

  const chromeYt = parseCommand('Search YouTube for Arijit Singh in Chrome.');
  assert.equal(chromeYt.type, 'open_browser_search');
  assert.equal(chromeYt.browser, 'chrome');
  assert.equal(chromeYt.site, 'youtube');
  assert.equal(chromeYt.query, 'Arijit Singh');

  const chromeWeb = parseCommand('Open Chrome and search for HTML form tutorials.');
  assert.equal(chromeWeb.type, 'open_browser_search');
  assert.equal(chromeWeb.browser, 'chrome');
  assert.equal(chromeWeb.site, 'web');
  assert.equal(chromeWeb.query, 'HTML form tutorials');

  const playMusic = parseCommand('Play music', { preferredBrowser: 'brave' });
  assert.equal(playMusic.type, 'open_browser_search');
  assert.equal(playMusic.browser, 'brave');
  assert.equal(playMusic.site, 'youtube');
  assert.equal(playMusic.isMusicIntent, true);
});

test('parseCommand handles notes, reminders, basic utilities, and unsupported text', () => {
  const now = new Date('2026-12-06T14:00:00');

  const note = parseCommand('Save a note about normalization', { now });
  assert.deepEqual(note, {
    type: 'save_note',
    text: 'normalization',
    raw: 'Save a note about normalization'
  });

  const reminder = parseCommand('Remind me to finish DBMS at 6:30 PM.', { now });
  assert.equal(reminder.type, 'create_reminder');
  assert.equal(reminder.title, 'finish DBMS');
  const due = new Date(reminder.dueAt);
  assert.equal(due.getHours(), 18);
  assert.equal(due.getMinutes(), 30);

  assert.equal(parseCommand('What time is it?', { now }).type, 'time');
  assert.equal(parseCommand("What's today's date?", { now }).type, 'date');
  assert.equal(parseCommand("Show today's tasks", { now }).type, 'list_tasks');
  assert.equal(parseCommand('help', { now }).type, 'help');
  assert.equal(parseCommand('launch nuclear reactor', { now }).type, 'unsupported');
});

test('buildSearchUrl and openBrowserSearch enforce HTTPS allowlist and fallback', async () => {
  const ytUrl = buildSearchUrl({ site: 'youtube', query: 'lo-fi study music' });
  assert.equal(ytUrl, 'https://www.youtube.com/results?search_query=lo-fi%20study%20music');

  const blocked = await openBrowserSearch({
    browser: 'curl; rm -rf /',
    site: 'web',
    query: 'test'
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'INVALID_BROWSER');

  const missingBrowser = await openBrowserSearch(
    { browser: 'brave', site: 'youtube', query: 'DBMS' },
    { platform: 'linux', openExternal: async () => {} }
  );
  if (process.platform === 'darwin') {
    assert.equal(typeof missingBrowser.ok, 'boolean');
  }

  let openedUrl = null;
  const fallbackOk = await openBrowserSearch(
    { browser: 'default', site: 'web', query: 'HTML form tutorials' },
    {
      openExternal: async (url) => {
        openedUrl = url;
      }
    }
  );
  assert.equal(fallbackOk.ok, true);
  assert.equal(openedUrl, 'https://www.google.com/search?q=HTML%20form%20tutorials');

  const browsers = detectInstalledBrowsers();
  assert.ok(browsers.some((b) => b.id === 'default' && b.available === true));
});

test('local store starts empty and persists notes, tasks, settings, and history', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-test-'));
  const storePath = path.join(tmpDir, 'deskmate-data.json');

  const storeA = createStore(storePath);
  const initial = storeA.loadState();
  assert.deepEqual(initial.notes, []);
  assert.deepEqual(initial.tasks, []);
  assert.deepEqual(initial.history, []);
  assert.equal(initial.settings.spokenReplies, true);

  const saved = storeA.saveNote({ text: 'normalization' });
  assert.equal(saved.notes.length, 1);

  const created = storeA.createTask({ title: 'finish DBMS', dueAt: '2026-12-06T18:30:00.000Z' });
  assert.equal(created.tasks.length, 1);
  assert.equal(created.tasks[0].completed, false);

  const toggled = storeA.toggleTask(created.task.id);
  assert.equal(toggled.task.completed, true);

  const nextSettings = storeA.saveSettings({ spokenReplies: false, preferredBrowser: 'chrome' });
  assert.equal(nextSettings.spokenReplies, false);
  assert.equal(nextSettings.preferredBrowser, 'chrome');

  storeA.pushHistory({
    command: 'Save a note about normalization',
    intent: 'save_note',
    status: 'ok',
    message: 'Saved note'
  });

  const storeB = createStore(storePath);
  const reloaded = storeB.loadState();
  assert.equal(reloaded.notes.length, 1);
  assert.equal(reloaded.notes[0].text, 'normalization');
  assert.equal(reloaded.tasks.length, 1);
  assert.equal(reloaded.tasks[0].completed, true);
  assert.equal(reloaded.settings.spokenReplies, false);
  assert.equal(reloaded.history.length, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('executeCommand, speakResponse, and startListening handle failure and fallbacks honestly', async () => {
  const failedBrowser = await executeCommand(
    {
      type: 'open_browser_search',
      browser: 'brave',
      site: 'youtube',
      query: 'lo-fi',
      isMusicIntent: false
    },
    {
      openBrowserSearch: async () => ({
        ok: false,
        code: 'BROWSER_NOT_INSTALLED',
        fallbackAvailable: true,
        url: 'https://www.youtube.com/results?search_query=lo-fi',
        error: 'Brave was not found.'
      })
    }
  );
  assert.equal(failedBrowser.ok, false);
  assert.equal(failedBrowser.speakText, null);
  assert.equal(failedBrowser.fallbackSearch.browser, 'default');

  const musicResult = await executeCommand(
    {
      type: 'open_browser_search',
      browser: 'default',
      site: 'youtube',
      query: 'study music',
      isMusicIntent: true
    },
    {
      openBrowserSearch: async () => ({
        ok: true,
        browser: 'default',
        browserLabel: 'Default Browser',
        site: 'youtube',
        query: 'study music'
      })
    }
  );
  assert.equal(musicResult.ok, true);
  assert.match(musicResult.message, /Pick a track/i);

  assert.equal(speakResponse('Hello', { enabled: false }), false);

  let errorPayload = null;
  const session = startListening({
    onError: (err) => {
      errorPayload = err;
    }
  });
  assert.equal(session.started, false);
  assert.equal(errorPayload.code, 'UNSUPPORTED');
});
