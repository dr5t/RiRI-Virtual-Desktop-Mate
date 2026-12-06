const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  shell,
  systemPreferences,
  Tray
} = require('electron');
const { createStore } = require('./store');
const { getCloudStatus, syncCloudReminders } = require('./cloudSync');
const { createSpeechEngine } = require('./speechEngine');
const { createLocalLlmManager } = require('./localLlm');
const { createPackDownloadManager } = require('./speechModels');
const {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl
} = require('./adapters');

let mainWindow = null;
let tray = null;
let store = null;
let speechEngine = null;
let localLlm = null;
let packManager = null;
let isQuitting = false;

function isTrustedSender(event) {
  if (!event || !event.senderFrame || !event.sender) return false;
  if (event.senderFrame !== event.sender.mainFrame) return false;
  const rendererUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
  return event.senderFrame.url === rendererUrl;
}

function validatePcmPayload(samples) {
  if (!samples || typeof samples !== 'object') return false;
  const len = samples.length;
  if (!Number.isInteger(len) || len <= 0 || len > 32768) return false;
  return Array.isArray(samples) || ArrayBuffer.isView(samples);
}

function safeIpc(fn) {
  return async (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error('Unauthorized IPC sender.');
    try {
      return await fn(event, ...args);
    } catch (err) {
      const msg = typeof err?.message === 'string' ? err.message : 'Operation failed.';
      if (/[/\\]|stack|sqlite|ENOENT|token|secret/i.test(msg)) {
        throw new Error('Request could not be completed.');
      }
      throw new Error(msg.slice(0, 180));
    }
  };
}

function getLinuxAutostartPath() {
  const configRoot = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configRoot, 'autostart', 'deskmate.desktop');
}

function applyStartOnLogin(enabled) {
  const flag = Boolean(enabled);
  if (process.platform === 'darwin' || process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: flag,
      openAsHidden: true,
      args: ['--launched-at-login']
    });
    const actual = app.getLoginItemSettings().openAtLogin;
    return { supported: true, enabled: actual };
  }
  if (process.platform === 'linux') {
    const desktopFile = getLinuxAutostartPath();
    if (flag) {
      fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
      const content = [
        '[Desktop Entry]',
        'Type=Application',
        'Name=DeskMate',
        `Exec=${process.execPath} --launched-at-login`,
        'Hidden=false',
        'NoDisplay=false',
        'X-GNOME-Autostart-enabled=true'
      ].join('\n');
      fs.writeFileSync(desktopFile, `${content}\n`, 'utf8');
    } else if (fs.existsSync(desktopFile)) {
      fs.unlinkSync(desktopFile);
    }
    return { supported: true, enabled: fs.existsSync(desktopFile) };
  }
  return { supported: false, enabled: false };
}

function readLoginSetting() {
  if (process.platform === 'darwin' || process.platform === 'win32') {
    return { supported: true, enabled: Boolean(app.getLoginItemSettings().openAtLogin) };
  }
  if (process.platform === 'linux') {
    return { supported: true, enabled: fs.existsSync(getLinuxAutostartPath()) };
  }
  return { supported: false, enabled: false };
}

function launchedHiddenAtLogin() {
  if (process.argv.includes('--launched-at-login')) return true;
  if (process.platform === 'darwin' && typeof app.getLoginItemSettings === 'function') {
    const info = app.getLoginItemSettings();
    return Boolean(info.wasOpenedAtLogin || info.wasOpenedAsHidden);
  }
  return false;
}

function sendTrayAction(action) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('deskmate:tray-action', action);
}

function sendPowerEvent(status) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('deskmate:power-event', { status });
}

