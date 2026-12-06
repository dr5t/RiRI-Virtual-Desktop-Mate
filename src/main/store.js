const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ALLOWED_BROWSERS } = require('./adapters/shared');

const MAX_HISTORY = 30;
const ALLOWED_SPEECH_LANGS = new Set(['auto', 'en-IN', 'hi-IN', 'en-US']);

function isValidId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
}

function sanitizeUrl(value, defaultValue = '') {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f\\]/.test(value)) return defaultValue;
  try {
    const parsed = new URL(value.trim());
    if (parsed.username !== '' || parsed.password !== '') return defaultValue;
    const host = parsed.hostname.toLowerCase();
    const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    const isLocal = bareHost === '127.0.0.1' || bareHost === 'localhost' || bareHost === '::1';
    if (parsed.protocol === 'http:') {
      return isLocal ? parsed.toString().replace(/\/$/, '') : defaultValue;
    }
    if (parsed.protocol === 'https:') {
      if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|fc|fd|fe80|::ffff:)/i.test(bareHost)) {
        return defaultValue;
      }
      return parsed.toString().replace(/\/$/, '');
    }
  } catch {}
  return defaultValue;
}

function defaultState() {
  return {
    notes: [],
    tasks: [],
    history: [],
    settings: {
      spokenReplies: true,
      soundCues: true,
      followUpTimeoutSec: 8,
      silenceSec: 2,
      preferredVoice: 'auto',
      preferredBrowser: 'default',
      speechLang: 'auto',
      handsFreeWake: false,
      micMuted: false,
      startOnLogin: false,
      llmEnabled: false,
      llmEndpoint: 'http://127.0.0.1:11434/api/generate',
      llmModel: 'llama3.2:3b',
      cloudEnabled: false,
      cloudEndpoint: '',
      cloudToken: '',
      cloudEmail: '',
      cloudWhatsapp: '',
      cloudWhatsappOptIn: false
    }
  };
}

function sanitizeTask(t) {
  return {
    id: String(t.id),
    title: String(t.title),
    dueAt: t.dueAt || null,
    timezone: 'Asia/Kolkata',
    completed: Boolean(t.completed),
    reminded: Boolean(t.reminded),
    dismissed: Boolean(t.dismissed),
    snoozedUntil: typeof t.snoozedUntil === 'string' ? t.snoozedUntil : null,
    cloudSync: Boolean(t.cloudSync),
    cloudChannels: {
      email: typeof t.cloudChannels?.email === 'boolean' ? t.cloudChannels.email : true,
      whatsapp: typeof t.cloudChannels?.whatsapp === 'boolean' ? t.cloudChannels.whatsapp : false
    },
    cloudSentAt: typeof t.cloudSentAt === 'string' ? t.cloudSentAt : null,
    createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
    updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : (typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString())
  };
}

function sanitizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const rawTimeout = Number(s.followUpTimeoutSec);
  const followUpTimeoutSec = Number.isFinite(rawTimeout) ? Math.max(0, Math.min(30, Math.round(rawTimeout))) : 8;
  const rawSilence = Number(s.silenceSec);
  const silenceSec = Number.isFinite(rawSilence) ? Math.max(1, Math.min(5, Number(rawSilence.toFixed(1)))) : 2;
  return {
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n) => n && typeof n.id === 'string' && typeof n.text === 'string') : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks.filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string').map(sanitizeTask) : [],
    history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY) : [],
    settings: {
      spokenReplies: typeof s.spokenReplies === 'boolean' ? s.spokenReplies : true,
      soundCues: typeof s.soundCues === 'boolean' ? s.soundCues : true,
      followUpTimeoutSec,
      silenceSec,
      preferredVoice:
        typeof s.preferredVoice === 'string' && s.preferredVoice.trim()
          ? s.preferredVoice.replace(/[\r\n\0]/g, '').trim().slice(0, 80)
          : 'auto',
      preferredBrowser: ALLOWED_BROWSERS.has(s.preferredBrowser) ? s.preferredBrowser : 'default',
      speechLang: ALLOWED_SPEECH_LANGS.has(s.speechLang) ? s.speechLang : 'auto',
      handsFreeWake: typeof s.handsFreeWake === 'boolean' ? s.handsFreeWake : false,
      micMuted: typeof s.micMuted === 'boolean' ? s.micMuted : false,
      startOnLogin: typeof s.startOnLogin === 'boolean' ? s.startOnLogin : false,
      llmEnabled: typeof s.llmEnabled === 'boolean' ? s.llmEnabled : false,
      llmEndpoint: sanitizeUrl(s.llmEndpoint, 'http://127.0.0.1:11434/api/generate'),
      llmModel: typeof s.llmModel === 'string' && s.llmModel.trim() ? s.llmModel.trim().slice(0, 80) : 'llama3.2:3b',
      cloudEnabled: typeof s.cloudEnabled === 'boolean' ? s.cloudEnabled : false,
      cloudEndpoint: sanitizeUrl(s.cloudEndpoint, ''),
      cloudToken: typeof s.cloudToken === 'string' ? s.cloudToken.trim().slice(0, 200) : '',
      cloudEmail: typeof s.cloudEmail === 'string' ? s.cloudEmail.trim().slice(0, 160) : '',
      cloudWhatsapp: typeof s.cloudWhatsapp === 'string' ? s.cloudWhatsapp.trim().slice(0, 32) : '',
      cloudWhatsappOptIn: typeof s.cloudWhatsappOptIn === 'boolean' ? s.cloudWhatsappOptIn : false
    }
  };
}

