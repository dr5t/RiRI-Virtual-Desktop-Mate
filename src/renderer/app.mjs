import {
  parseCommand,
  startListening,
  speakResponse,
  executeCommand,
  openBrowserSearch,
  getAvailableBrowsers,
  saveNote,
  deleteNote,
  createReminder,
  listTasks,
  completeTask,
  deleteTask,
  saveSettings,
  updateCommandHistory,
  parseDueTime,
  formatDueTime
} from './assistant.mjs';

const state = {
  notes: [],
  tasks: [],
  history: [],
  browsers: [],
  settings: {
    spokenReplies: true,
    preferredBrowser: 'default'
  },
  activeView: 'desk',
  taskFilter: 'all',
  listeningSession: null,
  fallbackSearch: null,
  sessionStartMs: Date.now()
};

const els = {
  liveClock: document.getElementById('live-clock'),
  liveDate: document.getElementById('live-date'),
  navTabs: Array.from(document.querySelectorAll('.nav-tab')),
  navTaskCount: document.getElementById('nav-task-count'),
  navNoteCount: document.getElementById('nav-note-count'),
  navLogCount: document.getElementById('nav-log-count'),
  spokenToggle: document.getElementById('spoken-toggle'),
  spokenState: document.getElementById('spoken-state'),
  helpToggle: document.getElementById('help-toggle'),
  helpClose: document.getElementById('help-close'),
  helpCard: document.getElementById('help-card'),
  consoleModePill: document.getElementById('console-mode-pill'),
  equalizer: document.getElementById('equalizer'),
  micButton: document.getElementById('mic-button'),
  micLabel: document.getElementById('mic-label'),
  lastTranscript: document.getElementById('last-transcript'),
  statusBanner: document.getElementById('status-banner'),
  statusMessage: document.getElementById('status-message'),
  fallbackBrowserBtn: document.getElementById('fallback-browser-btn'),
  commandForm: document.getElementById('command-form'),
  commandInput: document.getElementById('command-input'),
  browserPills: document.getElementById('browser-pills'),
  exampleChips: document.getElementById('example-chips'),
  workspaceGrid: document.getElementById('workspace-grid'),
  tasksPanel: document.getElementById('tasks-panel'),
  notesPanel: document.getElementById('notes-panel'),
  historyPanel: document.getElementById('history-panel'),
  filterBtns: Array.from(document.querySelectorAll('.filter-btn')),
  taskForm: document.getElementById('task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskTimeInput: document.getElementById('task-time-input'),
  tasksList: document.getElementById('tasks-list'),
  tasksEmpty: document.getElementById('tasks-empty'),
  noteForm: document.getElementById('note-form'),
  noteInput: document.getElementById('note-input'),
  notesList: document.getElementById('notes-list'),
  notesEmpty: document.getElementById('notes-empty'),
  notesTotalTag: document.getElementById('notes-total-tag'),
  historyList: document.getElementById('history-list'),
  historyEmpty: document.getElementById('history-empty'),
  clearHistoryBtn: document.getElementById('clear-history-btn')
};

function updateClock() {
  const now = new Date();
  els.liveClock.textContent = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  els.liveDate.textContent = now.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: '2-digit'
  });
}