function refreshTrayMenu() {
  if (!tray || !store) return;
  const current = store.loadState().settings;
  const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const wakeLabel = current.micMuted
    ? 'Status: Microphone Muted'
    : current.handsFreeWake
      ? 'Status: Wake Armed ("Hey RiRI")'
      : 'Status: Wake Paused (Push-to-Talk Ready)';
  tray.setToolTip(`DeskMate — ${wakeLabel.replace('Status: ', '')}`);

  const menu = Menu.buildFromTemplate([
    { label: wakeLabel, enabled: false },
    { type: 'separator' },
    {
      label: visible ? 'Hide DeskMate to Tray' : 'Show DeskMate',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createWindow({ show: true });
          return;
        }
        if (mainWindow.isVisible()) mainWindow.hide();
        else {
          mainWindow.show();
          mainWindow.focus();
        }
        refreshTrayMenu();
      }
    },
    { type: 'separator' },
    {
      label: 'Push to Talk / Listen',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
        sendTrayAction({ type: 'start-voice' });
      }
    },
    {
      label: 'Hands-Free Wake ("Hey RiRI")',
      type: 'checkbox',
      checked: Boolean(current.handsFreeWake),
      click: () => sendTrayAction({ type: 'toggle-wake' })
    },
    {
      label: 'Mute Microphone',
      type: 'checkbox',
      checked: Boolean(current.micMuted),
      click: () => sendTrayAction({ type: 'toggle-mute' })
    },
    {
      label: 'Spoken Replies',
      type: 'checkbox',
      checked: Boolean(current.spokenReplies),
      click: () => sendTrayAction({ type: 'toggle-spoken' })
    },
    {
      label: 'Sound Cues',
      type: 'checkbox',
      checked: current.soundCues !== false,
      click: () => sendTrayAction({ type: 'toggle-cues' })
    },
    {
      label: 'Start with Computer (Tray)',
      type: 'checkbox',
      checked: Boolean(current.startOnLogin),
      click: () => {
        const res = applyStartOnLogin(!current.startOnLogin);
        const speechReady = Boolean(packManager && packManager.getStatus('speech')?.state === 'ready');
        const next = { startOnLogin: res.enabled };
        if (res.enabled && speechReady && !current.micMuted) next.handsFreeWake = true;
        store.saveSettings(next);
        refreshTrayMenu();
        sendTrayAction({ type: 'sync-settings', settings: store.loadState().settings });
      }
    },
    { type: 'separator' },
    {
      label: 'Quit DeskMate',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);
}

function createTray() {
  const iconName = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'tray', iconName);
  let image = nativeImage.createFromPath(iconPath);
  if (!image.isEmpty()) {
    image = image.resize({ width: 18, height: 18 });
    if (process.platform === 'darwin') image.setTemplateImage(true);
  }
  tray = new Tray(image);
  tray.setToolTip('DeskMate — Voice Desk');
  tray.on('double-click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow({ show: true });
    else {
      mainWindow.show();
      mainWindow.focus();
    }
    refreshTrayMenu();
  });
  refreshTrayMenu();
}

