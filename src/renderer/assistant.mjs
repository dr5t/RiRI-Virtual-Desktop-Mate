import { captureOneCommand } from './services/stt.mjs';
import { speakResponse as ttsSpeak, speakAndWait } from './services/tts.mjs';
import { playListeningCue } from './services/audioCue.mjs';
import { createWakeWordController, matchesWakePhrase, extractPostWakeCommand } from './services/wakeWord.mjs';
import { proposeIntentWithLLM } from './services/llm.mjs';
import {
  parseCommand,
  validateIntent,
  executeCommand as routeExecuteCommand,
  parseDueTime,
  formatDueTime
} from './services/router.mjs';

function getBridge() {
  if (typeof window !== 'undefined' && window.deskmateAPI) {
    return window.deskmateAPI;
  }
  return null;
}

export {
  parseCommand,
  validateIntent,
  parseDueTime,
  formatDueTime,
  speakAndWait,
  playListeningCue,
  createWakeWordController,
  matchesWakePhrase,
  extractPostWakeCommand,
  proposeIntentWithLLM
};

export function startListening(options = {}) {
  return captureOneCommand(options);
}

export function speakResponse(text, options = {}) {
  return ttsSpeak(text, options);
}

export async function getAvailableBrowsers() {
  const bridge = getBridge();
  if (!bridge) {
    return [{ id: 'default', label: 'Default Browser', available: true, path: 'browser-fallback' }];
  }
  return bridge.getAvailableBrowsers();
}

export async function getAvailableApps() {
  const bridge = getBridge();
  if (!bridge) return [];
  return bridge.getAvailableApps();
}

export async function openBrowserSearch({ browser = 'default', site = 'web', query }) {
  const bridge = getBridge();
  if (!bridge) {
    return {
      ok: false,
      code: 'NO_DESKTOP_BRIDGE',
      fallbackAvailable: false,
      error: 'Desktop browser launcher is available only in the DeskMate Electron app.'
    };
  }
  return bridge.openBrowserSearch({ browser, site, query });
}

export async function openApp(appName) {
  const bridge = getBridge();
  if (!bridge) {
    return { ok: false, error: 'App launching requires the DeskMate desktop app.' };
  }
  return bridge.openApp(appName);
}

export async function controlMedia(action) {
  const bridge = getBridge();
  if (!bridge) {
    return { ok: false, error: 'Media controls require the DeskMate desktop app.' };
  }
  return bridge.controlMedia(action);
}

export async function saveNote(note) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.saveNote(note);
}

export async function deleteNote(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.deleteNote(id);
}

export async function clearNotes() {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.clearNotes();
}

export async function createReminder({ title, dueAt = null }) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.createTask({ title, dueAt });
}

export async function listTasks() {
  const bridge = getBridge();
  if (!bridge) return [];
  const state = await bridge.loadState();
  return state.tasks || [];
}

export async function completeTask(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.toggleTask(id);
}

export async function deleteTask(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.deleteTask(id);
}

export async function saveSettings(settings) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.saveSettings(settings);
}

export async function updateCommandHistory(entry) {
  const bridge = getBridge();
  if (!bridge) return [];
  return bridge.pushHistory(entry);
}

export async function clearHistory() {
  const bridge = getBridge();
  if (!bridge) return [];
  return bridge.clearHistory();
}

export async function executeCommand(intent, deps = {}) {
  return routeExecuteCommand(intent, {
    openBrowserSearch: deps.openBrowserSearch || openBrowserSearch,
    openApp: deps.openApp || openApp,
    controlMedia: deps.controlMedia || controlMedia,
    saveNote: deps.saveNote || saveNote,
    clearNotes: deps.clearNotes || clearNotes,
    clearHistory: deps.clearHistory || clearHistory,
    createReminder: deps.createReminder || createReminder,
    listTasks: deps.listTasks || listTasks,
    now: deps.now,
    confirmed: deps.confirmed
  });
}
