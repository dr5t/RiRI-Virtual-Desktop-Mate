const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskmateAPI', {
  loadState: () => ipcRenderer.invoke('deskmate:load-state'),
  saveNote: (payload) => ipcRenderer.invoke('deskmate:save-note', payload),
  deleteNote: (id) => ipcRenderer.invoke('deskmate:delete-note', id),
  clearNotes: () => ipcRenderer.invoke('deskmate:clear-notes'),
  createTask: (payload) => ipcRenderer.invoke('deskmate:create-task', payload),
  toggleTask: (id) => ipcRenderer.invoke('deskmate:toggle-task', id),
  setTaskCloudSync: (id, payload) => ipcRenderer.invoke('deskmate:set-task-cloud', id, payload),
  deleteTask: (id) => ipcRenderer.invoke('deskmate:delete-task', id),
  markTaskReminded: (id) => ipcRenderer.invoke('deskmate:mark-task-reminded', id),
  dismissTaskReminder: (id) => ipcRenderer.invoke('deskmate:dismiss-task', id),
  snoozeTask: (id, minutes) => ipcRenderer.invoke('deskmate:snooze-task', id, minutes),
  saveSettings: (settings) => ipcRenderer.invoke('deskmate:save-settings', settings),
  pushHistory: (entry) => ipcRenderer.invoke('deskmate:push-history', entry),
  clearHistory: () => ipcRenderer.invoke('deskmate:clear-history'),
  getAvailableBrowsers: () => ipcRenderer.invoke('deskmate:get-browsers'),
  getAvailableApps: () => ipcRenderer.invoke('deskmate:get-apps'),
  openBrowserSearch: (payload) => ipcRenderer.invoke('deskmate:open-browser-search', payload),
  openApp: (appName) => ipcRenderer.invoke('deskmate:open-app', appName),
  controlMedia: (action) => ipcRenderer.invoke('deskmate:media-control', action),
  showNotification: (payload) => ipcRenderer.invoke('deskmate:notify', payload),
  checkMicPermission: () => ipcRenderer.invoke('deskmate:check-mic-permission'),
  getSpeechStatus: () => ipcRenderer.invoke('deskmate:speech-status'),
  startWakeDetector: () => ipcRenderer.invoke('deskmate:wake-start'),
  pushWakeAudio: (samples) => ipcRenderer.invoke('deskmate:wake-audio', samples),
  stopWakeDetector: () => ipcRenderer.invoke('deskmate:wake-stop'),
  startCommandCapture: (options) => ipcRenderer.invoke('deskmate:stt-start', options),
  pushCommandAudio: (samples) => ipcRenderer.invoke('deskmate:stt-audio', samples),
  finishCommandCapture: () => ipcRenderer.invoke('deskmate:stt-stop'),
  setStartOnLogin: (enabled) => ipcRenderer.invoke('deskmate:set-login-item', Boolean(enabled)),
  getSystemStatus: () => ipcRenderer.invoke('deskmate:get-system-status'),
  syncCloudReminders: () => ipcRenderer.invoke('deskmate:sync-cloud'),
  getCloudStatus: () => ipcRenderer.invoke('deskmate:get-cloud-status'),
  getLocalLlmStatus: () => ipcRenderer.invoke('deskmate:llm-local-status'),
  startLocalLlmDownload: () => ipcRenderer.invoke('deskmate:llm-local-download'),
  cancelLocalLlmDownload: () => ipcRenderer.invoke('deskmate:llm-local-cancel'),
  askLocalLlm: (payload) => ipcRenderer.invoke('deskmate:llm-local-chat', payload),
  onLocalLlmProgress: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('deskmate:llm-local-progress', listener);
    return () => ipcRenderer.removeListener('deskmate:llm-local-progress', listener);
  },
  getPackStatuses: () => ipcRenderer.invoke('deskmate:pack-status'),
  startPackDownload: (kind) => ipcRenderer.invoke('deskmate:pack-download', kind),
  cancelPackDownload: (kind) => ipcRenderer.invoke('deskmate:pack-cancel', kind),
  onPackProgress: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('deskmate:pack-progress', listener);
    return () => ipcRenderer.removeListener('deskmate:pack-progress', listener);
  },
  synthesizeOfflineTts: (payload) => ipcRenderer.invoke('deskmate:tts-offline-speak', payload),
  showWindow: () => ipcRenderer.invoke('deskmate:show-window'),
  onTrayAction: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('deskmate:tray-action', listener);
    return () => ipcRenderer.removeListener('deskmate:tray-action', listener);
  },
  onPowerEvent: (handler) => {
    if (typeof handler !== 'function') return () => {};
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('deskmate:power-event', listener);
    return () => ipcRenderer.removeListener('deskmate:power-event', listener);
  }
});