function registerHandlers() {
  const adapter = getPlatformAdapter();

  ipcMain.handle('deskmate:load-state', safeIpc(() => store.loadState()));
  ipcMain.handle('deskmate:save-note', safeIpc((_e, payload) => store.saveNote(payload)));
  ipcMain.handle('deskmate:delete-note', safeIpc((_e, id) => store.deleteNote(id)));
  ipcMain.handle('deskmate:clear-notes', safeIpc(() => store.clearNotes()));

  ipcMain.handle('deskmate:create-task', safeIpc(async (_e, payload) => {
    const res = store.createTask(payload);
    if (res.task.cloudSync && store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  }));

  ipcMain.handle('deskmate:toggle-task', safeIpc(async (_e, id) => {
    const res = store.toggleTask(id);
    if (res.task.cloudSync && store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  }));

  ipcMain.handle('deskmate:set-task-cloud', safeIpc(async (_e, id, payload) => {
    const res = store.setTaskCloudSync(id, payload);
    if (store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  }));

  ipcMain.handle('deskmate:delete-task', safeIpc((_e, id) => store.deleteTask(id)));
  ipcMain.handle('deskmate:mark-task-reminded', safeIpc((_e, id) => store.markTaskReminded(id)));
  ipcMain.handle('deskmate:dismiss-task', safeIpc((_e, id) => store.dismissTaskReminder(id)));
  ipcMain.handle('deskmate:snooze-task', safeIpc(async (_e, id, minutes) => {
    const res = store.snoozeTask(id, minutes);
    if (res.task.cloudSync && store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  }));

  ipcMain.handle('deskmate:save-settings', safeIpc((_e, settings) => {
    const updated = store.saveSettings(settings);
    refreshTrayMenu();
    return updated;
  }));

  ipcMain.handle('deskmate:push-history', safeIpc((_e, entry) => store.pushHistory(entry)));
  ipcMain.handle('deskmate:clear-history', safeIpc(() => store.clearHistory()));
  ipcMain.handle('deskmate:get-browsers', safeIpc(() => adapter.detectBrowsers()));
  ipcMain.handle('deskmate:get-apps', safeIpc(() => adapter.detectApps()));

  ipcMain.handle('deskmate:open-browser-search', safeIpc(async (_e, payload) => {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid search payload.', fallbackAvailable: false };
    }
    return openBrowserSearch(
      { browser: payload.browser, site: payload.site, query: payload.query },
      { openExternal: (safeUrl) => shell.openExternal(safeUrl), adapter }
    );
  }));

  ipcMain.handle('deskmate:open-app', safeIpc(async (_e, appName) => {
    if (typeof appName !== 'string' || appName.length > 60) {
      return { ok: false, code: 'UNSUPPORTED_APP', error: 'Invalid app name.' };
    }
    return launchAllowedApp(appName, { adapter });
  }));

  ipcMain.handle('deskmate:media-control', safeIpc(async (_e, action) => {
    if (typeof action !== 'string' || action.length > 30) {
      return { ok: false, code: 'UNSUPPORTED_MEDIA_ACTION', error: 'Invalid media action.' };
    }
    return runMediaControl(action, { adapter });
  }));

  ipcMain.handle('deskmate:notify', safeIpc((_e, payload) => {
    const title = typeof payload?.title === 'string' ? payload.title.slice(0, 100) : 'DeskMate Reminder';
    const body = typeof payload?.body === 'string' ? payload.body.slice(0, 240) : '';
    if (!Notification.isSupported()) return { ok: false };
    const notice = new Notification({ title, body });
    notice.show();
    return { ok: true };
  }));

  ipcMain.handle('deskmate:check-mic-permission', safeIpc(async () => {
    if (process.platform !== 'darwin' || typeof systemPreferences.getMediaAccessStatus !== 'function') {
      return { status: 'unknown' };
    }
    let status = systemPreferences.getMediaAccessStatus('microphone');
    if (status === 'not-determined' && typeof systemPreferences.askForMediaAccess === 'function') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      status = granted ? 'granted' : 'denied';
    }
    return { status };
  }));

  ipcMain.handle('deskmate:speech-status', safeIpc(() => speechEngine.getStatus()));
  ipcMain.handle('deskmate:wake-start', safeIpc(() => speechEngine.startWake()));
  ipcMain.handle('deskmate:wake-audio', safeIpc((_e, samples) => {
    if (!validatePcmPayload(samples)) throw new Error('Invalid audio frame.');
    return speechEngine.pushWakeAudio(samples);
  }));
  ipcMain.handle('deskmate:wake-stop', safeIpc(() => speechEngine.stopWake()));
  ipcMain.handle('deskmate:stt-start', safeIpc((_e, options) => {
    const lang = typeof options?.lang === 'string' ? options.lang.slice(0, 16) : 'auto';
    const settings = store.loadState().settings;
    const silenceSec = Number.isFinite(Number(options?.silenceSec)) ? Number(options.silenceSec) : (settings.silenceSec || 2);
    const noSpeechSec = Number.isFinite(Number(options?.noSpeechSec)) ? Number(options.noSpeechSec) : 7;
    return speechEngine.startCommand({ lang, silenceSec, noSpeechSec });
  }));
  ipcMain.handle('deskmate:stt-audio', safeIpc((_e, samples) => {
    if (!validatePcmPayload(samples)) throw new Error('Invalid audio frame.');
    return speechEngine.pushCommandAudio(samples);
  }));
  ipcMain.handle('deskmate:stt-stop', safeIpc(() => speechEngine.finishCommand()));

  ipcMain.handle('deskmate:set-login-item', safeIpc((_e, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid login setting.');
    const result = applyStartOnLogin(enabled);
    const current = store.loadState().settings;
    const speechReady = Boolean(packManager && packManager.getStatus('speech')?.state === 'ready');
    const patch = { startOnLogin: result.enabled };
    if (result.enabled && speechReady && !current.micMuted) {
      patch.handsFreeWake = true;
    }
    const settings = store.saveSettings(patch);
    refreshTrayMenu();
    return { ...result, settings };
  }));

  ipcMain.handle('deskmate:get-system-status', safeIpc(() => {
    const login = readLoginSetting();
    return {
      platform: process.platform,
      trayActive: Boolean(tray),
      loginSupported: login.supported,
      openAtLogin: login.enabled
    };
  }));

  ipcMain.handle('deskmate:sync-cloud', safeIpc(() => syncCloudReminders(store)));
  ipcMain.handle('deskmate:get-cloud-status', safeIpc(() => getCloudStatus(store.loadState().settings)));
  ipcMain.handle('deskmate:llm-local-status', safeIpc(() => localLlm.getStatus()));
  ipcMain.handle('deskmate:llm-local-download', safeIpc(() => localLlm.startDownload()));
  ipcMain.handle('deskmate:llm-local-cancel', safeIpc(() => localLlm.cancelDownload()));
  ipcMain.handle('deskmate:llm-local-chat', safeIpc((_e, payload) => {
    if (!payload || typeof payload !== 'object' || typeof payload.prompt !== 'string') {
      throw new Error('Invalid chat payload.');
    }
    const history = Array.isArray(payload.history) ? payload.history.slice(-6) : [];
    return localLlm.answerQuestion({ prompt: payload.prompt, history });
  }));
  ipcMain.handle('deskmate:pack-status', safeIpc(() => packManager.getAllStatuses()));
  ipcMain.handle('deskmate:pack-download', safeIpc((_e, kind) => {
    if (kind !== 'speech' && kind !== 'tts') throw new Error('Invalid model pack kind.');
    return packManager.startDownload(kind);
  }));
  ipcMain.handle('deskmate:pack-cancel', safeIpc((_e, kind) => {
    if (kind !== 'speech' && kind !== 'tts') throw new Error('Invalid model pack kind.');
    return packManager.cancelDownload(kind);
  }));
  ipcMain.handle('deskmate:tts-offline-speak', safeIpc((_e, payload) => {
    if (!payload || typeof payload !== 'object' || typeof payload.text !== 'string') {
      throw new Error('Invalid TTS payload.');
    }
    const lang = payload.lang === 'hi' ? 'hi' : 'en';
    const source = payload.source === 'system' || payload.source === 'piper' ? payload.source : 'auto';
    return packManager.synthesizeOfflineTts({ text: payload.text, lang, source });
  }));

  ipcMain.handle('deskmate:show-window', safeIpc(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      refreshTrayMenu();
    }
    return { ok: true };
  }));
}

