import {
  parseCommand,
  validateIntent,
  startListening,
  speakResponse,
  speakAndWait,
  stopAllSpeech,
  getSpeechVoiceCapabilities,
  listSelectableVoices,
  playListeningCue,
  playDeactivationCue,
  createWakeWordController,
  isStopConversationPhrase,
  proposeIntentWithLLM,
  detectLocalOllama,
  validateLlmEndpoint,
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
  dismissTaskReminder,
  snoozeTask,
  saveSettings,
  updateCommandHistory,
  clearHistory,
  syncCloudReminders,
  getCloudStatus,
  getLocalLlmStatus,
  startLocalLlmDownload,
  cancelLocalLlmDownload,
  askLocalLlm,
  getPackStatuses,
  startPackDownload,
  cancelPackDownload,
  parseDueTime,
  formatDueTime,
  formatClockIST
} from './assistant.mjs';
import { renderTablerIcon } from './services/icons.mjs';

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
    soundCues: true,
    followUpTimeoutSec: 8,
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
  },
  llmApiKey: '',
  chatHistory: [],
  localLlmStatus: { state: 'missing', percent: 0, receivedBytes: 0, totalBytes: 1117320736, error: '' },
  packStatuses: {
    speech: { kind: 'speech', state: 'missing', percent: 0, receivedBytes: 0, totalBytes: 208201236, error: '' },
    tts: { kind: 'tts', state: 'missing', percent: 0, receivedBytes: 0, totalBytes: 134464356, error: '' }
  },
  activeView: 'desk',
  taskFilter: 'all',
  listeningSession: null,
  conversationActive: false,
  followUpTimer: null,
  activeDueTaskId: null,
  fallbackSearch: null,
  pendingConfirmation: null,
  dueHighlightIds: new Set(),
  wakePaused: false,
  powerSleeping: false,
  lastMicErrorMode: null,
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
  cuesToggle: document.getElementById('cues-toggle'),
  cuesState: document.getElementById('cues-state'),
  helpToggle: document.getElementById('help-toggle'),
  helpClose: document.getElementById('help-close'),
  helpModal: document.getElementById('help-modal'),
  deskMain: document.getElementById('desk-main'),
  consoleDeck: document.getElementById('console-deck'),
  conversationLog: document.getElementById('conversation-log'),
  convoEmpty: document.getElementById('convo-empty'),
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
  openAiSetupBtn: document.getElementById('open-ai-setup-btn'),
  stopConvoBtn: document.getElementById('stop-convo-btn'),
  dueCompleteBtn: document.getElementById('due-complete-btn'),
  dueSnoozeBtn: document.getElementById('due-snooze-btn'),
  dueDismissBtn: document.getElementById('due-dismiss-btn'),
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
  addReminderDeskBtn: document.getElementById('add-reminder-desk-btn'),
  openTasksBtn: document.getElementById('open-tasks-btn'),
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
  ttsVoiceSelect: document.getElementById('tts-voice-select'),
  ttsPreviewEn: document.getElementById('tts-preview-en'),
  ttsPreviewHi: document.getElementById('tts-preview-hi'),
  trayBadge: document.getElementById('tray-badge'),
  followUpTimeoutSelect: document.getElementById('followup-timeout-select'),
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
  llmStatusHint: document.getElementById('llm-status-hint'),
  llmForm: document.getElementById('llm-form'),
  llmToggle: document.getElementById('llm-toggle'),
  llmStateLabel: document.getElementById('llm-state-label'),
  llmEndpointInput: document.getElementById('llm-endpoint-input'),
  llmModelInput: document.getElementById('llm-model-input'),
  llmApiKeyInput: document.getElementById('llm-apikey-input'),
  llmDetectBtn: document.getElementById('llm-detect-btn'),
  localLlmStatus: document.getElementById('local-llm-status'),
  localLlmProgress: document.getElementById('local-llm-progress'),
  localLlmDownloadBtn: document.getElementById('local-llm-download-btn'),
  localLlmCancelBtn: document.getElementById('local-llm-cancel-btn'),
  localLlmRetryBtn: document.getElementById('local-llm-retry-btn'),
  speechPackStatus: document.getElementById('speech-pack-status'),
  speechPackProgress: document.getElementById('speech-pack-progress'),
  speechPackDownloadBtn: document.getElementById('speech-pack-download-btn'),
  speechPackCancelBtn: document.getElementById('speech-pack-cancel-btn'),
  speechPackRetryBtn: document.getElementById('speech-pack-retry-btn'),
  ttsPackStatus: document.getElementById('tts-pack-status'),
  ttsPackProgress: document.getElementById('tts-pack-progress'),
  ttsPackDownloadBtn: document.getElementById('tts-pack-download-btn'),
  ttsPackCancelBtn: document.getElementById('tts-pack-cancel-btn'),
  ttsPackRetryBtn: document.getElementById('tts-pack-retry-btn'),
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

function hydrateTablerIcons() {
  for (const holder of document.querySelectorAll('.btn-icon[data-tabler]')) {
    const size = Number(holder.dataset.size || 15);
    holder.innerHTML = renderTablerIcon(holder.dataset.tabler, size);
  }
}

const wakeController = createWakeWordController({
  onWakeDetected: async ({ trailingCommand }) => {
    await triggerWakeActivation(trailingCommand);
  },
  onStateChange: ({ status, detail }) => {
    els.wakeStatusText.textContent = detail;
    if (status === 'model-missing') {
      state.lastMicErrorMode = 'setup-required';
    } else if (status === 'mic-denied') {
      state.lastMicErrorMode = 'permission-error';
    } else if (status === 'unsupported') {
      state.lastMicErrorMode = /permission|denied/i.test(detail) ? 'permission-error' : 'unsupported';
    } else {
      state.lastMicErrorMode = null;
    }
    if (!state.listeningSession) {
      if (status === 'listening-wake') setMode('wake');
      else if (status === 'muted') setMode('muted');
      else if (status === 'model-missing') setMode('setup-required');
      else if (status === 'mic-denied') setMode('permission-error');
      else if (status === 'unsupported') setMode(state.lastMicErrorMode);
      else setMode(resolveIdleMode());
    }
    renderWakeControls();
  },
  onLevel: (level) => {
    updateMicMeter(level);
  },
  onError: async (err) => {
    state.settings = await saveSettings({ handsFreeWake: false });
    const missing = err?.code === 'MODELS_MISSING';
    state.lastMicErrorMode = missing
      ? 'setup-required'
      : err?.code === 'not-allowed'
        ? 'permission-error'
        : 'unsupported';
    renderWakeControls();
    setStatus(err.message, { ok: false, errorMode: state.lastMicErrorMode, showAiSetup: missing });
  }
});