function createStore(filePath) {
  function read() {
    try {
      if (!fs.existsSync(filePath)) return defaultState();
      const text = fs.readFileSync(filePath, 'utf8');
      return sanitizeState(JSON.parse(text));
    } catch {
      return defaultState();
    }
  }

  function write(state) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, filePath);
    return state;
  }

  return {
    loadState() {
      return read();
    },

    saveNote(input) {
      const rawText = typeof input === 'string' ? input : input?.text;
      const text = typeof rawText === 'string' ? rawText.trim() : '';
      if (!text || text.length > 2000) {
        throw new Error('Note text must be between 1 and 2000 characters.');
      }
      const rawTitle = typeof input === 'object' && typeof input?.title === 'string' ? input.title.trim() : '';
      const title = rawTitle ? rawTitle.slice(0, 80) : text.split(/\s+/).slice(0, 6).join(' ');
      const state = read();
      const note = {
        id: crypto.randomUUID(),
        title,
        text,
        createdAt: new Date().toISOString()
      };
      state.notes = [note, ...state.notes];
      write(state);
      return { note, notes: state.notes };
    },

    deleteNote(id) {
      if (!isValidId(id)) throw new Error('Invalid note id.');
      const state = read();
      state.notes = state.notes.filter((item) => item.id !== id);
      write(state);
      return state.notes;
    },

    clearNotes() {
      const state = read();
      state.notes = [];
      write(state);
      return [];
    },

    createTask(input) {
      const title = typeof input?.title === 'string' ? input.title.trim() : '';
      if (!title || title.length > 200) {
        throw new Error('Task title must be between 1 and 200 characters.');
      }
      let dueAt = null;
      if (input?.dueAt !== null && input?.dueAt !== undefined && input?.dueAt !== '') {
        const parsed = new Date(input.dueAt);
        if (Number.isNaN(parsed.getTime())) throw new Error('Invalid due time.');
        dueAt = parsed.toISOString();
      }
      const nowIso = new Date().toISOString();
      const state = read();
      const task = sanitizeTask({
        id: crypto.randomUUID(),
        title,
        dueAt,
        completed: false,
        reminded: false,
        cloudSync: Boolean(input?.cloudSync),
        cloudChannels: {
          email: input?.cloudChannels?.email !== undefined ? Boolean(input.cloudChannels.email) : true,
          whatsapp: Boolean(input?.cloudChannels?.whatsapp)
        },
        cloudSentAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      });
      state.tasks = [task, ...state.tasks];
      write(state);
      return { task, tasks: state.tasks };
    },

    toggleTask(id) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const state = read();
      let updated = null;
      const nowIso = new Date().toISOString();
      state.tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        updated = { ...task, completed: !task.completed, updatedAt: nowIso };
        return updated;
      });
      if (!updated) throw new Error('Task not found.');
      write(state);
      return { task: updated, tasks: state.tasks };
    },

    setTaskCloudSync(id, payload = {}) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const state = read();
      let updated = null;
      const nowIso = new Date().toISOString();
      state.tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        updated = {
          ...task,
          cloudSync: typeof payload.cloudSync === 'boolean' ? payload.cloudSync : task.cloudSync,
          cloudChannels: {
            email: typeof payload.email === 'boolean' ? payload.email : task.cloudChannels.email,
            whatsapp: typeof payload.whatsapp === 'boolean' ? payload.whatsapp : task.cloudChannels.whatsapp
          },
          updatedAt: nowIso
        };
        return updated;
      });
      if (!updated) throw new Error('Task not found.');
      write(state);
      return { task: updated, tasks: state.tasks };
    },

    applyCloudTasks(remoteTasks = []) {
      if (!Array.isArray(remoteTasks)) return read().tasks;
      const state = read();
      const remoteById = new Map(remoteTasks.filter((t) => t && t.id).map((t) => [t.id, t]));
      state.tasks = state.tasks.map((localTask) => {
        const remote = remoteById.get(localTask.id);
        if (!remote) return localTask;
        const remoteTime = new Date(remote.updatedAt || 0).getTime();
        const localTime = new Date(localTask.updatedAt || 0).getTime();
        return {
          ...localTask,
          completed: remoteTime >= localTime ? Boolean(remote.completed) : localTask.completed,
          updatedAt: remoteTime >= localTime ? (remote.updatedAt || localTask.updatedAt) : localTask.updatedAt,
          cloudSentAt: remote.sentAt || localTask.cloudSentAt
        };
      });
      write(state);
      return state.tasks;
    },

    deleteTask(id) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const state = read();
      state.tasks = state.tasks.filter((task) => task.id !== id);
      write(state);
      return state.tasks;
    },

    markTaskReminded(id) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const state = read();
      state.tasks = state.tasks.map((task) => (task.id === id ? { ...task, reminded: true } : task));
      write(state);
      return state.tasks;
    },

    dismissTaskReminder(id) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const state = read();
      const nowIso = new Date().toISOString();
      let updated = null;
      state.tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        updated = { ...task, reminded: true, dismissed: true, updatedAt: nowIso };
        return updated;
      });
      if (!updated) throw new Error('Task not found.');
      write(state);
      return { task: updated, tasks: state.tasks };
    },

    snoozeTask(id, minutes = 10) {
      if (!isValidId(id)) throw new Error('Invalid task id.');
      const mins = Number(minutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
        throw new Error('Snooze minutes must be between 1 and 1440.');
      }
      const state = read();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nextDueIso = new Date(nowMs + mins * 60_000).toISOString();
      let updated = null;
      state.tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        updated = {
          ...task,
          dueAt: nextDueIso,
          snoozedUntil: nextDueIso,
          reminded: false,
          dismissed: false,
          cloudSentAt: null,
          updatedAt: nowIso
        };
        return updated;
      });
      if (!updated) throw new Error('Task not found.');
      write(state);
      return { task: updated, tasks: state.tasks };
    },

    saveSettings(nextSettings) {
      if (!nextSettings || typeof nextSettings !== 'object') {
        throw new Error('Invalid settings payload.');
      }
      const state = read();
      const cur = state.settings;
      const cleanToken = typeof nextSettings.cloudToken === 'string'
        ? nextSettings.cloudToken.replace(/[\r\n\0]/g, '').trim().slice(0, 200)
        : cur.cloudToken;
      const cleanEmail = typeof nextSettings.cloudEmail === 'string'
        ? nextSettings.cloudEmail.replace(/[\r\n\0]/g, '').trim().slice(0, 160)
        : cur.cloudEmail;
      const cleanWhatsapp = typeof nextSettings.cloudWhatsapp === 'string'
        ? nextSettings.cloudWhatsapp.replace(/[\r\n\0]/g, '').trim().slice(0, 32)
        : cur.cloudWhatsapp;
      const nextTimeout = nextSettings.followUpTimeoutSec !== undefined
        ? Number(nextSettings.followUpTimeoutSec)
        : cur.followUpTimeoutSec;
      const clampedTimeout = Number.isFinite(nextTimeout) ? Math.max(0, Math.min(30, Math.round(nextTimeout))) : cur.followUpTimeoutSec;
      const nextSilence = nextSettings.silenceSec !== undefined
        ? Number(nextSettings.silenceSec)
        : cur.silenceSec;
      const clampedSilence = Number.isFinite(nextSilence) ? Math.max(1, Math.min(5, Number(nextSilence.toFixed(1)))) : (cur.silenceSec || 2);
      const updated = {
        spokenReplies: typeof nextSettings.spokenReplies === 'boolean' ? nextSettings.spokenReplies : cur.spokenReplies,
        soundCues: typeof nextSettings.soundCues === 'boolean' ? nextSettings.soundCues : cur.soundCues,
        followUpTimeoutSec: clampedTimeout,
        silenceSec: clampedSilence,
        preferredVoice:
          typeof nextSettings.preferredVoice === 'string' && nextSettings.preferredVoice.trim()
            ? nextSettings.preferredVoice.replace(/[\r\n\0]/g, '').trim().slice(0, 80)
            : cur.preferredVoice,
        preferredBrowser: ALLOWED_BROWSERS.has(nextSettings.preferredBrowser) ? nextSettings.preferredBrowser : cur.preferredBrowser,
        speechLang: ALLOWED_SPEECH_LANGS.has(nextSettings.speechLang) ? nextSettings.speechLang : cur.speechLang,
        handsFreeWake: typeof nextSettings.handsFreeWake === 'boolean' ? nextSettings.handsFreeWake : cur.handsFreeWake,
        micMuted: typeof nextSettings.micMuted === 'boolean' ? nextSettings.micMuted : cur.micMuted,
        startOnLogin: typeof nextSettings.startOnLogin === 'boolean' ? nextSettings.startOnLogin : cur.startOnLogin,
        llmEnabled: typeof nextSettings.llmEnabled === 'boolean' ? nextSettings.llmEnabled : cur.llmEnabled,
        llmEndpoint: nextSettings.llmEndpoint !== undefined ? sanitizeUrl(nextSettings.llmEndpoint, cur.llmEndpoint) : cur.llmEndpoint,
        llmModel:
          typeof nextSettings.llmModel === 'string' && nextSettings.llmModel.trim()
            ? nextSettings.llmModel.replace(/[\r\n\0]/g, '').trim().slice(0, 80)
            : cur.llmModel,
        cloudEnabled: typeof nextSettings.cloudEnabled === 'boolean' ? nextSettings.cloudEnabled : cur.cloudEnabled,
        cloudEndpoint: nextSettings.cloudEndpoint !== undefined ? sanitizeUrl(nextSettings.cloudEndpoint, '') : cur.cloudEndpoint,
        cloudToken: cleanToken,
        cloudEmail: cleanEmail,
        cloudWhatsapp: cleanWhatsapp,
        cloudWhatsappOptIn:
          typeof nextSettings.cloudWhatsappOptIn === 'boolean' ? nextSettings.cloudWhatsappOptIn : cur.cloudWhatsappOptIn
      };
      state.settings = updated;
      write(state);
      return updated;
    },

    pushHistory(entry) {
      if (!entry || typeof entry !== 'object' || typeof entry.command !== 'string') {
        throw new Error('Invalid history entry.');
      }
      const item = {
        id: crypto.randomUUID(),
        command: entry.command.trim().slice(0, 300),
        intent: typeof entry.intent === 'string' ? entry.intent.slice(0, 60) : 'unknown',
        status: entry.status === 'error' ? 'error' : 'ok',
        message: typeof entry.message === 'string' ? entry.message.slice(0, 300) : '',
        timestamp: new Date().toISOString()
      };
      const state = read();
      state.history = [item, ...state.history].slice(0, MAX_HISTORY);
      write(state);
      return state.history;
    },

    clearHistory() {
      const state = read();
      state.history = [];
      write(state);
      return [];
    }
  };
}

module.exports = {
  createStore,
  sanitizeUrl,
  ALLOWED_BROWSERS,
  ALLOWED_SPEECH_LANGS
};
