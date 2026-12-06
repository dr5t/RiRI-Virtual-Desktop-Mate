const os = require('node:os');
const path = require('node:path');
const {
  APP_LABELS,
  BROWSER_LABELS,
  findFirstExisting,
  execFilePromise
} = require('./shared');

function macAppDirs() {
  return ['/Applications', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')];
}

function macCandidates(bundleNames) {
  const list = [];
  for (const dir of macAppDirs()) {
    for (const name of bundleNames) {
      list.push(path.join(dir, name));
    }
  }
  return list;
}

const MAC_APP_BUNDLES = {
  brave: ['Brave Browser.app'],
  chrome: ['Google Chrome.app'],
  safari: ['Safari.app'],
  edge: ['Microsoft Edge.app'],
  firefox: ['Firefox.app'],
  notes: ['Notes.app'],
  calculator: ['Calculator.app'],
  terminal: ['Terminal.app'],
  vscode: ['Visual Studio Code.app'],
  spotify: ['Spotify.app'],
  music: ['Music.app'],
  finder: ['Finder.app'],
  settings: ['System Settings.app', 'System Preferences.app']
};

function createDarwinAdapter(deps = {}) {
  const exists = deps.existsSync;
  const runFile = deps.execFile || execFilePromise;

  function resolveAppPath(appId) {
    if (appId === 'finder') return '/System/Library/CoreServices/Finder.app';
    const bundles = MAC_APP_BUNDLES[appId];
    if (!bundles) return null;
    return findFirstExisting(macCandidates(bundles), exists);
  }

  return {
    platform: 'darwin',

    detectBrowsers() {
      return ['brave', 'chrome', 'safari', 'default'].map((id) => {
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
      return Object.keys(MAC_APP_BUNDLES).map((id) => {
        const resolved = resolveAppPath(id);
        return {
          id,
          label: id === 'finder' ? 'Finder' : APP_LABELS[id],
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
      const resolved = resolveAppPath(browserId);
      const label = BROWSER_LABELS[browserId] || browserId;
      if (!resolved) {
        return {
          ok: false,
          code: 'BROWSER_NOT_INSTALLED',
          fallbackAvailable: true,
          error: `${label} is not installed on this Mac. Open in your default browser instead?`
        };
      }
      await runFile('/usr/bin/open', ['-a', resolved, url]);
      return { ok: true, browser: browserId, browserLabel: label };
    },

    async openApp(appId) {
      const resolved = resolveAppPath(appId);
      const label = appId === 'finder' ? 'Finder' : APP_LABELS[appId] || appId;
      if (!resolved) {
        return {
          ok: false,
          code: 'APP_NOT_INSTALLED',
          error: `${label} is not installed in Applications on this Mac.`
        };
      }
      await runFile('/usr/bin/open', ['-a', resolved]);
      return { ok: true, appId, label };
    },

    async controlMedia(action) {
      if (action === 'mute') {
        await runFile('/usr/bin/osascript', ['-e', 'set volume with output muted']);
        return { ok: true, action, confirmedPlayback: false, message: 'Muted Mac output volume.' };
      }
      if (action === 'unmute') {
        await runFile('/usr/bin/osascript', ['-e', 'set volume without output muted']);
        return { ok: true, action, confirmedPlayback: false, message: 'Unmuted Mac output volume.' };
      }
      if (action === 'volume_up' || action === 'volume_down') {
        const delta = action === 'volume_up' ? '+ 10' : '- 10';
        await runFile('/usr/bin/osascript', [
          '-e',
          `set volume output volume ((output volume of (get volume settings)) ${delta})`
        ]);
        return {
          ok: true,
          action,
          confirmedPlayback: false,
          message: action === 'volume_up' ? 'Increased Mac volume.' : 'Decreased Mac volume.'
        };
      }

      const verbMap = {
        play_pause: 'playpause',
        play: 'play',
        pause: 'pause',
        next: 'next track',
        previous: 'previous track'
      };
      const verb = verbMap[action];
      if (!verb) {
        return { ok: false, code: 'UNSUPPORTED_MEDIA_ACTION', error: `Unsupported media action: ${action}` };
      }

      const script = [
        'tell application "System Events"',
        '  set spotifyUp to exists (processes where name is "Spotify")',
        '  set musicUp to exists (processes where name is "Music")',
        'end tell',
        'if spotifyUp then',
        `  tell application "Spotify" to ${verb}`,
        '  tell application "Spotify" to return "Spotify:" & (player state as text)',
        'else if musicUp then',
        `  tell application "Music" to ${verb}`,
        '  tell application "Music" to return "Music:" & (player state as text)',
        'else',
        '  return "NONE"',
        'end if'
      ].join('\n');

      const { stdout } = await runFile('/usr/bin/osascript', ['-e', script]);
      if (!stdout || stdout === 'NONE') {
        return {
          ok: false,
          code: 'NO_ACTIVE_PLAYER',
          error: 'No running Spotify or Music player was detected on macOS. Open Spotify or Apple Music first.'
        };
      }
      const [player, state] = stdout.split(':');
      const confirmedPlaying = state === 'playing';
      return {
        ok: true,
        action,
        player,
        playerState: state || 'unknown',
        confirmedPlayback: confirmedPlaying,
        message: `${player} is now ${state || action}.`
      };
    }
  };
}

module.exports = { createDarwinAdapter };
