const path = require('node:path');
const {
  APP_LABELS,
  BROWSER_LABELS,
  findFirstExisting,
  execFilePromise
} = require('./shared');

function winCandidates(subpaths) {
  const local = process.env.LOCALAPPDATA || '';
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const roots = [pf, pf86, local, path.join(sysRoot, 'System32'), sysRoot].filter(Boolean);
  const out = [];
  for (const root of roots) {
    for (const sub of subpaths) {
      out.push(path.join(root, sub));
    }
  }
  return out;
}

const WIN_APP_PATHS = {
  brave: [path.join('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')],
  chrome: [path.join('Google', 'Chrome', 'Application', 'chrome.exe')],
  edge: [path.join('Microsoft', 'Edge', 'Application', 'msedge.exe')],
  firefox: [path.join('Mozilla Firefox', 'firefox.exe')],
  notes: ['notepad.exe'],
  calculator: ['calc.exe'],
  terminal: [path.join('WindowsApps', 'Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'wt.exe'), 'cmd.exe'],
  vscode: [path.join('Programs', 'Microsoft VS Code', 'Code.exe'), path.join('Microsoft VS Code', 'Code.exe')],
  spotify: [path.join('Spotify', 'Spotify.exe')],
  music: [path.join('Windows Media Player', 'wmplayer.exe')],
  finder: ['explorer.exe']
};

function createWin32Adapter(deps = {}) {
  const exists = deps.existsSync;
  const runFile = deps.execFile || execFilePromise;

  function resolveAppPath(appId) {
    const subpaths = WIN_APP_PATHS[appId];
    if (!subpaths) return null;
    return findFirstExisting(winCandidates(subpaths), exists);
  }

  return {
    platform: 'win32',

    detectBrowsers() {
      return ['brave', 'chrome', 'edge', 'firefox', 'default'].map((id) => {
        const resolved = id === 'default' ? 'system-default' : resolveAppPath(id);
        return {
          id,
          label: BROWSER_LABELS[id],
          available: Boolean(resolved),
          path: resolved
        };
      });
    },

    detectApps() {
      return Object.keys(WIN_APP_PATHS).map((id) => {
        const resolved = resolveAppPath(id);
        return {
          id,
          label: id === 'finder' ? 'File Explorer' : id === 'notes' ? 'Notepad' : APP_LABELS[id],
          available: Boolean(resolved),
          path: resolved
        };
      });
    },

    async openUrlInBrowser(browserId, url, openExternal) {
      if (browserId === 'default') {
        await openExternal(url);
        return { ok: true, browser: 'default', browserLabel: 'Default Browser' };
      }
      if (browserId === 'safari') {
        return {
          ok: false,
          code: 'BROWSER_NOT_INSTALLED',
          fallbackAvailable: true,
          error: 'Safari is not available on Windows. Open in your default browser instead?'
        };
      }
      const resolved = resolveAppPath(browserId);
      const label = BROWSER_LABELS[browserId] || browserId;
      if (!resolved) {
        return {
          ok: false,
          code: 'BROWSER_NOT_INSTALLED',
          fallbackAvailable: true,
          error: `${label} was not found on this Windows PC. Open in your default browser instead?`
        };
      }
      await runFile(resolved, [url]);
      return { ok: true, browser: browserId, browserLabel: label };
    },

    async openApp(appId) {
      const label = appId === 'finder' ? 'File Explorer' : appId === 'notes' ? 'Notepad' : APP_LABELS[appId] || appId;
      const resolved = resolveAppPath(appId);
      if (!resolved) {
        return {
          ok: false,
          code: 'APP_NOT_INSTALLED',
          error: `${label} was not found on this Windows PC.`
        };
      }
      await runFile(resolved, []);
      return { ok: true, appId, label };
    },

    async controlMedia(action) {
      const keyCharMap = {
        play_pause: 179,
        play: 179,
        pause: 179,
        next: 176,
        previous: 177,
        mute: 173,
        unmute: 173,
        volume_up: 175,
        volume_down: 174
      };
      const code = keyCharMap[action];
      if (!code) {
        return { ok: false, code: 'UNSUPPORTED_MEDIA_ACTION', error: `Unsupported media action: ${action}` };
      }
      const psScript = `(New-Object -ComObject WScript.Shell).SendKeys([char]${code})`;
      await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript]);
      return {
        ok: true,
        action,
        confirmedPlayback: false,
        message: `Sent Windows media key (${action.replace('_', ' ')}). Check your media player for status.`
      };
    }
  };
}

module.exports = { createWin32Adapter };
