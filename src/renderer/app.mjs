import {
  parseCommand,
  validateIntent,
  startListening,
  speakResponse,
  speakAndWait,
  getSpeechVoiceCapabilities,
  playListeningCue,
  createWakeWordController,
  proposeIntentWithLLM,
  executeCommand,
  openBrowserSearch,
  openApp,
  controlMedia,
  getAvailableBrowsers,
  getAvailableApps,
  saveNote,
  deleteNote,
  clearNotes,
  createReminder,
  listTasks,
  completeTask,
  setTaskCloudSync,
  deleteTask,
  saveSettings,
  updateCommandHistory,
  clearHistory,
  syncCloudReminders,
  getCloudStatus,
  parseDueTime,
  formatDueTime,
  formatClockIST
} from './assistant.mjs';

const state = {
  notes: [],
  tasks: [],
  history: [],
  browsers: [],
  apps: [],
  system: { platform: 'darwin', trayActive: true, loginSupported: true, openAtLogin: false },
  cloudStatus: { configured: false, status: 'unavailable', message: 'Cloud fallback unavailable (not configured).' },
  settings: {
    spokenReplies: true,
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
  },
  activeView: 'desk',
  taskFilter: 'all',
  listeningSession: null,
  fallbackSearch: null,
  pendingConfirmation: null,
  dueHighlightIds: new Set(),
  wakePaused: false,
  sessionStartMs: Date.now()
};