function createWindow({ show = true } = {}) {
  mainWindow = new BrowserWindow({
    show,
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 600,
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    backgroundColor: '#F4EFE4',
    title: 'DeskMate — Voice Desk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false
    }
  });

  const rendererUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.on('will-redirect', (event, targetUrl) => {
    if (targetUrl !== rendererUrl) event.preventDefault();
  });
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl !== rendererUrl) {
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
      refreshTrayMenu();
    }
  });

  mainWindow.on('show', refreshTrayMenu);
  mainWindow.on('hide', refreshTrayMenu);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.on('before-quit', () => {
  isQuitting = true;
  if (speechEngine) {
    speechEngine.stopWake();
    speechEngine.finishCommand();
  }
  if (localLlm) {
    localLlm.dispose().catch(() => {});
  }
  if (packManager) {
    packManager.cancelAll();
  }
});

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const modelSearchDirs = [
    process.env.DESKMATE_MODELS_DIR,
    path.join(__dirname, '..', '..', 'models'),
    path.join(userDataDir, 'models')
  ];
  store = createStore(path.join(userDataDir, 'deskmate-data.json'));
  speechEngine = createSpeechEngine({ searchDirs: modelSearchDirs });
  packManager = createPackDownloadManager({
    searchDirs: modelSearchDirs,
    onProgress: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('deskmate:pack-progress', status);
      }
    }
  });
  localLlm = createLocalLlmManager({
    searchDirs: modelSearchDirs,
    onProgress: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('deskmate:llm-local-progress', status);
      }
    }
  });
  registerHandlers();
  createTray();
  createWindow({ show: !launchedHiddenAtLogin() });

  powerMonitor.on('suspend', () => sendPowerEvent('suspend'));
  powerMonitor.on('resume', () => sendPowerEvent('resume'));

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow({ show: true });
    else {
      mainWindow.show();
      mainWindow.focus();
    }
    refreshTrayMenu();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !tray) app.quit();
});