function setMode(mode) {
  els.consoleModePill.classList.remove('is-listening', 'is-error', 'is-speaking');
  els.equalizer.classList.remove('is-active', 'is-speaking');
  els.micButton.classList.remove('is-listening');
  els.micButton.setAttribute('aria-pressed', 'false');

  if (mode === 'listening') {
    els.consoleModePill.textContent = 'LISTENING';
    els.consoleModePill.classList.add('is-listening');
    els.equalizer.classList.add('is-active');
    els.micButton.classList.add('is-listening');
    els.micButton.setAttribute('aria-pressed', 'true');
    els.micLabel.textContent = 'Stop Listening';
    return;
  }

  if (mode === 'speaking') {
    els.consoleModePill.textContent = 'SPEAKING';
    els.consoleModePill.classList.add('is-speaking');
    els.equalizer.classList.add('is-speaking');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  if (mode === 'error') {
    els.consoleModePill.textContent = 'CHECK';
    els.consoleModePill.classList.add('is-error');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  els.consoleModePill.textContent = 'READY';
  els.micLabel.textContent = 'Push to Talk';
}

function setStatus(message, { ok = true, fallbackSearch = null } = {}) {
  els.statusMessage.textContent = message;
  els.statusBanner.classList.toggle('is-ok', ok);
  els.statusBanner.classList.toggle('is-error', !ok);
  state.fallbackSearch = fallbackSearch;
  els.fallbackBrowserBtn.hidden = !fallbackSearch;
  setMode(ok ? 'ready' : 'error');
}

function speakIfEnabled(text) {
  if (!state.settings.spokenReplies || !text) return;
  speakResponse(text, {
    enabled: state.settings.spokenReplies,
    onStart: () => {
      if (!state.listeningSession && !els.consoleModePill.classList.contains('is-error')) {
        setMode('speaking');
      }
    },
    onEnd: () => {
      if (!state.listeningSession && els.consoleModePill.classList.contains('is-speaking')) {
        setMode('ready');
      }
    }
  });
}

function renderSettings() {
  const on = Boolean(state.settings.spokenReplies);
  els.spokenToggle.classList.toggle('is-on', on);
  els.spokenToggle.setAttribute('aria-checked', String(on));
  els.spokenState.textContent = on ? 'ON' : 'OFF';
}

function renderBrowsers() {
  els.browserPills.innerHTML = '';
  for (const browser of state.browsers) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'browser-pill';
    btn.classList.add(browser.available ? 'is-available' : 'is-unavailable');
    if (state.settings.preferredBrowser === browser.id) {
      btn.classList.add('is-selected');
    }
    btn.title = browser.available
      ? `${browser.label} detected`
      : `${browser.label} not found — selecting it will prompt default fallback`;

    const dot = document.createElement('span');
    dot.className = 'browser-dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.textContent = browser.available ? browser.label : `${browser.label} (missing)`;

    btn.append(dot, text);
    btn.addEventListener('click', async () => {
      try {
        state.settings = await saveSettings({ preferredBrowser: browser.id });
        renderBrowsers();
        if (browser.available) {
          setStatus(`Preferred browser set to ${browser.label}.`, { ok: true });
        } else {
          setStatus(`${browser.label} is not installed here. Searches using it will offer the default browser fallback.`, { ok: false });
        }
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });

    els.browserPills.appendChild(btn);
  }
}

function renderCounts() {
  const pendingCount = state.tasks.filter((t) => !t.completed).length;
  els.navTaskCount.textContent = String(pendingCount);
  els.navNoteCount.textContent = String(state.notes.length);
  els.navLogCount.textContent = String(state.history.length);
  els.notesTotalTag.textContent = `${state.notes.length} saved`;
}

function renderTasks() {
  const nowMs = Date.now();
  const filtered = state.tasks.filter((task) => {
    if (state.taskFilter === 'pending') return !task.completed;
    if (state.taskFilter === 'done') return task.completed;
    return true;
  });

  els.tasksList.innerHTML = '';
  els.tasksEmpty.hidden = filtered.length > 0;
  if (filtered.length === 0) {
    els.tasksEmpty.textContent =
      state.tasks.length === 0
        ? 'No tasks on Today’s board yet. Add one above or say “Remind me to finish DBMS at 6:30 PM.”'
        : `No ${state.taskFilter} tasks right now.`;
  }

  for (const task of filtered) {
    const li = document.createElement('li');
    li.className = `item-row${task.completed ? ' is-done' : ''}`;

    const main = document.createElement('div');
    main.className = 'task-main';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-check';
    checkbox.checked = Boolean(task.completed);
    checkbox.setAttribute('aria-label', `Mark "${task.title}" complete`);
    checkbox.addEventListener('change', async () => {
      try {
        const result = await completeTask(task.id);
        state.tasks = result.tasks;
        renderTasks();
        renderCounts();
        const label = result.task.completed ? 'Completed' : 'Reopened';
        setStatus(`${label} task: "${result.task.title}".`, { ok: true });
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });

    const content = document.createElement('div');
    content.className = 'item-content';

    const titleEl = document.createElement('div');
    titleEl.className = 'item-title';
    titleEl.textContent = task.title;

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const dueBadge = document.createElement('span');
    dueBadge.className = 'due-badge';
    if (task.dueAt) {
      const dueMs = new Date(task.dueAt).getTime();
      const isDue = !task.completed && dueMs <= nowMs;
      if (isDue) dueBadge.classList.add('is-due');
      dueBadge.textContent = isDue ? `Due (${formatDueTime(task.dueAt)})` : `Due ${formatDueTime(task.dueAt)}`;
    } else {
      dueBadge.textContent = 'Today';
    }
    meta.appendChild(dueBadge);

    content.append(titleEl, meta);
    main.append(checkbox, content);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'delete-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      try {
        state.tasks = await deleteTask(task.id);
        renderTasks();
        renderCounts();
        setStatus(`Deleted task "${task.title}".`, { ok: true });
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });

    li.append(main, delBtn);
    els.tasksList.appendChild(li);
  }
}

function renderNotes() {
  els.notesList.innerHTML = '';
  els.notesEmpty.hidden = state.notes.length > 0;

  for (const note of state.notes) {
    const li = document.createElement('li');
    li.className = 'item-row';

    const content = document.createElement('div');
    content.className = 'item-content';

    const body = document.createElement('p');
    body.className = 'note-body';
    body.textContent = note.text;

    const meta = document.createElement('div');
    meta.className = 'item-meta';
    const stamp = new Date(note.createdAt).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
    meta.textContent = `Saved ${stamp}`;

    content.append(body, meta);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'delete-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      try {
        state.notes = await deleteNote(note.id);
        renderNotes();
        renderCounts();
        setStatus('Deleted note.', { ok: true });
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });

    li.append(content, delBtn);
    els.notesList.appendChild(li);
  }
}