const els = {
  liveClock: document.getElementById('live-clock'),
  liveDate: document.getElementById('live-date'),
  platformTag: document.getElementById('platform-tag'),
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
  wakeToggle: document.getElementById('wake-toggle'),
  wakeStateLabel: document.getElementById('wake-state-label'),
  wakePauseBtn: document.getElementById('wake-pause-btn'),
  muteToggle: document.getElementById('mute-toggle'),
  muteStateLabel: document.getElementById('mute-state-label'),
  testWakeBtn: document.getElementById('test-wake-btn'),
  wakeStatusText: document.getElementById('wake-status-text'),
  micLevelFill: document.getElementById('mic-level-fill'),
  micButton: document.getElementById('mic-button'),
  micLabel: document.getElementById('mic-label'),
  lastTranscript: document.getElementById('last-transcript'),
  statusBanner: document.getElementById('status-banner'),
  statusMessage: document.getElementById('status-message'),
  confirmActionBtn: document.getElementById('confirm-action-btn'),
  cancelActionBtn: document.getElementById('cancel-action-btn'),
  fallbackBrowserBtn: document.getElementById('fallback-browser-btn'),
  commandForm: document.getElementById('command-form'),
  commandInput: document.getElementById('command-input'),
  speechLangSelect: document.getElementById('speech-lang-select'),
  browserPills: document.getElementById('browser-pills'),
  exampleChips: document.getElementById('example-chips'),
  tasksPanel: document.getElementById('tasks-panel'),
  tasksPanelTitle: document.getElementById('tasks-panel-title'),
  cloudInlineStatus: document.getElementById('cloud-inline-status'),
  taskFilterGroup: document.getElementById('task-filter-group'),
  notesPanel: document.getElementById('notes-panel'),
  historyPanel: document.getElementById('history-panel'),
  setupPanel: document.getElementById('setup-panel'),
  setupOsTag: document.getElementById('setup-os-tag'),
  loginToggle: document.getElementById('login-toggle'),
  loginStateLabel: document.getElementById('login-state-label'),
  loginStatusHint: document.getElementById('login-status-hint'),
  hindiVoiceStatus: document.getElementById('hindi-voice-status'),
  trayBadge: document.getElementById('tray-badge'),
  cloudSetupStatus: document.getElementById('cloud-setup-status'),
  cloudForm: document.getElementById('cloud-form'),
  cloudToggle: document.getElementById('cloud-toggle'),
  cloudStateLabel: document.getElementById('cloud-state-label'),
  cloudEndpointInput: document.getElementById('cloud-endpoint-input'),
  cloudTokenInput: document.getElementById('cloud-token-input'),
  cloudEmailInput: document.getElementById('cloud-email-input'),
  cloudWaInput: document.getElementById('cloud-wa-input'),
  cloudWaOptin: document.getElementById('cloud-wa-optin'),
  cloudSyncBtn: document.getElementById('cloud-sync-btn'),
  llmForm: document.getElementById('llm-form'),
  llmToggle: document.getElementById('llm-toggle'),
  llmStateLabel: document.getElementById('llm-state-label'),
  llmEndpointInput: document.getElementById('llm-endpoint-input'),
  llmModelInput: document.getElementById('llm-model-input'),
  appsGrid: document.getElementById('apps-grid'),
  filterBtns: Array.from(document.querySelectorAll('.filter-btn')),
  taskForm: document.getElementById('task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskTimeInput: document.getElementById('task-time-input'),
  taskCloudInput: document.getElementById('task-cloud-input'),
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

const wakeController = createWakeWordController({
  onWakeDetected: async ({ trailingCommand }) => {
    await triggerWakeActivation(trailingCommand);
  },
  onStateChange: ({ status, detail }) => {
    els.wakeStatusText.textContent = detail;
    if (!state.listeningSession && !els.consoleModePill.classList.contains('is-error')) {
      if (status === 'listening-wake') setMode('wake');
      else if (status === 'off' || status === 'paused' || status === 'muted') setMode('ready');
    }
    renderWakeControls();
  },
  onLevel: (level) => {
    els.micLevelFill.style.width = `${Math.round(level * 100)}%`;
  },
  onError: async (err) => {
    state.settings = await saveSettings({ handsFreeWake: false });
    renderWakeControls();
    setStatus(err.message, { ok: false });
  }
});

function updateClock() {
  const ist = formatClockIST(new Date());
  els.liveClock.textContent = ist.time;
  els.liveDate.textContent = `${ist.date} IST`;
}

function setMode(mode) {
  els.consoleModePill.classList.remove('is-listening', 'is-error', 'is-speaking', 'is-wake');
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

  if (mode === 'wake') {
    els.consoleModePill.textContent = 'WAKE ARMED';
    els.consoleModePill.classList.add('is-wake');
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

function setStatus(message, { ok = true, fallbackSearch = null, pendingConfirmation = null } = {}) {
  els.statusMessage.textContent = message;
  els.statusBanner.classList.toggle('is-ok', ok);
  els.statusBanner.classList.toggle('is-error', !ok);
  state.fallbackSearch = fallbackSearch;
  state.pendingConfirmation = pendingConfirmation;
  els.fallbackBrowserBtn.hidden = !fallbackSearch;
  els.confirmActionBtn.hidden = !pendingConfirmation;
  els.cancelActionBtn.hidden = !pendingConfirmation;

  if (!ok) setMode('error');
  else if (wakeController.getState().status === 'listening-wake') setMode('wake');
  else setMode('ready');
}

function speakIfEnabled(text, lang = 'auto') {
  if (!state.settings.spokenReplies || state.settings.micMuted || !text) return;
  const result = speakResponse(text, {
    enabled: state.settings.spokenReplies,
    muted: state.settings.micMuted,
    lang,
    onStart: () => {
      if (!state.listeningSession && !els.consoleModePill.classList.contains('is-error')) {
        setMode('speaking');
      }
    },
    onEnd: () => {
      if (!state.listeningSession && els.consoleModePill.classList.contains('is-speaking')) {
        setMode(wakeController.getState().status === 'listening-wake' ? 'wake' : 'ready');
      }
    }
  });
  if (result.fallbackReason) {
    els.hindiVoiceStatus.textContent = result.fallbackReason;
  }
}

function renderVoiceCapabilities() {
  const caps = getSpeechVoiceCapabilities();
  if (!caps.available) {
    els.hindiVoiceStatus.textContent = 'Speech synthesis is unavailable in this runtime.';
    return;
  }
  els.hindiVoiceStatus.textContent = caps.hindiVoiceAvailable
    ? `Hindi system voice ready: ${caps.hindiVoiceName}.`
    : 'No Hindi system voice installed; Hindi replies fall back to default voice.';
}

function renderSettings() {
  const spokenOn = Boolean(state.settings.spokenReplies);
  els.spokenToggle.classList.toggle('is-on', spokenOn);
  els.spokenToggle.setAttribute('aria-checked', String(spokenOn));
  els.spokenState.textContent = spokenOn ? 'ON' : 'OFF';

  els.speechLangSelect.value = state.settings.speechLang || 'auto';

  const loginOn = Boolean(state.settings.startOnLogin);
  els.loginToggle.classList.toggle('is-on', loginOn);
  els.loginToggle.setAttribute('aria-checked', String(loginOn));
  els.loginStateLabel.textContent = loginOn ? 'ON' : 'OFF';
  els.loginToggle.disabled = !state.system.loginSupported;
  if (!state.system.loginSupported) {
    els.loginStatusHint.textContent = 'Start with computer is not supported on this OS.';
  }

  const cloudOn = Boolean(state.settings.cloudEnabled);
  els.cloudToggle.classList.toggle('is-on', cloudOn);
  els.cloudToggle.setAttribute('aria-checked', String(cloudOn));
  els.cloudStateLabel.textContent = cloudOn ? 'ON' : 'OFF';
  els.cloudEndpointInput.value = state.settings.cloudEndpoint || '';
  els.cloudTokenInput.value = state.settings.cloudToken || '';
  els.cloudEmailInput.value = state.settings.cloudEmail || '';
  els.cloudWaInput.value = state.settings.cloudWhatsapp || '';
  els.cloudWaOptin.checked = Boolean(state.settings.cloudWhatsappOptIn);

  els.cloudInlineStatus.textContent = state.cloudStatus.configured ? 'Configured' : 'Unavailable';
  els.cloudSetupStatus.textContent = state.cloudStatus.configured
    ? `Cloud sync ready (${state.cloudStatus.endpoint}). Only tasks you mark as Cloud will sync.`
    : state.cloudStatus.message;

  const llmOn = Boolean(state.settings.llmEnabled);
  els.llmToggle.classList.toggle('is-on', llmOn);
  els.llmToggle.setAttribute('aria-checked', String(llmOn));
  els.llmStateLabel.textContent = llmOn ? 'ON' : 'OFF';
  els.llmEndpointInput.value = state.settings.llmEndpoint || '';
  els.llmModelInput.value = state.settings.llmModel || '';
}

function renderWakeControls() {
  const wakeOn = Boolean(state.settings.handsFreeWake);
  const muted = Boolean(state.settings.micMuted);
  els.wakeToggle.classList.toggle('is-on', wakeOn && !state.wakePaused && !muted);
  els.wakeToggle.setAttribute('aria-checked', String(wakeOn));
  els.wakeStateLabel.textContent = wakeOn ? (state.wakePaused ? 'PAUSED' : 'ON') : 'OFF';

  els.wakePauseBtn.hidden = !wakeOn;
  els.wakePauseBtn.textContent = state.wakePaused ? 'Resume Wake' : 'Pause Wake';

  els.muteToggle.classList.toggle('is-alert', muted);
  els.muteToggle.classList.toggle('is-on', !muted);
  els.muteToggle.setAttribute('aria-checked', String(muted));
  els.muteStateLabel.textContent = muted ? 'Mic Muted' : 'Mic Live';
}

function renderBrowsers() {
  els.browserPills.innerHTML = '';
  for (const browser of state.browsers) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'browser-pill';
    btn.classList.add(browser.available ? 'is-available' : 'is-unavailable');
    if (state.settings.preferredBrowser === browser.id) btn.classList.add('is-selected');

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
        if (browser.available) setStatus(`Preferred browser set to ${browser.label}.`, { ok: true });
        else setStatus(`${browser.label} is not installed here. Searches using it offer Default Browser fallback.`, { ok: false });
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });
    els.browserPills.appendChild(btn);
  }
}

function renderApps() {
  els.appsGrid.innerHTML = '';
  for (const appInfo of state.apps) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `app-pill ${appInfo.available ? 'is-available' : 'is-unavailable'}`;
    const dot = document.createElement('span');
    dot.className = 'browser-dot';
    dot.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = appInfo.available ? appInfo.label : `${appInfo.label} (missing)`;
    btn.append(dot, label);
    btn.addEventListener('click', async () => {
      await runTextCommand(`Open ${appInfo.label}`);
    });
    els.appsGrid.appendChild(btn);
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
  const isDeskView = state.activeView === 'desk';
  const effectiveFilter = isDeskView ? 'pending' : state.taskFilter;
  els.tasksPanelTitle.textContent = isDeskView ? 'Today’s Pending Tasks' : 'All Tasks & Reminders';
  els.taskFilterGroup.hidden = isDeskView;

  const filtered = state.tasks.filter((task) => {
    if (effectiveFilter === 'pending') return !task.completed;
    if (effectiveFilter === 'done') return task.completed;
    return true;
  });

  els.tasksList.innerHTML = '';
  els.tasksEmpty.hidden = filtered.length > 0;
  if (filtered.length === 0) {
    els.tasksEmpty.textContent =
      state.tasks.length === 0
        ? 'No pending tasks today. Add one above or try “RiRI, DBMS revision shaam 6 baje yaad dila dena.”'
        : isDeskView
          ? 'All tasks are completed! Open the Tasks tab to review completed items.'
          : `No ${effectiveFilter} tasks right now.`;
  }

  for (const task of filtered) {
    const li = document.createElement('li');
    li.className = `item-row${task.completed ? ' is-done' : ''}${state.dueHighlightIds.has(task.id) ? ' is-due-flash' : ''}`;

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
        state.dueHighlightIds.delete(task.id);
        renderTasks();
        renderCounts();
        setStatus(`${result.task.completed ? 'Completed' : 'Reopened'} task: "${result.task.title}".`, { ok: true });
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
      dueBadge.textContent = isDue ? `Due (${formatDueTime(task.dueAt)} IST)` : `${formatDueTime(task.dueAt)} IST`;
    } else {
      dueBadge.textContent = 'Today (IST)';
    }
    meta.appendChild(dueBadge);

    const cloudBtn = document.createElement('button');
    cloudBtn.type = 'button';
    cloudBtn.className = `cloud-pill${task.cloudSync ? ' is-synced' : ''}`;
    if (task.cloudSentAt) {
      cloudBtn.textContent = 'Cloud Sent';
    } else if (task.cloudSync) {
      cloudBtn.textContent = state.cloudStatus.configured ? 'Cloud Synced' : 'Cloud (Unavailable)';
    } else {
      cloudBtn.textContent = 'Local Only';
    }
    cloudBtn.title = 'Toggle explicit cloud delivery opt-in for when PC is off';
    cloudBtn.addEventListener('click', async () => {
      try {
        const nextOptIn = !task.cloudSync;
        const result = await setTaskCloudSync(task.id, {
          cloudSync: nextOptIn,
          email: Boolean(state.settings.cloudEmail),
          whatsapp: Boolean(state.settings.cloudWhatsappOptIn && state.settings.cloudWhatsapp)
        });
        state.tasks = result.tasks;
        renderTasks();
        if (nextOptIn && !state.cloudStatus.configured) {
          setStatus('Marked task for cloud delivery, but cloud fallback is currently unavailable (configure in Setup).', { ok: false });
        } else {
          setStatus(nextOptIn ? `Enabled cloud reminder sync for "${task.title}".` : `Switched "${task.title}" to local-only.`, { ok: true });
        }
      } catch (err) {
        setStatus(err.message, { ok: false });
      }
    });
    meta.appendChild(cloudBtn);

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
    const stamp = new Date(note.createdAt).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
    meta.textContent = `Saved ${stamp} IST`;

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
    time.textContent = `${formatDueTime(entry.timestamp)} IST`;

    li.append(badge, detail, time);
    els.historyList.appendChild(li);
  }
}

