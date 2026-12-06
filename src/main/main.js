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
let isQuitting = false;

function isTrustedSender(event) {
  if (!event || !event.senderFrame || !event.senderFrame.url) return false;
  const rendererUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
  return event.senderFrame.url.startsWith(rendererUrl);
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

  const menu = Menu.buildFromTemplate([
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
      label: 'Start with Computer (Tray)',
      type: 'checkbox',
      checked: Boolean(current.startOnLogin),
      click: () => {
        const res = applyStartOnLogin(!current.startOnLogin);
        store.saveSettings({ startOnLogin: res.enabled });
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

  ipcMain.handle('deskmate:load-state', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.loadState();
  });

  ipcMain.handle('deskmate:save-note', (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.saveNote(payload);
  });

  ipcMain.handle('deskmate:delete-note', (event, id) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.deleteNote(id);
  });

  ipcMain.handle('deskmate:clear-notes', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.clearNotes();
  });

  ipcMain.handle('deskmate:create-task', async (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const res = store.createTask(payload);
    if (res.task.cloudSync && store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  });

  ipcMain.handle('deskmate:toggle-task', async (event, id) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const res = store.toggleTask(id);
    if (res.task.cloudSync && store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  });

  ipcMain.handle('deskmate:set-task-cloud', async (event, id, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const res = store.setTaskCloudSync(id, payload);
    if (store.loadState().settings.cloudEnabled) {
      await syncCloudReminders(store);
    }
    return { task: res.task, tasks: store.loadState().tasks };
  });

  ipcMain.handle('deskmate:delete-task', (event, id) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.deleteTask(id);
  });

  ipcMain.handle('deskmate:mark-task-reminded', (event, id) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.markTaskReminded(id);
  });

  ipcMain.handle('deskmate:save-settings', (event, settings) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const updated = store.saveSettings(settings);
    refreshTrayMenu();
    return updated;
  });

  ipcMain.handle('deskmate:push-history', (event, entry) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.pushHistory(entry);
  });

  ipcMain.handle('deskmate:clear-history', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.clearHistory();
  });

  ipcMain.handle('deskmate:get-browsers', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return adapter.detectBrowsers();
  });

  ipcMain.handle('deskmate:get-apps', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return adapter.detectApps();
  });

  ipcMain.handle('deskmate:open-browser-search', async (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid search payload.', fallbackAvailable: false };
    }
    return openBrowserSearch(
      { browser: payload.browser, site: payload.site, query: payload.query },
      { openExternal: (safeUrl) => shell.openExternal(safeUrl), adapter }
    );
  });

  ipcMain.handle('deskmate:open-app', async (event, appName) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return launchAllowedApp(appName, { adapter });
  });

  ipcMain.handle('deskmate:media-control', async (event, action) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return runMediaControl(action, { adapter });
  });

  ipcMain.handle('deskmate:notify', (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const title = typeof payload?.title === 'string' ? payload.title.slice(0, 100) : 'DeskMate Reminder';
    const body = typeof payload?.body === 'string' ? payload.body.slice(0, 240) : '';
    if (!Notification.isSupported()) return { ok: false };
    const notice = new Notification({ title, body });
    notice.show();
    return { ok: true };
  });

  ipcMain.handle('deskmate:check-mic-permission', async (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    if (process.platform !== 'darwin' || typeof systemPreferences.getMediaAccessStatus !== 'function') {
      return { status: 'unknown' };
    }
    let status = systemPreferences.getMediaAccessStatus('microphone');
    if (status === 'not-determined' && typeof systemPreferences.askForMediaAccess === 'function') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      status = granted ? 'granted' : 'denied';
    }
    return { status };
  });

  ipcMain.handle('deskmate:speech-status', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.getStatus();
  });

  ipcMain.handle('deskmate:wake-start', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.startWake();
  });

  ipcMain.handle('deskmate:wake-audio', (event, samples) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.pushWakeAudio(samples);
  });

  ipcMain.handle('deskmate:wake-stop', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.stopWake();
  });

  ipcMain.handle('deskmate:stt-start', (event, options) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.startCommand(options || {});
  });

  ipcMain.handle('deskmate:stt-audio', (event, samples) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.pushCommandAudio(samples);
  });

  ipcMain.handle('deskmate:stt-stop', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return speechEngine.finishCommand();
  });

  ipcMain.handle('deskmate:set-login-item', (event, enabled) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const result = applyStartOnLogin(enabled);
    const settings = store.saveSettings({ startOnLogin: result.enabled });
    refreshTrayMenu();
    return { ...result, settings };
  });

  ipcMain.handle('deskmate:get-system-status', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    const login = readLoginSetting();
    return {
      platform: process.platform,
      trayActive: Boolean(tray),
      loginSupported: login.supported,
      openAtLogin: login.enabled
    };
  });

  ipcMain.handle('deskmate:sync-cloud', async (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return syncCloudReminders(store);
  });

  ipcMain.handle('deskmate:get-cloud-status', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return getCloudStatus(store.loadState().settings);
  });

  ipcMain.handle('deskmate:show-window', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      refreshTrayMenu();
    }
    return { ok: true };
  });
}

function createWindow({ show = true } = {}) {
  mainWindow = new BrowserWindow({
    show,
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    backgroundColor: '#F4EFE4',
    title: 'DeskMate — Voice Desk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedPrefix = pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
    if (!targetUrl.startsWith(allowedPrefix)) {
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
});

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  store = createStore(path.join(userDataDir, 'deskmate-data.json'));
  speechEngine = createSpeechEngine({
    searchDirs: [
      process.env.DESKMATE_MODELS_DIR,
      path.join(__dirname, '..', '..', 'models'),
      path.join(userDataDir, 'models')
    ]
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