function renderHistory() {
  els.historyList.innerHTML = '';
  els.historyEmpty.hidden = state.history.length > 0;

  for (const entry of state.history) {
    const li = document.createElement('li');
    li.className = 'history-row';

    const badge = document.createElement('span');
    badge.className = `log-badge ${entry.status === 'ok' ? 'is-ok' : 'is-error'}`;
    badge.textContent = entry.status === 'ok' ? 'OK' : 'ERR';

    const detail = document.createElement('div');
    detail.className = 'log-detail';

    const cmd = document.createElement('div');
    cmd.className = 'log-cmd';
    cmd.textContent = entry.command;

    const msg = document.createElement('div');
    msg.className = 'log-msg';
    msg.textContent = `${entry.intent} — ${entry.message}`;

    detail.append(cmd, msg);

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date(entry.timestamp).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit'
    });

    li.append(badge, detail, time);
    els.historyList.appendChild(li);
  }
}

function applyView(view) {
  state.activeView = view;
  for (const tab of els.navTabs) {
    tab.classList.toggle('is-active', tab.dataset.view === view);
  }
  els.workspaceGrid.classList.toggle('single-focus', view !== 'desk');
  els.tasksPanel.hidden = view !== 'desk' && view !== 'tasks';
  els.notesPanel.hidden = view !== 'desk' && view !== 'notes';
  els.historyPanel.hidden = view !== 'desk' && view !== 'history';
}

