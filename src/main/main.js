const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, Notification, shell, systemPreferences } = require('electron');
const { createStore } = require('./store');
const { detectInstalledBrowsers, openBrowserSearch } = require('./browsers');

let mainWindow = null;
let store = null;

function isTrustedSender(event) {
  if (!event || !event.senderFrame || !event.senderFrame.url) return false;
  const rendererUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
  return event.senderFrame.url.startsWith(rendererUrl);
}

function registerHandlers() {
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

  ipcMain.handle('deskmate:create-task', (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.createTask(payload);
  });

  ipcMain.handle('deskmate:toggle-task', (event, id) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    return store.toggleTask(id);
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
    return store.saveSettings(settings);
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
    return detectInstalledBrowsers();
  });

  ipcMain.handle('deskmate:open-browser-search', async (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender.');
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid search payload.', fallbackAvailable: false };
    }
    return openBrowserSearch(
      {
        browser: payload.browser,
        site: payload.site,
        query: payload.query
      },
      {
        openExternal: (safeUrl) => shell.openExternal(safeUrl)
      }
    );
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
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1140,
    height: 780,
    minWidth: 720,
    minHeight: 580,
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

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  store = createStore(path.join(app.getPath('userData'), 'deskmate-data.json'));
  registerHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