function applyView(view) {
  state.activeView = view;
  for (const tab of els.navTabs) {
    tab.classList.toggle('is-active', tab.dataset.view === view);
  }
  els.tasksPanel.hidden = view !== 'desk' && view !== 'tasks';
  els.notesPanel.hidden = view !== 'notes';
  els.historyPanel.hidden = view !== 'history';
  els.setupPanel.hidden = view !== 'setup';
  renderTasks();
}

async function runIntent(intent, rawLabel, confirmed = false) {
  const outcome = await executeCommand(intent, {
    openBrowserSearch,
    openApp,
    controlMedia,
    saveNote,
    clearNotes,
    clearHistory,
    createReminder,
    completeTask,
    listTasks: async () => listTasks(),
    confirmed
  });

  if (outcome.pendingConfirmation) {
    setStatus(outcome.message, { ok: true, pendingConfirmation: outcome.confirmIntent });
    speakIfEnabled(outcome.message, outcome.replyLang);
    return;
  }

  if (outcome.notes !== undefined) {
    state.notes = outcome.notes;
    renderNotes();
  }
  if (outcome.tasks !== undefined) {
    state.tasks = outcome.tasks;
    renderTasks();
  }
  if (outcome.history !== undefined) {
    state.history = outcome.history;
    renderHistory();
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

  if (rawLabel && outcome.intent !== 'clear_history') {
    state.history = await updateCommandHistory({
      command: rawLabel,
      intent: outcome.intent,
      status: outcome.ok ? 'ok' : 'error',
      message: outcome.message
    });
    renderHistory();
  }
  renderCounts();

  if (outcome.ok && outcome.speakText) {
    speakIfEnabled(outcome.speakText, outcome.replyLang);
  }
}

async function runTextCommand(rawText) {
  const clean = String(rawText || '').trim();
  els.lastTranscript.textContent = clean || '—';

  try {
    let intent = parseCommand(clean, {
      now: new Date(),
      preferredBrowser: state.settings.preferredBrowser
    });

    if (intent.type === 'unsupported' && state.settings.llmEnabled && clean) {
      setStatus('Checking optional local LLM router...', { ok: true });
      const proposed = await proposeIntentWithLLM(clean, state.settings);
      if (proposed) {
        intent = validateIntent({ ...proposed, raw: clean });
      }
    }

    await runIntent(intent, clean, false);
  } catch (err) {
    setStatus(err?.message || 'Could not execute command.', { ok: false });
  }
}

async function captureSingleSpokenCommand() {
  if (state.settings.micMuted) {
    setStatus('Microphone is muted. Unmute it or type a command below.', { ok: false });
    els.commandInput.focus();
    return;
  }

  if (window.deskmateAPI?.checkMicPermission) {
    try {
      const perm = await window.deskmateAPI.checkMicPermission();
      if (perm.status === 'denied' || perm.status === 'restricted') {
        setStatus('Microphone permission is denied in OS Settings. Enable it or use typed commands below.', { ok: false });
        els.commandInput.focus();
        return;
      }
    } catch {}
  }

  await wakeController.pauseForCommand();
  state.listeningSession = startListening({
    muted: state.settings.micMuted,
    lang: state.settings.speechLang || 'auto',
    onLevel: (level) => {
      els.micLevelFill.style.width = `${Math.round(level * 100)}%`;
    },
    onListeningChange: (listening) => {
      if (listening) {
        setMode('listening');
        els.lastTranscript.textContent = 'Listening until natural pause...';
      } else {
        state.listeningSession = null;
      }
    },
    onTranscript: async (transcript) => {
      state.listeningSession = null;
      els.commandInput.value = transcript;
      await runTextCommand(transcript);
      await wakeController.resumeAfterCommand();
    },
    onError: async (err) => {
      state.listeningSession = null;
      setStatus(err.message, { ok: false });
      els.commandInput.focus();
      await wakeController.resumeAfterCommand();
    }
  });
}

async function triggerWakeActivation(trailingCommand = '') {
  if (state.settings.micMuted) {
    setStatus('Microphone is muted. Unmute before triggering voice.', { ok: false });
    return;
  }
  if (window.deskmateAPI?.showWindow) {
    await window.deskmateAPI.showWindow();
  }

  await playListeningCue({ muted: state.settings.micMuted });
  els.lastTranscript.textContent = 'Wake phrase “Hey RiRI” activated.';
  setStatus('Hmm, what’s on today?', { ok: true });

  await speakAndWait("Hmm, what's on today?", {
    enabled: state.settings.spokenReplies,
    muted: state.settings.micMuted,
    lang: 'en',
    onStart: () => setMode('speaking')
  });

  if (trailingCommand) {
    await runTextCommand(trailingCommand);
    await wakeController.resumeAfterCommand();
    return;
  }

  await captureSingleSpokenCommand();
}

async function handleMicClick() {
  if (state.listeningSession) {
    state.listeningSession.stop();
    state.listeningSession = null;
    setMode(wakeController.getState().status === 'listening-wake' ? 'wake' : 'ready');
    await wakeController.resumeAfterCommand();
    return;
  }
  await captureSingleSpokenCommand();
}

async function toggleSpokenReplies() {
  const next = !state.settings.spokenReplies;
  state.settings = await saveSettings({ spokenReplies: next });
  renderSettings();
  if (!next && window.speechSynthesis) window.speechSynthesis.cancel();
  setStatus(`Spoken replies turned ${next ? 'ON' : 'OFF'}.`, { ok: true });
  if (next) speakIfEnabled('Spoken replies enabled.', 'en');
}

async function toggleWakeListening() {
  const next = !state.settings.handsFreeWake;
  state.wakePaused = false;
  state.settings = await saveSettings({ handsFreeWake: next });
  renderWakeControls();
  await wakeController.setEnabled(next);
  if (next && wakeController.getState().status === 'listening-wake') {
    setStatus('Hands-free wake "Hey RiRI" is listening locally while awake.', { ok: true });
  } else if (!next) {
    setStatus('Hands-free wake listening turned OFF.', { ok: true });
  }
}

async function toggleMuteMic() {
  const next = !state.settings.micMuted;
  state.settings = await saveSettings({ micMuted: next });
  renderWakeControls();
  await wakeController.setMuted(next);
  if (next && state.listeningSession) {
    state.listeningSession.stop();
    state.listeningSession = null;
  }
  if (next && window.speechSynthesis) window.speechSynthesis.cancel();
  setStatus(next ? 'Microphone muted. Typed commands stay active.' : 'Microphone unmuted.', { ok: true });
}

async function checkDueReminders() {
  const nowMs = Date.now();
  let changed = false;

  for (const task of state.tasks) {
    if (task.completed || task.reminded || !task.dueAt) continue;
    const dueMs = new Date(task.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
    if (dueMs < state.sessionStartMs - 60000) continue;

    task.reminded = true;
    changed = true;
    state.dueHighlightIds.add(task.id);
    setTimeout(() => {
      state.dueHighlightIds.delete(task.id);
      renderTasks();
    }, 3000);

    if (window.deskmateAPI?.markTaskReminded) {
      await window.deskmateAPI.markTaskReminded(task.id);
    }
    const alertText = `Reminder due (${formatDueTime(task.dueAt)} IST): ${task.title}`;
    setStatus(alertText, { ok: true });
    if (window.deskmateAPI?.showNotification) {
      await window.deskmateAPI.showNotification({ title: 'DeskMate Reminder', body: task.title });
    }
    speakIfEnabled(`Reminder: ${task.title}`);
  }

  if (changed) renderTasks();
}

function bindEvents() {
  for (const tab of els.navTabs) {
    tab.addEventListener('click', () => applyView(tab.dataset.view));
  }

  els.spokenToggle.addEventListener('click', toggleSpokenReplies);
  els.wakeToggle.addEventListener('click', toggleWakeListening);
  els.muteToggle.addEventListener('click', toggleMuteMic);

  els.wakePauseBtn.addEventListener('click', async () => {
    state.wakePaused = !state.wakePaused;
    renderWakeControls();
    await wakeController.setPaused(state.wakePaused);
    setStatus(state.wakePaused ? 'Hands-free wake listening paused.' : 'Hands-free wake listening resumed.', { ok: true });
  });

  els.testWakeBtn.addEventListener('click', async () => {
    await triggerWakeActivation();
  });

  els.speechLangSelect.addEventListener('change', async () => {
    state.settings = await saveSettings({ speechLang: els.speechLangSelect.value });
    setStatus(`Speech input language set to ${els.speechLangSelect.value}.`, { ok: true });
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

  els.confirmActionBtn.addEventListener('click', async () => {
    if (!state.pendingConfirmation) return;
    const intent = state.pendingConfirmation;
    state.pendingConfirmation = null;
    await runIntent(intent, intent.raw || intent.type, true);
  });

  els.cancelActionBtn.addEventListener('click', () => {
    state.pendingConfirmation = null;
    setStatus('Action cancelled.', { ok: true });
  });

  els.fallbackBrowserBtn.addEventListener('click', async () => {
    if (!state.fallbackSearch) return;
    const req = state.fallbackSearch;
    const result = await openBrowserSearch({ browser: 'default', site: req.site, query: req.query });
    if (result.ok) {
      const msg = `Opened ${req.site === 'youtube' ? 'YouTube' : 'web'} search for "${req.query}" in Default Browser.`;
      setStatus(msg, { ok: true });
      speakIfEnabled(msg, 'en');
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
      for (const item of els.filterBtns) item.classList.toggle('is-active', item === btn);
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
        setStatus(`Could not parse time "${rawTime}". Try "shaam 6 baje", "6:30 PM", or "in 15 min".`, { ok: false });
        els.taskTimeInput.focus();
        return;
      }
    }

    const cloudSync = Boolean(els.taskCloudInput.checked);
    try {
      const result = await createReminder({
        title,
        dueAt,
        cloudSync,
        cloudChannels: {
          email: Boolean(state.settings.cloudEmail),
          whatsapp: Boolean(state.settings.cloudWhatsappOptIn && state.settings.cloudWhatsapp)
        }
      });
      state.tasks = result.tasks;
      els.taskTitleInput.value = '';
      els.taskTimeInput.value = '';
      els.taskCloudInput.checked = false;
      renderTasks();
      renderCounts();
      const when = dueAt ? ` for ${formatDueTime(dueAt)} IST` : '';
      const cloudNote = cloudSync && !state.cloudStatus.configured ? ' (Cloud unavailable; saved locally)' : '';
      const msg = `Added task "${result.task.title}"${when}${cloudNote}.`;
      setStatus(msg, { ok: true });
      speakIfEnabled(msg, 'en');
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
      speakIfEnabled(msg, 'en');
    } catch (err) {
      setStatus(err.message, { ok: false });
    }
  });

  els.clearHistoryBtn.addEventListener('click', async () => {
    if (!window.deskmateAPI?.clearHistory) return;
    state.history = await clearHistory();
    renderHistory();
    renderCounts();
    setStatus('Command log cleared.', { ok: true });
  });

  els.loginToggle.addEventListener('click', async () => {
    if (!window.deskmateAPI?.setStartOnLogin) return;
    const res = await window.deskmateAPI.setStartOnLogin(!state.settings.startOnLogin);
    state.settings = res.settings;
    renderSettings();
    setStatus(
      res.supported
        ? `Start with computer ${res.enabled ? 'enabled (launches to tray)' : 'disabled'}.`
        : 'Start with computer is not supported on this OS.',
      { ok: res.supported }
    );
  });

  els.cloudToggle.addEventListener('click', async () => {
    state.settings = await saveSettings({ cloudEnabled: !state.settings.cloudEnabled });
    state.cloudStatus = await getCloudStatus();
    renderSettings();
    renderTasks();
    setStatus(
      state.cloudStatus.configured
        ? 'Cloud reminder sync enabled.'
        : state.cloudStatus.message,
      { ok: true }
    );
  });

  els.cloudForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    state.settings = await saveSettings({
      cloudEndpoint: els.cloudEndpointInput.value,
      cloudToken: els.cloudTokenInput.value,
      cloudEmail: els.cloudEmailInput.value,
      cloudWhatsapp: els.cloudWaInput.value,
      cloudWhatsappOptIn: els.cloudWaOptin.checked
    });
    state.cloudStatus = await getCloudStatus();
    renderSettings();
    renderTasks();
    setStatus(
      state.cloudStatus.configured
        ? 'Saved cloud reminder settings.'
        : 'Saved settings. Cloud fallback stays unavailable until enabled with a valid endpoint.',
      { ok: true }
    );
  });

  els.cloudSyncBtn.addEventListener('click', async () => {
    const res = await syncCloudReminders();
    if (res.tasks) {
      state.tasks = res.tasks;
      renderTasks();
      renderCounts();
    }
    setStatus(res.message, { ok: res.ok });
  });

  els.llmToggle.addEventListener('click', async () => {
    state.settings = await saveSettings({ llmEnabled: !state.settings.llmEnabled });
    renderSettings();
    setStatus(`Optional local LLM fallback ${state.settings.llmEnabled ? 'enabled' : 'disabled'}.`, { ok: true });
  });

  els.llmForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    state.settings = await saveSettings({
      llmEndpoint: els.llmEndpointInput.value,
      llmModel: els.llmModelInput.value
    });
    renderSettings();
    setStatus('Saved optional LLM endpoint settings.', { ok: true });
  });

  if (window.deskmateAPI?.onTrayAction) {
    window.deskmateAPI.onTrayAction(async (action) => {
      if (action?.type === 'toggle-wake') await toggleWakeListening();
      if (action?.type === 'toggle-mute') await toggleMuteMic();
      if (action?.type === 'toggle-spoken') await toggleSpokenReplies();
      if (action?.type === 'sync-settings' && action.settings) {
        state.settings = action.settings;
        renderSettings();
        renderWakeControls();
      }
    });
  }

  if (window.deskmateAPI?.onPowerEvent) {
    window.deskmateAPI.onPowerEvent(async ({ status }) => {
      if (status === 'suspend') await wakeController.setSleeping(true);
      if (status === 'resume') await wakeController.setSleeping(false);
    });
  }
}