async function runTextCommand(rawText) {
  const clean = String(rawText || '').trim();
  els.lastTranscript.textContent = clean || '—';

  try {
    const intent = parseCommand(clean, {
      now: new Date(),
      preferredBrowser: state.settings.preferredBrowser
    });

    const outcome = await executeCommand(intent, {
      openBrowserSearch,
      saveNote,
      createReminder,
      listTasks: async () => listTasks()
    });

    if (outcome.notes) {
      state.notes = outcome.notes;
      renderNotes();
    }
    if (outcome.tasks) {
      state.tasks = outcome.tasks;
      renderTasks();
    }
    if (outcome.openHelp) {
      els.helpCard.hidden = false;
      els.helpToggle.setAttribute('aria-expanded', 'true');
    }
    if (outcome.focusView) {
      applyView(outcome.focusView);
    }

    setStatus(outcome.message, {
      ok: outcome.ok,
      fallbackSearch: outcome.fallbackSearch || null
    });

    if (clean) {
      state.history = await updateCommandHistory({
        command: clean,
        intent: outcome.intent,
        status: outcome.ok ? 'ok' : 'error',
        message: outcome.message
      });
      renderHistory();
    }
    renderCounts();

    if (outcome.ok && outcome.speakText) {
      speakIfEnabled(outcome.speakText);
    }
  } catch (err) {
    setStatus(err?.message || 'Could not execute command.', { ok: false });
  }
}

async function handleMicClick() {
  if (state.listeningSession) {
    state.listeningSession.stop();
    state.listeningSession = null;
    setMode('ready');
    return;
  }

  if (window.deskmateAPI?.checkMicPermission) {
    try {
      const perm = await window.deskmateAPI.checkMicPermission();
      if (perm.status === 'denied' || perm.status === 'restricted') {
        setStatus('Microphone permission is denied in macOS System Settings. Enable it or use typed commands below.', { ok: false });
        els.commandInput.focus();
        return;
      }
    } catch {}
  }

  state.listeningSession = startListening({
    onListeningChange: (listening) => {
      if (listening) {
        setMode('listening');
        els.lastTranscript.textContent = 'Listening for one command...';
      } else {
        state.listeningSession = null;
      }
    },
    onInterim: (interim) => {
      els.lastTranscript.textContent = `${interim}...`;
    },
    onTranscript: async (transcript) => {
      state.listeningSession = null;
      els.commandInput.value = transcript;
      await runTextCommand(transcript);
    },
    onError: (err) => {
      state.listeningSession = null;
      setStatus(err.message, { ok: false });
      els.commandInput.focus();
    }
  });
}

async function checkDueReminders() {
  const nowMs = Date.now();
  let changed = false;

  for (const task of state.tasks) {
    if (task.completed || task.reminded || !task.dueAt) continue;
    const dueMs = new Date(task.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) continue;

    if (dueMs < state.sessionStartMs - 60000) {
      continue;
    }

    task.reminded = true;
    changed = true;
    if (window.deskmateAPI?.markTaskReminded) {
      await window.deskmateAPI.markTaskReminded(task.id);
    }
    const alertText = `Reminder due: ${task.title}`;
    setStatus(alertText, { ok: true });
    if (window.deskmateAPI?.showNotification) {
      await window.deskmateAPI.showNotification({
        title: 'DeskMate Reminder',
        body: task.title
      });
    }
    speakIfEnabled(`Reminder: ${task.title}`);
  }

  if (changed) {
    renderTasks();
  }
}

