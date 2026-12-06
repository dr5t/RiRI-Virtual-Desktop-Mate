import { captureOneCommand } from './services/stt.mjs';
import { speakResponse as ttsSpeak, speakAndWait, stopAllSpeech, getSpeechVoiceCapabilities, listSelectableVoices } from './services/tts.mjs';
import { playListeningCue, playDeactivationCue } from './services/audioCue.mjs';
import { createWakeWordController, matchesWakePhrase, extractPostWakeCommand } from './services/wakeWord.mjs';
import { proposeIntentWithLLM, detectLocalOllama, validateLlmEndpoint } from './services/llm.mjs';
import { formatClockIST, formatTimeIST } from './services/time.mjs';
import {
  parseCommand,
  validateIntent,
  isStopConversationPhrase,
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
  formatClockIST,
  formatTimeIST,
  speakAndWait,
  stopAllSpeech,
  getSpeechVoiceCapabilities,
  listSelectableVoices,
  playListeningCue,
  playDeactivationCue,
  createWakeWordController,
  matchesWakePhrase,
  extractPostWakeCommand,
  isStopConversationPhrase,
  proposeIntentWithLLM,
  detectLocalOllama,
  validateLlmEndpoint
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
  if (!bridge) return { ok: false, error: 'App launching requires the DeskMate desktop app.' };
  return bridge.openApp(appName);
}

export async function controlMedia(action) {
  const bridge = getBridge();
  if (!bridge) return { ok: false, error: 'Media controls require the DeskMate desktop app.' };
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

export async function createReminder({ title, dueAt = null, cloudSync = false, cloudChannels = { email: true, whatsapp: false } }) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.createTask({ title, dueAt, cloudSync, cloudChannels });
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

export async function setTaskCloudSync(id, payload) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.setTaskCloudSync(id, payload);
}

export async function deleteTask(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.deleteTask(id);
}

export async function dismissTaskReminder(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.dismissTaskReminder(id);
}

export async function snoozeTask(id, minutes = 10) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.snoozeTask(id, minutes);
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

export async function syncCloudReminders() {
  const bridge = getBridge();
  if (!bridge) return { ok: false, configured: false, message: 'Cloud sync unavailable outside Electron.' };
  return bridge.syncCloudReminders();
}

export async function getCloudStatus() {
  const bridge = getBridge();
  if (!bridge) return { configured: false, status: 'unavailable', message: 'Cloud fallback unavailable.' };
  return bridge.getCloudStatus();
}

export async function getLocalLlmStatus() {
  const bridge = getBridge();
  if (!bridge?.getLocalLlmStatus) {
    return { state: 'missing', error: 'Built-in local AI requires the DeskMate Electron app.' };
  }
  return bridge.getLocalLlmStatus();
}

export async function startLocalLlmDownload() {
  const bridge = getBridge();
  if (!bridge?.startLocalLlmDownload) return { state: 'error', error: 'Unavailable outside Electron.' };
  return bridge.startLocalLlmDownload();
}

export async function cancelLocalLlmDownload() {
  const bridge = getBridge();
  if (!bridge?.cancelLocalLlmDownload) return { ok: false };
  return bridge.cancelLocalLlmDownload();
}

export async function askLocalLlm(prompt, history = []) {
  const bridge = getBridge();
  if (!bridge?.askLocalLlm) {
    return { ok: false, error: 'Built-in local AI is unavailable outside Electron.' };
  }
  return bridge.askLocalLlm({ prompt, history });
}

export async function getPackStatuses() {
  const bridge = getBridge();
  if (!bridge?.getPackStatuses) {
    return {
      speech: { kind: 'speech', state: 'missing', percent: 0, receivedBytes: 0, totalBytes: 208201236, error: 'Requires Electron app.' },
      tts: { kind: 'tts', state: 'missing', percent: 0, receivedBytes: 0, totalBytes: 134464356, error: 'Requires Electron app.' }
    };
  }
  return bridge.getPackStatuses();
}

export async function startPackDownload(kind) {
  const bridge = getBridge();
  if (!bridge?.startPackDownload) return { kind, state: 'error', error: 'Requires Electron app.' };
  return bridge.startPackDownload(kind);
}

export async function cancelPackDownload(kind) {
  const bridge = getBridge();
  if (!bridge?.cancelPackDownload) return { ok: false };
  return bridge.cancelPackDownload(kind);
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
    completeTask: deps.completeTask || completeTask,
    now: deps.now,
    confirmed: deps.confirmed
  });
}
