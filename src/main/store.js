const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ALLOWED_BROWSERS } = require('./adapters/shared');

const MAX_HISTORY = 30;

function sanitizeLlmEndpoint(value) {
  if (typeof value !== 'string' || !value.trim()) return 'http://127.0.0.1:11434/api/generate';
  try {
    const parsed = new URL(value.trim());
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) {
      return parsed.toString();
    }
  } catch {}
  return 'http://127.0.0.1:11434/api/generate';
}

function defaultState() {
  return {
    notes: [],
    tasks: [],
    history: [],
    settings: {
      spokenReplies: true,
      preferredBrowser: 'default',
      handsFreeWake: false,
      micMuted: false,
      startOnLogin: false,
      llmEnabled: false,
      llmEndpoint: 'http://127.0.0.1:11434/api/generate',
      llmModel: 'llama3.2:3b'
    }
  };
}

function sanitizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  return {
    notes: Array.isArray(raw.notes) ? raw.notes.filter((n) => n && typeof n.id === 'string' && typeof n.text === 'string') : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks.filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string') : [],
    history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY) : [],
    settings: {
      spokenReplies: typeof s.spokenReplies === 'boolean' ? s.spokenReplies : true,
      preferredBrowser: ALLOWED_BROWSERS.has(s.preferredBrowser) ? s.preferredBrowser : 'default',
      handsFreeWake: typeof s.handsFreeWake === 'boolean' ? s.handsFreeWake : false,
      micMuted: typeof s.micMuted === 'boolean' ? s.micMuted : false,
      startOnLogin: typeof s.startOnLogin === 'boolean' ? s.startOnLogin : false,
      llmEnabled: typeof s.llmEnabled === 'boolean' ? s.llmEnabled : false,
      llmEndpoint: sanitizeLlmEndpoint(s.llmEndpoint),
      llmModel: typeof s.llmModel === 'string' && s.llmModel.trim() ? s.llmModel.trim().slice(0, 80) : 'llama3.2:3b'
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
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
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
      if (typeof id !== 'string' || !id) throw new Error('Invalid note id.');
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
        if (Number.isNaN(parsed.getTime())) {
          throw new Error('Invalid due time.');
        }
        dueAt = parsed.toISOString();
      }
      const state = read();
      const task = {
        id: crypto.randomUUID(),
        title,
        dueAt,
        completed: false,
        reminded: false,
        createdAt: new Date().toISOString()
      };
      state.tasks = [task, ...state.tasks];
      write(state);
      return { task, tasks: state.tasks };
    },

    toggleTask(id) {
      if (typeof id !== 'string' || !id) throw new Error('Invalid task id.');
      const state = read();
      let updated = null;
      state.tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        updated = { ...task, completed: !task.completed };
        return updated;
      });
      if (!updated) throw new Error('Task not found.');
      write(state);
      return { task: updated, tasks: state.tasks };
    },

    deleteTask(id) {
      if (typeof id !== 'string' || !id) throw new Error('Invalid task id.');
      const state = read();
      state.tasks = state.tasks.filter((task) => task.id !== id);
      write(state);
      return state.tasks;
    },

    markTaskReminded(id) {
      if (typeof id !== 'string' || !id) throw new Error('Invalid task id.');
      const state = read();
      state.tasks = state.tasks.map((task) => (task.id === id ? { ...task, reminded: true } : task));
      write(state);
      return state.tasks;
    },

    saveSettings(nextSettings) {
      if (!nextSettings || typeof nextSettings !== 'object') {
        throw new Error('Invalid settings payload.');
      }
      const state = read();
      const cur = state.settings;
      const updated = {
        spokenReplies: typeof nextSettings.spokenReplies === 'boolean' ? nextSettings.spokenReplies : cur.spokenReplies,
        preferredBrowser: ALLOWED_BROWSERS.has(nextSettings.preferredBrowser) ? nextSettings.preferredBrowser : cur.preferredBrowser,
        handsFreeWake: typeof nextSettings.handsFreeWake === 'boolean' ? nextSettings.handsFreeWake : cur.handsFreeWake,
        micMuted: typeof nextSettings.micMuted === 'boolean' ? nextSettings.micMuted : cur.micMuted,
        startOnLogin: typeof nextSettings.startOnLogin === 'boolean' ? nextSettings.startOnLogin : cur.startOnLogin,
        llmEnabled: typeof nextSettings.llmEnabled === 'boolean' ? nextSettings.llmEnabled : cur.llmEnabled,
        llmEndpoint: nextSettings.llmEndpoint !== undefined ? sanitizeLlmEndpoint(nextSettings.llmEndpoint) : cur.llmEndpoint,
        llmModel:
          typeof nextSettings.llmModel === 'string' && nextSettings.llmModel.trim()
            ? nextSettings.llmModel.trim().slice(0, 80)
            : cur.llmModel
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
  ALLOWED_BROWSERS
};