function bindEvents() {
  for (const tab of els.navTabs) {
    tab.addEventListener('click', () => applyView(tab.dataset.view));
  }

  els.spokenToggle.addEventListener('click', async () => {
    try {
      const next = !state.settings.spokenReplies;
      state.settings = await saveSettings({ spokenReplies: next });
      renderSettings();
      if (!next && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      setStatus(`Spoken replies turned ${next ? 'ON' : 'OFF'}.`, { ok: true });
      if (next) speakIfEnabled('Spoken replies enabled.');
    } catch (err) {
      setStatus(err.message, { ok: false });
    }
  });

  els.helpToggle.addEventListener('click', () => {
    const nextHidden = !els.helpCard.hidden;
    els.helpCard.hidden = nextHidden;
    els.helpToggle.setAttribute('aria-expanded', String(!nextHidden));
  });

  els.helpClose.addEventListener('click', () => {
    els.helpCard.hidden = true;
    els.helpToggle.setAttribute('aria-expanded', 'false');
  });

  els.micButton.addEventListener('click', handleMicClick);

  els.commandForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = els.commandInput.value;
    els.commandInput.value = '';
    await runTextCommand(text);
  });

  els.fallbackBrowserBtn.addEventListener('click', async () => {
    if (!state.fallbackSearch) return;
    const req = state.fallbackSearch;
    const result = await openBrowserSearch({
      browser: 'default',
      site: req.site,
      query: req.query
    });
    if (result.ok) {
      const msg = `Opened ${req.site === 'youtube' ? 'YouTube' : 'web'} search for "${req.query}" in Default Browser.`;
      setStatus(msg, { ok: true });
      speakIfEnabled(msg);
    } else {
      setStatus(result.error, { ok: false });
    }
  });

  els.exampleChips.addEventListener('click', async (event) => {
    const btn = event.target.closest('.chip-btn');
    if (!btn) return;
    const cmd = btn.dataset.cmd || '';
    els.commandInput.value = cmd;
    await runTextCommand(cmd);
    els.commandInput.value = '';
  });

  for (const btn of els.filterBtns) {
    btn.addEventListener('click', () => {
      state.taskFilter = btn.dataset.filter;
      for (const item of els.filterBtns) {
        item.classList.toggle('is-active', item === btn);
      }
      renderTasks();
    });
  }

  els.taskForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = els.taskTitleInput.value.trim();
    const rawTime = els.taskTimeInput.value.trim();
    if (!title) return;

    let dueAt = null;
    if (rawTime) {
      dueAt = parseDueTime(rawTime, new Date());
      if (!dueAt) {
        setStatus(`Could not parse time "${rawTime}". Use formats like "6:30 PM", "18:30", or "in 15 min".`, { ok: false });
        els.taskTimeInput.focus();
        return;
      }
    }

    try {
      const result = await createReminder({ title, dueAt });
      state.tasks = result.tasks;
      els.taskTitleInput.value = '';
      els.taskTimeInput.value = '';
      renderTasks();
      renderCounts();
      const when = dueAt ? ` for ${formatDueTime(dueAt)}` : '';
      const msg = `Added task "${result.task.title}"${when}.`;
      setStatus(msg, { ok: true });
      speakIfEnabled(msg);
    } catch (err) {
      setStatus(err.message, { ok: false });
    }
  });

  els.noteForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = els.noteInput.value.trim();
    if (!text) return;
    try {
      const result = await saveNote({ text });
      state.notes = result.notes;
      els.noteInput.value = '';
      renderNotes();
      renderCounts();
      const msg = 'Note saved locally.';
      setStatus(msg, { ok: true });
      speakIfEnabled(msg);
    } catch (err) {
      setStatus(err.message, { ok: false });
    }
  });

  els.clearHistoryBtn.addEventListener('click', async () => {
    if (!window.deskmateAPI?.clearHistory) return;
    state.history = await window.deskmateAPI.clearHistory();
    renderHistory();
    renderCounts();
    setStatus('Command log cleared.', { ok: true });
  });
}

async function init() {
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(checkDueReminders, 5000);

  bindEvents();

  if (window.deskmateAPI) {
    const [loaded, browsers] = await Promise.all([
      window.deskmateAPI.loadState(),
      getAvailableBrowsers()
    ]);
    state.notes = loaded.notes || [];
    state.tasks = loaded.tasks || [];
    state.history = loaded.history || [];
    state.settings = loaded.settings || state.settings;
    state.browsers = browsers;
  } else {
    state.browsers = await getAvailableBrowsers();
  }

  renderSettings();
  renderBrowsers();
  renderTasks();
  renderNotes();
  renderHistory();
  renderCounts();
  applyView('desk');
}

init();