function updateMicMeter(level) {
  const clamped = Math.max(0, Math.min(1, Number(level) || 0));
  els.micLevelFill.style.width = `${Math.round(clamped * 100)}%`;
  const bars = els.equalizer?.querySelectorAll('.eq-bar');
  if (!bars || !bars.length) return;
  if (clamped <= 0.01) {
    bars.forEach((bar) => {
      bar.style.removeProperty('--eq-scale');
    });
    return;
  }
  bars.forEach((bar, i) => {
    const wave = 0.35 + clamped * (0.65 + ((i % 3) * 0.2));
    bar.style.transform = `scaleY(${Math.min(1.6, wave).toFixed(2)})`;
  });
}

function updateClock() {
  const ist = formatClockIST(new Date());
  els.liveClock.textContent = ist.time;
  els.liveDate.textContent = `${ist.date} IST`;
}

function resolveIdleMode() {
  if (state.settings.micMuted) return 'muted';
  if (state.packStatuses?.speech?.state !== 'ready') return 'setup-required';
  if (state.lastMicErrorMode) return state.lastMicErrorMode;
  if (state.powerSleeping) return 'asleep';
  if (wakeController.getState().status === 'listening-wake') return 'wake';
  return 'asleep';
}

function setMode(mode) {
  els.consoleModePill.classList.remove(
    'is-listening',
    'is-error',
    'is-speaking',
    'is-wake',
    'is-asleep',
    'is-muted',
    'is-thinking',
    'is-setup'
  );
  els.equalizer.classList.remove('is-active', 'is-speaking');
  els.micButton.classList.remove('is-listening');
  els.micButton.setAttribute('aria-pressed', 'false');
  els.stopConvoBtn.hidden = !state.conversationActive;

  if (mode === 'setup-required') {
    els.consoleModePill.textContent = 'SETUP REQUIRED';
    els.consoleModePill.classList.add('is-setup');
    els.micLabel.textContent = 'Setup Models';
    return;
  }

  if (mode === 'thinking') {
    els.consoleModePill.textContent = 'THINKING';
    els.consoleModePill.classList.add('is-thinking');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  if (mode === 'listening') {
    els.consoleModePill.textContent = state.conversationActive ? 'FOLLOW-UP' : 'LISTENING';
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

  if (mode === 'muted') {
    els.consoleModePill.textContent = 'MUTED';
    els.consoleModePill.classList.add('is-muted');
    els.micLabel.textContent = 'Mic Muted';
    return;
  }

  if (mode === 'permission-error') {
    els.consoleModePill.textContent = 'MIC DENIED';
    els.consoleModePill.classList.add('is-error');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  if (mode === 'unsupported') {
    els.consoleModePill.textContent = 'UNSUPPORTED';
    els.consoleModePill.classList.add('is-error');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  if (mode === 'error') {
    els.consoleModePill.textContent = 'CHECK';
    els.consoleModePill.classList.add('is-error');
    els.micLabel.textContent = 'Push to Talk';
    return;
  }

  els.consoleModePill.textContent = 'ASLEEP';
  els.consoleModePill.classList.add('is-asleep');
  els.micLabel.textContent = 'Push to Talk';
}

function setStatus(
  message,
  { ok = true, fallbackSearch = null, pendingConfirmation = null, dueTaskId = null, showAiSetup = false, errorMode = 'error' } = {}
) {
  els.statusMessage.textContent = message;
  els.statusBanner.classList.toggle('is-ok', ok);
  els.statusBanner.classList.toggle('is-error', !ok);
  state.fallbackSearch = fallbackSearch;
  state.pendingConfirmation = pendingConfirmation;
  state.activeDueTaskId = dueTaskId;
  els.openAiSetupBtn.hidden = !showAiSetup;
  els.fallbackBrowserBtn.hidden = !fallbackSearch;
  els.confirmActionBtn.hidden = !pendingConfirmation;
  els.cancelActionBtn.hidden = !pendingConfirmation;
  els.dueCompleteBtn.hidden = !dueTaskId;
  els.dueSnoozeBtn.hidden = !dueTaskId;
  els.dueDismissBtn.hidden = !dueTaskId;
  els.stopConvoBtn.hidden = !state.conversationActive;

  if (!ok) setMode(errorMode);
  else setMode(resolveIdleMode());
}

function speakIfEnabled(text, lang = 'auto') {
  if (!state.settings.spokenReplies || state.settings.micMuted || !text) return;
  const offlinePiperReady = state.packStatuses?.tts?.state === 'ready';
  const result = speakResponse(text, {
    enabled: state.settings.spokenReplies,
    muted: state.settings.micMuted,
    lang,
    preferredVoice: state.settings.preferredVoice || 'auto',
    offlinePiperReady,
    onStart: () => {
      if (!state.listeningSession && !els.consoleModePill.classList.contains('is-error')) {
        setMode('speaking');
      }
    },
    onEnd: () => {
      if (!state.listeningSession && els.consoleModePill.classList.contains('is-speaking')) {
        setMode(resolveIdleMode());
      }
    }
  });
  if (result.fallbackReason) {
    els.hindiVoiceStatus.textContent = result.fallbackReason;
  }
}

function renderVoiceCapabilities() {
  const offlinePiperReady = state.packStatuses?.tts?.state === 'ready';
  const options = listSelectableVoices({ offlinePiperReady });
  const prevVal = state.settings.preferredVoice || 'auto';
  els.ttsVoiceSelect.innerHTML = '';
  for (const item of options) {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.label;
    els.ttsVoiceSelect.appendChild(opt);
  }
  els.ttsVoiceSelect.value = options.some((o) => o.value === prevVal) ? prevVal : 'auto';

  const caps = getSpeechVoiceCapabilities(undefined, {
    preferredVoice: els.ttsVoiceSelect.value,
    offlinePiperReady
  });
  if (!caps.available) {
    els.hindiVoiceStatus.textContent = 'Speech synthesis unavailable. Download the optional offline voice pack below.';
    return;
  }
  const enLabel = caps.englishVoiceName || 'Default';
  const hiLabel = caps.hindiVoiceAvailable ? caps.hindiVoiceName : 'Fallback (or optional Piper Hindi)';
  els.hindiVoiceStatus.textContent = `Active female defaults — EN: ${enLabel} | HI: ${hiLabel}`;
}

function renderSettings() {
  const spokenOn = Boolean(state.settings.spokenReplies);
  els.spokenToggle.classList.toggle('is-on', spokenOn);
  els.spokenToggle.setAttribute('aria-checked', String(spokenOn));
  els.spokenState.textContent = spokenOn ? 'ON' : 'OFF';

  const cuesOn = state.settings.soundCues !== false;
  els.cuesToggle.classList.toggle('is-on', cuesOn);
  els.cuesToggle.setAttribute('aria-checked', String(cuesOn));
  els.cuesState.textContent = cuesOn ? 'ON' : 'OFF';

  els.speechLangSelect.value = state.settings.speechLang || 'auto';
  els.followUpTimeoutSelect.value = String(state.settings.followUpTimeoutSec ?? 8);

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
    btn.disabled = !appInfo.available;
    btn.title = appInfo.available
      ? `Open ${appInfo.label}`
      : `${appInfo.label} was not detected on this device.`;
    const dot = document.createElement('span');
    dot.className = 'browser-dot';
    dot.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = appInfo.available ? appInfo.label : `${appInfo.label} (missing)`;
    btn.append(dot, label);
    btn.addEventListener('click', async () => {
      if (!appInfo.available) return;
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
  els.tasksPanelTitle.textContent = isDeskView ? 'Today’s Reminders' : 'All Tasks & Reminders';
  els.taskFilterGroup.hidden = isDeskView;
  els.openTasksBtn.hidden = !isDeskView;
  els.taskForm.hidden = isDeskView;

  const allFiltered = state.tasks.filter((task) => {
    if (effectiveFilter === 'pending') return !task.completed;
    if (effectiveFilter === 'done') return task.completed;
    return true;
  });
  els.addReminderDeskBtn.hidden = !isDeskView;
  const filtered = isDeskView ? allFiltered.slice(0, 6) : allFiltered;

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
    let isDue = false;
    if (task.dueAt) {
      const dueMs = new Date(task.dueAt).getTime();
      isDue = !task.completed && dueMs <= nowMs;
      if (isDue) dueBadge.classList.add('is-due');
      dueBadge.textContent = isDue
        ? `${task.dismissed ? 'Overdue (dismissed)' : 'Due'} (${formatDueTime(task.dueAt)} IST)`
        : `${formatDueTime(task.dueAt)} IST`;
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

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'row-actions';

    if (isDue) {
      const snoozeBtn = document.createElement('button');
      snoozeBtn.type = 'button';
      snoozeBtn.className = 'small-btn';
      snoozeBtn.innerHTML = `${renderTablerIcon('clock-pause', 13)}<span>Snooze 10m</span>`;
      snoozeBtn.addEventListener('click', async () => {
        try {
          const res = await snoozeTask(task.id, 10);
          state.tasks = res.tasks;
          state.dueHighlightIds.delete(task.id);
          renderTasks();
          renderCounts();
          setStatus(`Snoozed "${task.title}" for 10 minutes.`, { ok: true });
        } catch (err) {
          setStatus(err.message, { ok: false });
        }
      });
      actionsWrap.appendChild(snoozeBtn);

      if (!task.dismissed) {
        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'small-btn';
        dismissBtn.innerHTML = `${renderTablerIcon('x', 13)}<span>Dismiss</span>`;
        dismissBtn.addEventListener('click', async () => {
          try {
            const res = await dismissTaskReminder(task.id);
            state.tasks = res.tasks;
            state.dueHighlightIds.delete(task.id);
            renderTasks();
            setStatus(`Dismissed alert for "${task.title}".`, { ok: true });
          } catch (err) {
            setStatus(err.message, { ok: false });
          }
        });
        actionsWrap.appendChild(dismissBtn);
      }
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'delete-btn';
    delBtn.innerHTML = `${renderTablerIcon('trash', 13)}<span>Delete</span>`;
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
    actionsWrap.appendChild(delBtn);

    li.append(main, actionsWrap);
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

function appendConversationTurn(userText, assistantText) {
  if (!userText && !assistantText) return;
  if (els.convoEmpty) els.convoEmpty.hidden = true;
  const turns = [
    ...(userText ? [{ role: 'YOU', text: userText, assistant: false }] : []),
    ...(assistantText ? [{ role: 'DESKMATE', text: assistantText, assistant: true }] : [])
  ];
  for (const t of turns) {
    const li = document.createElement('li');
    li.className = 'convo-turn';
    const roleEl = document.createElement('span');
    roleEl.className = `convo-role${t.assistant ? ' is-assistant' : ''}`;
    roleEl.textContent = t.role;
    const bodyEl = document.createElement('span');
    bodyEl.className = 'convo-text';
    bodyEl.textContent = t.text;
    li.append(roleEl, bodyEl);
    els.conversationLog.appendChild(li);
  }
  while (els.conversationLog.children.length > 10) {
    els.conversationLog.removeChild(els.conversationLog.firstElementChild);
  }
  els.conversationLog.hidden = false;
  els.conversationLog.scrollTop = els.conversationLog.scrollHeight;
}

function applyView(view) {
  state.activeView = view;
  for (const tab of els.navTabs) {
    const active = tab.dataset.view === view;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-current', active ? 'page' : 'false');
  }
  els.deskMain.classList.toggle('is-desk-view', view === 'desk');
  els.consoleDeck.hidden = view !== 'desk';
  els.tasksPanel.hidden = view !== 'desk' && view !== 'tasks';
  els.notesPanel.hidden = view !== 'notes';
  els.historyPanel.hidden = view !== 'history';
  els.setupPanel.hidden = view !== 'setup';
  renderTasks();
}

async function speakReplyAndAwait(text, lang = 'auto') {
  if (!state.settings.spokenReplies || state.settings.micMuted || !text) return;
  const offlinePiperReady = state.packStatuses?.tts?.state === 'ready';
  await speakAndWait(text, {
    enabled: state.settings.spokenReplies,
    muted: state.settings.micMuted,
    lang,
    preferredVoice: state.settings.preferredVoice || 'auto',
    offlinePiperReady,
    onStart: () => {
      if (!state.listeningSession && !els.consoleModePill.classList.contains('is-error')) {
        setMode('speaking');
      }
    },
    onEnd: () => {
      if (!state.listeningSession && els.consoleModePill.classList.contains('is-speaking')) {
        setMode(resolveIdleMode());
      }
    }
  });
}

async function runIntent(intent, rawLabel, { confirmed = false, waitForSpeech = false } = {}) {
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
    if (waitForSpeech) await speakReplyAndAwait(outcome.message, outcome.replyLang);
    else speakIfEnabled(outcome.message, outcome.replyLang);
    return outcome;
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
    els.helpModal.hidden = false;
    els.helpToggle.setAttribute('aria-expanded', 'true');
  }
  if (outcome.focusView) {
    applyView(outcome.focusView);
  }

  setStatus(outcome.message, {
    ok: outcome.ok,
    fallbackSearch: outcome.fallbackSearch || null
  });

  if (rawLabel || outcome.message) {
    appendConversationTurn(rawLabel, outcome.message);
  }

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
    if (waitForSpeech) await speakReplyAndAwait(outcome.speakText, outcome.replyLang);
    else speakIfEnabled(outcome.speakText, outcome.replyLang);
  }
  return outcome;
}

function renderPackCard({ statusObj, statusEl, progressEl, downloadBtn, cancelBtn, retryBtn, downloadLabel, readyLabel, missingLabel, defaultTotalBytes }) {
  const st = statusObj || { state: 'missing', percent: 0, receivedBytes: 0, totalBytes: defaultTotalBytes };
  const isDownloading = st.state === 'downloading';
  const isReady = st.state === 'ready';
  const isRetry = st.state === 'error' || st.state === 'cancelled';

  downloadBtn.hidden = isDownloading || isRetry;
  downloadBtn.disabled = isReady || isDownloading;
  downloadBtn.textContent = isReady ? 'Configured' : downloadLabel;
  downloadBtn.classList.toggle('needs-setup-btn', !isReady && !isDownloading && !isRetry);
  cancelBtn.hidden = !isDownloading;
  retryBtn.hidden = !isRetry;
  retryBtn.classList.toggle('needs-setup-btn', isRetry);
  progressEl.hidden = !isDownloading;

  if (isDownloading) {
    progressEl.value = Number(st.percent || 0);
    const gotMb = Math.round((st.receivedBytes || 0) / 1048576);
    const totalMb = Math.round((st.totalBytes || defaultTotalBytes) / 1048576);
    statusEl.textContent = `Downloading: ${gotMb} / ${totalMb} MiB (${st.percent || 0}%)...`;
    return;
  }
  if (isReady) {
    statusEl.textContent = readyLabel;
    return;
  }
  if (st.state === 'cancelled') {
    statusEl.textContent = 'Download cancelled. Retry anytime to install.';
    return;
  }
  if (st.state === 'error') {
    statusEl.textContent = `Download error: ${st.error || 'Could not download model.'}`;
    return;
  }
  statusEl.textContent = missingLabel;
}

function renderAllModelPacks() {
  renderPackCard({
    statusObj: state.packStatuses.speech,
    statusEl: els.speechPackStatus,
    progressEl: els.speechPackProgress,
    downloadBtn: els.speechPackDownloadBtn,
    cancelBtn: els.speechPackCancelBtn,
    retryBtn: els.speechPackRetryBtn,
    downloadLabel: 'Download (~198.6 MiB)',
    readyLabel: `Configured (${state.packStatuses.speech?.activeModel || 'whisper'} ready offline).`,
    missingLabel: 'Not installed yet. Required only for wake word & offline voice input; typed commands work without it.',
    defaultTotalBytes: 208201236
  });

  renderPackCard({
    statusObj: state.localLlmStatus,
    statusEl: els.localLlmStatus,
    progressEl: els.localLlmProgress,
    downloadBtn: els.localLlmDownloadBtn,
    cancelBtn: els.localLlmCancelBtn,
    retryBtn: els.localLlmRetryBtn,
    downloadLabel: 'Download (~1.04 GiB)',
    readyLabel: 'Configured: offline AI answers active (zero uploads, no API key required).',
    missingLabel: 'Not installed yet. Download (~1.04 GiB) for offline English, Hindi, and Hinglish Q&A.',
    defaultTotalBytes: 1117320736
  });

  renderPackCard({
    statusObj: state.packStatuses.tts,
    statusEl: els.ttsPackStatus,
    progressEl: els.ttsPackProgress,
    downloadBtn: els.ttsPackDownloadBtn,
    cancelBtn: els.ttsPackCancelBtn,
    retryBtn: els.ttsPackRetryBtn,
    downloadLabel: 'Download (~128.2 MiB)',
    readyLabel: 'Configured: Piper Amy (EN) & Priyamvada (HI) offline female voices ready.',
    missingLabel: 'Optional: system female voices work without it. Download for consistent offline neural voices.',
    defaultTotalBytes: 134464356
  });
}

async function runTextCommand(rawText, { waitForSpeech = false } = {}) {
  const clean = String(rawText || '').trim();
  els.lastTranscript.textContent = clean || '—';

  try {
    let intent = parseCommand(clean, {
      now: new Date(),
      preferredBrowser: state.settings.preferredBrowser
    });

    if (intent.type === 'unsupported' && clean) {
      if (state.localLlmStatus?.state === 'ready') {
        setMode('thinking');
        els.statusMessage.textContent = 'Thinking offline...';
        const chatRes = await askLocalLlm(clean, state.chatHistory);
        if (chatRes?.ok && chatRes.reply) {
          state.chatHistory = [...state.chatHistory, { role: 'user', text: clean }, { role: 'assistant', text: chatRes.reply }].slice(-12);
          intent = validateIntent({ type: 'chat_reply', reply: chatRes.reply, raw: clean });
        } else {
          const msg = chatRes?.error || 'Offline AI model could not generate an answer.';
          setStatus(msg, { ok: false, showAiSetup: true });
          appendConversationTurn(clean, msg);
          return;
        }
      } else if (state.settings.llmEnabled) {
        setMode('thinking');
        els.statusMessage.textContent = 'Checking configured chat/intent LLM...';
        const proposed = await proposeIntentWithLLM(clean, {
          ...state.settings,
          llmApiKey: state.llmApiKey
        });
        if (proposed) {
          intent = validateIntent({ ...proposed, raw: clean });
          if (intent.type === 'chat_reply') {
            state.chatHistory = [...state.chatHistory, { role: 'user', text: clean }, { role: 'assistant', text: intent.reply }].slice(-12);
          }
        } else {
          intent = {
            type: 'unsupported',
            raw: clean,
            reason: 'Configured LLM endpoint did not respond. Verify Setup or download the built-in offline AI model.'
          };
        }
      } else {
        const msg = 'Offline AI model is not downloaded yet (Qwen 2.5 1.5B, ~1.04 GiB). Set it up in Setup for general Q&A, or type "help" for built-in commands.';
        setStatus(msg, { ok: false, showAiSetup: true });
        appendConversationTurn(clean, msg);
        return;
      }
    }

    await runIntent(intent, clean, { confirmed: false, waitForSpeech });
  } catch (err) {
    setStatus(err?.message || 'Could not execute command.', { ok: false });
  }
}

async function endVoiceConversation({ cue = true, message = '' } = {}) {
  if (state.followUpTimer) {
    clearTimeout(state.followUpTimer);
    state.followUpTimer = null;
  }
  state.conversationActive = false;
  if (state.listeningSession) {
    const active = state.listeningSession;
    state.listeningSession = null;
    await active.stop().catch(() => {});
  }
  if (cue) {
    await playDeactivationCue({
      muted: state.settings.micMuted,
      cuesEnabled: state.settings.soundCues !== false
    });
  }
  await wakeController.resumeAfterCommand();
  if (message) setStatus(message, { ok: true });
  else setMode(resolveIdleMode());
}

async function captureSpokenCommand({ isFollowUp = false } = {}) {
  if (state.settings.micMuted) {
    state.conversationActive = false;
    setStatus('Microphone is muted. Unmute it or type a command below.', { ok: false, errorMode: 'muted' });
    els.commandInput.focus();
    return;
  }

  if (window.deskmateAPI?.checkMicPermission) {
    try {
      const perm = await window.deskmateAPI.checkMicPermission();
      if (perm.status === 'denied' || perm.status === 'restricted') {
        state.conversationActive = false;
        state.lastMicErrorMode = 'permission-error';
        setStatus('Microphone permission is denied. Open System Settings -> Privacy & Security -> Microphone and enable DeskMate.', {
          ok: false,
          errorMode: 'permission-error'
        });
        els.commandInput.focus();
        return;
      }
    } catch {}
  }

  await wakeController.pauseForCommand();
  const followUpSec = Math.max(0, Math.min(30, Number(state.settings.followUpTimeoutSec ?? 8)));
  const silenceSec = Math.max(1, Math.min(5, Number(state.settings.silenceSec ?? 2)));
  if (followUpSec > 0) state.conversationActive = true;

  if (state.followUpTimer) {
    clearTimeout(state.followUpTimer);
    state.followUpTimer = null;
  }
  if (isFollowUp && followUpSec > 0) {
    state.followUpTimer = setTimeout(() => {
      endVoiceConversation({ cue: true, message: 'Follow-up timed out. Standing by.' });
    }, (followUpSec + 3) * 1000);
  }

  setMode('listening');
  els.lastTranscript.textContent = isFollowUp
    ? 'Follow-up ready (say a command or "stop" / "that’s all")...'
    : 'Listening until 2s silence...';

  state.listeningSession = startListening({
    muted: state.settings.micMuted,
    lang: state.settings.speechLang || 'auto',
    silenceSec,
    noSpeechSec: isFollowUp ? Math.max(4, followUpSec) : 7,
    onLevel: (level) => {
      updateMicMeter(level);
    },
    onListeningChange: (listening) => {
      if (listening) {
        setMode('listening');
      } else {
        updateMicMeter(0);
        state.listeningSession = null;
      }
    },
    onTranscript: async (transcript) => {
      if (state.followUpTimer) {
        clearTimeout(state.followUpTimer);
        state.followUpTimer = null;
      }
      state.listeningSession = null;
      els.commandInput.value = transcript;
      if (isStopConversationPhrase(transcript)) {
        els.lastTranscript.textContent = transcript;
        await speakReplyAndAwait('Okay, standing by.', 'en');
        await endVoiceConversation({ cue: true, message: 'Voice session ended.' });
        return;
      }

      const canLoop = state.conversationActive && followUpSec > 0 && !state.settings.micMuted;
      await runTextCommand(transcript, { waitForSpeech: canLoop || Boolean(state.settings.spokenReplies) });

      if (canLoop && state.conversationActive && !state.pendingConfirmation && !state.settings.micMuted) {
        await captureSpokenCommand({ isFollowUp: true });
      } else {
        await endVoiceConversation({ cue: false });
      }
    },
    onError: async (err) => {
      if (state.followUpTimer) {
        clearTimeout(state.followUpTimer);
        state.followUpTimer = null;
      }
      state.listeningSession = null;
      updateMicMeter(0);
      if (err?.code === 'timeout' || err?.code === 'no-speech') {
        await endVoiceConversation({
          cue: true,
          message: isFollowUp ? 'Follow-up ended. Standing by.' : 'No speech detected before pause. Standing by.'
        });
        return;
      }
      state.conversationActive = false;
      const errMode = err?.code === 'MODELS_MISSING'
        ? 'setup-required'
        : err?.code === 'not-allowed'
          ? 'permission-error'
          : err?.code === 'audio-capture' || err?.code === 'UNSUPPORTED'
            ? 'unsupported'
            : 'error';
      if (errMode === 'setup-required' || errMode === 'permission-error' || errMode === 'unsupported') {
        state.lastMicErrorMode = errMode;
      }
      setStatus(err.message, { ok: false, errorMode: errMode, showAiSetup: errMode === 'setup-required' });
      els.commandInput.focus();
      await wakeController.resumeAfterCommand();
    }
  });
}

async function triggerWakeActivation(trailingCommand = '') {
  if (state.settings.micMuted) {
    setStatus('Microphone is muted. Unmute before triggering voice.', { ok: false, errorMode: 'muted' });
    return;
  }
  await wakeController.pauseForCommand();
  if (window.deskmateAPI?.showWindow) {
    await window.deskmateAPI.showWindow();
  }

  setMode('listening');
  await playListeningCue({
    muted: state.settings.micMuted,
    cuesEnabled: state.settings.soundCues !== false
  });
  els.lastTranscript.textContent = 'Wake phrase “Hey RiRI” activated.';
  setStatus('Hmm, what’s on today?', { ok: true });

  await speakAndWait("Hmm, what's on today?", {
    enabled: state.settings.spokenReplies,
    muted: state.settings.micMuted,
    lang: 'en',
    preferredVoice: state.settings.preferredVoice || 'auto',
    offlinePiperReady: state.packStatuses?.tts?.state === 'ready',
    onStart: () => setMode('speaking'),
    onEnd: () => setMode('listening')
  });
  await new Promise((r) => setTimeout(r, 120));

  if (trailingCommand) {
    const canLoop = Number(state.settings.followUpTimeoutSec ?? 8) > 0;
    state.conversationActive = canLoop;
    await runTextCommand(trailingCommand, { waitForSpeech: canLoop || Boolean(state.settings.spokenReplies) });
    if (canLoop && state.conversationActive && !state.pendingConfirmation && !state.settings.micMuted) {
      await captureSpokenCommand({ isFollowUp: true });
    } else {
      await endVoiceConversation({ cue: false });
    }
    return;
  }

  await captureSpokenCommand({ isFollowUp: false });
}

async function handleMicClick() {
  if (state.listeningSession || state.conversationActive) {
    await endVoiceConversation({ cue: true, message: 'Listening stopped.' });
    return;
  }
  await playListeningCue({
    muted: state.settings.micMuted,
    cuesEnabled: state.settings.soundCues !== false
  });
  await captureSpokenCommand({ isFollowUp: false });
}

async function toggleSpokenReplies() {
  const next = !state.settings.spokenReplies;
  state.settings = await saveSettings({ spokenReplies: next });
  renderSettings();
  if (!next) stopAllSpeech();
  setStatus(`Spoken replies turned ${next ? 'ON' : 'OFF'}.`, { ok: true });
  if (next) speakIfEnabled('Spoken replies enabled.', 'en');
}

async function toggleSoundCues() {
  const next = !(state.settings.soundCues !== false);
  state.settings = await saveSettings({ soundCues: next });
  renderSettings();
  if (next && !state.settings.micMuted) {
    await playListeningCue({ muted: false, cuesEnabled: true });
  }
  setStatus(`Activation & deactivation sound cues turned ${next ? 'ON' : 'OFF'}.`, { ok: true });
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
  if (next) stopAllSpeech();
  setStatus(next ? 'Microphone muted. Typed commands stay active.' : 'Microphone unmuted.', { ok: true });
}

async function checkDueReminders() {
  const nowMs = Date.now();
  let changed = false;

  for (const task of state.tasks) {
    if (task.completed || task.reminded || task.dismissed || !task.dueAt) continue;
    const dueMs = new Date(task.dueAt).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) continue;

    task.reminded = true;
    changed = true;
    const overdue = dueMs < state.sessionStartMs - 60000;
    state.dueHighlightIds.add(task.id);
    setTimeout(() => {
      state.dueHighlightIds.delete(task.id);
      renderTasks();
    }, 3000);

    if (window.deskmateAPI?.markTaskReminded) {
      await window.deskmateAPI.markTaskReminded(task.id);
    }
    const prefix = overdue ? 'Overdue reminder' : 'Reminder due';
    const alertText = `${prefix} (${formatDueTime(task.dueAt)} IST): ${task.title}`;
    setStatus(alertText, { ok: true, dueTaskId: task.id });
    if (window.deskmateAPI?.showNotification) {
      await window.deskmateAPI.showNotification({
        title: overdue ? 'DeskMate Overdue Reminder' : 'DeskMate Reminder',
        body: `${task.title} (${formatDueTime(task.dueAt)} IST)`
      });
    }
    speakIfEnabled(`${overdue ? 'Overdue reminder' : 'Reminder'}: ${task.title}`);
  }

  if (changed) renderTasks();
}

function bindEvents() {
  for (const tab of els.navTabs) {
    tab.addEventListener('click', () => applyView(tab.dataset.view));
  }

  els.spokenToggle.addEventListener('click', toggleSpokenReplies);
  els.cuesToggle.addEventListener('click', toggleSoundCues);
  els.wakeToggle.addEventListener('click', toggleWakeListening);
  els.muteToggle.addEventListener('click', toggleMuteMic);

  els.stopConvoBtn.addEventListener('click', async () => {
    await endVoiceConversation({ cue: true, message: 'Voice session ended.' });
  });

  els.dueCompleteBtn.addEventListener('click', async () => {
    if (!state.activeDueTaskId) return;
    const res = await completeTask(state.activeDueTaskId);
    state.tasks = res.tasks;
    state.dueHighlightIds.delete(res.task.id);
    renderTasks();
    renderCounts();
    setStatus(`Completed "${res.task.title}".`, { ok: true });
  });

  els.dueSnoozeBtn.addEventListener('click', async () => {
    if (!state.activeDueTaskId) return;
    const res = await snoozeTask(state.activeDueTaskId, 10);
    state.tasks = res.tasks;
    state.dueHighlightIds.delete(res.task.id);
    renderTasks();
    renderCounts();
    setStatus(`Snoozed "${res.task.title}" for 10 minutes (${formatDueTime(res.task.dueAt)} IST).`, { ok: true });
  });

  els.dueDismissBtn.addEventListener('click', async () => {
    if (!state.activeDueTaskId) return;
    const res = await dismissTaskReminder(state.activeDueTaskId);
    state.tasks = res.tasks;
    state.dueHighlightIds.delete(res.task.id);
    renderTasks();
    setStatus(`Dismissed alert for "${res.task.title}".`, { ok: true });
  });

  els.followUpTimeoutSelect.addEventListener('change', async () => {
    state.settings = await saveSettings({ followUpTimeoutSec: Number(els.followUpTimeoutSelect.value) });
    const sec = state.settings.followUpTimeoutSec;
    setStatus(sec ? `Voice follow-up window set to ${sec}s.` : 'Voice follow-up turned off (single turn).', { ok: true });
  });

  els.wakePauseBtn.addEventListener('click', async () => {
    state.wakePaused = !state.wakePaused;
    if (state.wakePaused && (state.listeningSession || state.conversationActive)) {
      await endVoiceConversation({ cue: true, message: 'Hands-free wake listening paused.' });
    }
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

  els.addReminderDeskBtn.addEventListener('click', () => {
    applyView('tasks');
    els.taskTitleInput.focus();
  });

  els.openTasksBtn.addEventListener('click', () => applyView('tasks'));

  els.ttsVoiceSelect.addEventListener('change', async () => {
    state.settings = await saveSettings({ preferredVoice: els.ttsVoiceSelect.value });
    renderVoiceCapabilities();
    setStatus(`Voice preference updated (${els.ttsVoiceSelect.options[els.ttsVoiceSelect.selectedIndex]?.textContent || 'Auto'}).`, { ok: true });
  });

  els.ttsPreviewEn.addEventListener('click', () => {
    if (state.settings.micMuted) {
      setStatus('Microphone/output is muted. Unmute to preview voice.', { ok: false, errorMode: 'muted' });
      return;
    }
    const r = speakResponse("Hmm, what's on today? Ready to help with your tasks and notes.", {
      enabled: true,
      muted: false,
      lang: 'en',
      preferredVoice: state.settings.preferredVoice || 'auto',
      offlinePiperReady: state.packStatuses?.tts?.state === 'ready'
    });
    setStatus(r.spoken ? `Previewing English voice: ${r.voiceName || 'Default'}.` : 'Speech preview unavailable.', { ok: r.spoken });
  });

  els.ttsPreviewHi.addEventListener('click', () => {
    if (state.settings.micMuted) {
      setStatus('Microphone/output is muted. Unmute to preview voice.', { ok: false, errorMode: 'muted' });
      return;
    }
    const r = speakResponse('Namaste! Aaj DBMS revision shaam 6 baje set hai.', {
      enabled: true,
      muted: false,
      lang: 'hi',
      preferredVoice: state.settings.preferredVoice || 'auto',
      offlinePiperReady: state.packStatuses?.tts?.state === 'ready'
    });
    setStatus(r.spoken ? `Previewing Hindi/Hinglish voice: ${r.voiceName || 'Default'}.` : 'Speech preview unavailable.', { ok: r.spoken });
  });

  els.helpToggle.addEventListener('click', () => {
    const nextHidden = !els.helpModal.hidden;
    els.helpModal.hidden = nextHidden;
    els.helpToggle.setAttribute('aria-expanded', String(!nextHidden));
  });

  els.helpClose.addEventListener('click', () => {
    els.helpModal.hidden = true;
    els.helpToggle.setAttribute('aria-expanded', 'false');
  });

  els.helpModal.addEventListener('click', (event) => {
    if (event.target === els.helpModal) {
      els.helpModal.hidden = true;
      els.helpToggle.setAttribute('aria-expanded', 'false');
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.helpModal.hidden) {
      els.helpModal.hidden = true;
      els.helpToggle.setAttribute('aria-expanded', 'false');
    }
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
    renderWakeControls();
    if (res.enabled && res.settings?.handsFreeWake && !state.settings.micMuted && !state.wakePaused) {
      await wakeController.setEnabled(true);
    }
    setStatus(
      res.supported
        ? `Start with computer ${res.enabled ? 'enabled (launches to tray & arms wake)' : 'disabled'}.`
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

  els.openAiSetupBtn.addEventListener('click', () => {
    applyView('setup');
    const targetBtn = state.packStatuses?.speech?.state !== 'ready'
      ? els.speechPackDownloadBtn
      : els.localLlmDownloadBtn;
    targetBtn.focus();
  });

  const handlePackDownload = async (kind) => {
    state.packStatuses[kind] = { ...state.packStatuses[kind], state: 'downloading', percent: 0, receivedBytes: 0 };
    renderAllModelPacks();
    state.packStatuses[kind] = await startPackDownload(kind);
    renderAllModelPacks();
    renderVoiceCapabilities();
    if (state.packStatuses[kind].state === 'ready') {
      setStatus(
        kind === 'speech'
          ? 'Offline voice models configured. Wake "Hey RiRI" and Push to Talk are ready.'
          : 'Offline female voice pack configured.',
        { ok: true }
      );
      setMode(resolveIdleMode());
    }
  };

  els.speechPackDownloadBtn.addEventListener('click', () => handlePackDownload('speech'));
  els.speechPackRetryBtn.addEventListener('click', () => handlePackDownload('speech'));
  els.speechPackCancelBtn.addEventListener('click', () => cancelPackDownload('speech'));

  els.ttsPackDownloadBtn.addEventListener('click', () => handlePackDownload('tts'));
  els.ttsPackRetryBtn.addEventListener('click', () => handlePackDownload('tts'));
  els.ttsPackCancelBtn.addEventListener('click', () => cancelPackDownload('tts'));

  if (window.deskmateAPI?.onPackProgress) {
    window.deskmateAPI.onPackProgress(async (status) => {
      if (status?.kind === 'speech' || status?.kind === 'tts') {
        state.packStatuses[status.kind] = status;
        renderAllModelPacks();
        if (status.state === 'ready') {
          renderVoiceCapabilities();
          if (status.kind === 'speech' && state.settings.startOnLogin && !state.settings.micMuted) {
            state.settings = await saveSettings({ handsFreeWake: true });
            await wakeController.setEnabled(true);
          }
        }
      }
    });
  }

  els.localLlmDownloadBtn.addEventListener('click', async () => {
    state.localLlmStatus = { ...state.localLlmStatus, state: 'downloading', percent: 0, receivedBytes: 0 };
    renderAllModelPacks();
    state.localLlmStatus = await startLocalLlmDownload();
    renderAllModelPacks();
    if (state.localLlmStatus.state === 'ready') {
      setStatus('Built-in offline AI model configured and ready.', { ok: true });
    }
  });

  els.localLlmRetryBtn.addEventListener('click', async () => {
    state.localLlmStatus = { ...state.localLlmStatus, state: 'downloading', percent: 0, receivedBytes: 0 };
    renderAllModelPacks();
    state.localLlmStatus = await startLocalLlmDownload();
    renderAllModelPacks();
    if (state.localLlmStatus.state === 'ready') {
      setStatus('Built-in offline AI model configured and ready.', { ok: true });
    }
  });

  els.localLlmCancelBtn.addEventListener('click', async () => {
    await cancelLocalLlmDownload();
  });

  if (window.deskmateAPI?.onLocalLlmProgress) {
    window.deskmateAPI.onLocalLlmProgress((status) => {
      state.localLlmStatus = status;
      renderAllModelPacks();
    });
  }

  els.llmToggle.addEventListener('click', async () => {
    state.settings = await saveSettings({ llmEnabled: !state.settings.llmEnabled });
    renderSettings();
    setStatus(`Assistant chat/intent LLM ${state.settings.llmEnabled ? 'enabled' : 'disabled'}.`, { ok: true });
  });

  els.llmForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const rawEndpoint = els.llmEndpointInput.value;
    const checked = validateLlmEndpoint(rawEndpoint);
    if (!checked) {
      setStatus('Blocked invalid LLM URL. Use localhost/127.0.0.1 or a valid public HTTPS endpoint.', { ok: false });
      return;
    }
    state.llmApiKey = els.llmApiKeyInput.value.trim();
    state.settings = await saveSettings({
      llmEnabled: state.settings.llmEnabled,
      llmEndpoint: rawEndpoint,
      llmModel: els.llmModelInput.value
    });
    renderSettings();
    const scopeLabel = checked.isLocal ? 'local endpoint' : 'explicit external HTTPS endpoint (text only, no raw audio)';
    setStatus(`Saved LLM configuration (${scopeLabel}).`, { ok: true });
  });

  els.llmDetectBtn.addEventListener('click', async () => {
    const endpoint = els.llmEndpointInput.value || state.settings.llmEndpoint || 'http://127.0.0.1:11434/api/generate';
    const found = await detectLocalOllama({ endpoint });
    if (!found.detected) {
      els.llmStatusHint.textContent = 'No running local Ollama instance detected on localhost/127.0.0.1.';
      setStatus('No local Ollama instance detected on 127.0.0.1:11434.', { ok: false });
      return;
    }
    const chosenModel = found.models[0] || state.settings.llmModel;
    state.settings = await saveSettings({
      llmEnabled: true,
      llmEndpoint: endpoint,
      llmModel: chosenModel
    });
    renderSettings();
    els.llmStatusHint.textContent = `Local Ollama detected (${found.models.join(', ') || chosenModel}).`;
    setStatus(`Local Ollama detected and enabled (${chosenModel}).`, { ok: true });
  });

  if (window.deskmateAPI?.onTrayAction) {
    window.deskmateAPI.onTrayAction(async (action) => {
      if (action?.type === 'start-voice') await handleMicClick();
      if (action?.type === 'toggle-wake') await toggleWakeListening();
      if (action?.type === 'toggle-mute') await toggleMuteMic();
      if (action?.type === 'toggle-spoken') await toggleSpokenReplies();
      if (action?.type === 'toggle-cues') await toggleSoundCues();
      if (action?.type === 'sync-settings' && action.settings) {
        state.settings = action.settings;
        renderSettings();
        renderWakeControls();
        if (action.settings.handsFreeWake && !state.wakePaused && !state.settings.micMuted) {
          await wakeController.setEnabled(true);
        }
      }
    });
  }

  if (window.deskmateAPI?.onPowerEvent) {
    window.deskmateAPI.onPowerEvent(async ({ status }) => {
      state.powerSleeping = status === 'suspend';
      if (status === 'suspend') {
        await endVoiceConversation({ cue: false });
        await wakeController.setSleeping(true);
      }
      if (status === 'resume') {
        await wakeController.setSleeping(false);
        await checkDueReminders();
      }
    });
  }

  window.addEventListener('beforeunload', () => {
    if (state.listeningSession) state.listeningSession.stop();
    wakeController.stop().catch(() => {});
  });
}

async function init() {
  hydrateTablerIcons();
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(checkDueReminders, 5000);

  bindEvents();

  if (window.deskmateAPI) {
    const [loaded, browsers, apps, sys, cloud, localAi, packs] = await Promise.all([
      window.deskmateAPI.loadState(),
      getAvailableBrowsers(),
      getAvailableApps(),
      window.deskmateAPI.getSystemStatus(),
      getCloudStatus(),
      getLocalLlmStatus(),
      getPackStatuses()
    ]);
    state.notes = loaded.notes || [];
    state.tasks = loaded.tasks || [];
    state.history = loaded.history || [];
    state.settings = { ...state.settings, ...(loaded.settings || {}) };
    state.browsers = browsers;
    state.apps = apps;
    state.system = sys;
    state.cloudStatus = cloud;
    state.localLlmStatus = localAi;
    state.packStatuses = packs || state.packStatuses;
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
  renderAllModelPacks();
  renderWakeControls();
  renderBrowsers();
  renderApps();
  renderTasks();
  renderNotes();
  renderHistory();
  renderCounts();
  applyView('desk');
  setMode(resolveIdleMode());

  detectLocalOllama({ endpoint: state.settings.llmEndpoint }).then((found) => {
    if (found.detected) {
      els.llmStatusHint.textContent = `Local Ollama detected (${found.models.slice(0, 3).join(', ') || 'ready'}). Click Detect Local Ollama to auto-select or enable above.`;
    }
  });

  if (state.settings.micMuted) await wakeController.setMuted(true);
  const shouldAutoArm =
    state.packStatuses?.speech?.state === 'ready' &&
    !state.settings.micMuted &&
    (state.settings.handsFreeWake || state.settings.startOnLogin);

  if (state.packStatuses?.speech?.state !== 'ready') {
    els.wakeStatusText.textContent = 'Offline voice models not downloaded yet (~198.6 MiB). Open Setup to download; typed commands work anytime.';
    setStatus('Offline voice models not downloaded yet. Open Setup to download, or type any command below.', {
      ok: false,
      errorMode: 'setup-required',
      showAiSetup: true
    });
  } else if (shouldAutoArm) {
    let micPermStatus = 'unknown';
    if (window.deskmateAPI?.checkMicPermission) {
      try {
        const perm = await window.deskmateAPI.checkMicPermission();
        micPermStatus = perm?.status || 'unknown';
      } catch {}
    }
    if (micPermStatus === 'denied' || micPermStatus === 'restricted') {
      state.lastMicErrorMode = 'permission-error';
      state.settings = await saveSettings({ handsFreeWake: false });
      renderWakeControls();
      els.wakeStatusText.textContent = 'Microphone permission denied. Open System Settings -> Privacy & Security -> Microphone and enable DeskMate.';
      setMode('permission-error');
      setStatus('Microphone permission is denied. Enable DeskMate under System Settings -> Privacy & Security -> Microphone.', {
        ok: false,
        errorMode: 'permission-error'
      });
    } else {
      if (!state.settings.handsFreeWake) {
        state.settings = await saveSettings({ handsFreeWake: true });
      }
      await wakeController.setEnabled(true);
    }
  } else if (window.deskmateAPI?.getSpeechStatus) {
    const speechInfo = await window.deskmateAPI.getSpeechStatus();
    els.wakeStatusText.textContent = speechInfo.message;
  }
  await checkDueReminders();
}

init();
