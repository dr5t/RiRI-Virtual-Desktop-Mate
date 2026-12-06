const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskmateAPI', {
  loadState: () => ipcRenderer.invoke('deskmate:load-state'),
  saveNote: (payload) => ipcRenderer.invoke('deskmate:save-note', payload),
  deleteNote: (id) => ipcRenderer.invoke('deskmate:delete-note', id),
  createTask: (payload) => ipcRenderer.invoke('deskmate:create-task', payload),
  toggleTask: (id) => ipcRenderer.invoke('deskmate:toggle-task', id),
  deleteTask: (id) => ipcRenderer.invoke('deskmate:delete-task', id),
  markTaskReminded: (id) => ipcRenderer.invoke('deskmate:mark-task-reminded', id),
  saveSettings: (settings) => ipcRenderer.invoke('deskmate:save-settings', settings),
  pushHistory: (entry) => ipcRenderer.invoke('deskmate:push-history', entry),
  clearHistory: () => ipcRenderer.invoke('deskmate:clear-history'),
  getAvailableBrowsers: () => ipcRenderer.invoke('deskmate:get-browsers'),
  openBrowserSearch: (payload) => ipcRenderer.invoke('deskmate:open-browser-search', payload),
  showNotification: (payload) => ipcRenderer.invoke('deskmate:notify', payload),
  checkMicPermission: () => ipcRenderer.invoke('deskmate:check-mic-permission')
});