async function init() {
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(checkDueReminders, 5000);

  bindEvents();

  if (window.deskmateAPI) {
    const [loaded, browsers, apps, sys, cloud] = await Promise.all([
      window.deskmateAPI.loadState(),
      getAvailableBrowsers(),
      getAvailableApps(),
      window.deskmateAPI.getSystemStatus(),
      getCloudStatus()
    ]);
    state.notes = loaded.notes || [];
    state.tasks = loaded.tasks || [];
    state.history = loaded.history || [];
    state.settings = { ...state.settings, ...(loaded.settings || {}) };
    state.browsers = browsers;
    state.apps = apps;
    state.system = sys;
    state.cloudStatus = cloud;
  } else {
    state.browsers = await getAvailableBrowsers();
  }

  const osLabels = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
  const osLabel = osLabels[state.system.platform] || state.system.platform;
  els.platformTag.textContent = `${osLabel.toUpperCase()} CONSOLE // NO AUDIO SAVED`;
  els.setupOsTag.textContent = osLabel;
  els.trayBadge.textContent = state.system.trayActive ? 'TRAY ON' : 'TRAY OFF';

  renderVoiceCapabilities();
  if (typeof window !== 'undefined' && window.speechSynthesis && 'onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = renderVoiceCapabilities;
  }

  renderSettings();
  renderWakeControls();
  renderBrowsers();
  renderApps();
  renderTasks();
  renderNotes();
  renderHistory();
  renderCounts();
  applyView('desk');

  if (state.settings.micMuted) await wakeController.setMuted(true);
  if (state.settings.handsFreeWake) await wakeController.setEnabled(true);
  else if (window.deskmateAPI?.getSpeechStatus) {
    const speechInfo = await window.deskmateAPI.getSpeechStatus();
    els.wakeStatusText.textContent = speechInfo.message;
  }
}

init();
