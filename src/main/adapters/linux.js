const {
  APP_LABELS,
  BROWSER_LABELS,
  findFirstExisting,
  execFilePromise
} = require('./shared');

const LINUX_BINARIES = {
  brave: ['/usr/bin/brave-browser', '/usr/bin/brave', '/snap/bin/brave'],
  chrome: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
  firefox: ['/usr/bin/firefox', '/snap/bin/firefox'],
  edge: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'],
  notes: ['/usr/bin/gedit', '/usr/bin/gnome-text-editor', '/usr/bin/kate', '/usr/bin/mousepad'],
  calculator: ['/usr/bin/gnome-calculator', '/usr/bin/kcalc', '/usr/bin/galculator'],
  terminal: ['/usr/bin/gnome-terminal', '/usr/bin/konsole', '/usr/bin/xfce4-terminal', '/usr/bin/xterm'],
  vscode: ['/usr/bin/code', '/snap/bin/code'],
  spotify: ['/usr/bin/spotify', '/snap/bin/spotify'],
  music: ['/usr/bin/rhythmbox', '/usr/bin/vlc'],
  finder: ['/usr/bin/nautilus', '/usr/bin/dolphin', '/usr/bin/thunar', '/usr/bin/xdg-open'],
  settings: ['/usr/bin/gnome-control-center', '/usr/bin/systemsettings']
};

function createLinuxAdapter(deps = {}) {
  const exists = deps.existsSync;
  const runFile = deps.execFile || execFilePromise;

  function resolveAppPath(appId) {
    const candidates = LINUX_BINARIES[appId];
    if (!candidates) return null;
    return findFirstExisting(candidates, exists);
  }

  return {
    platform: 'linux',

    detectBrowsers() {
      return ['brave', 'chrome', 'firefox', 'edge', 'default'].map((id) => {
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
      return Object.keys(LINUX_BINARIES).map((id) => {
        const resolved = resolveAppPath(id);
        return {
          id,
          label: APP_LABELS[id],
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
          error: 'Safari is not available on Linux. Open in your default browser instead?'
        };
      }
      const resolved = resolveAppPath(browserId);
      const label = BROWSER_LABELS[browserId] || browserId;
      if (!resolved) {
        return {
          ok: false,
          code: 'BROWSER_NOT_INSTALLED',
          fallbackAvailable: true,
          error: `${label} was not found on this Linux system. Open in your default browser instead?`
        };
      }
      await runFile(resolved, [url]);
      return { ok: true, browser: browserId, browserLabel: label };
    },

    async openApp(appId) {
      const label = APP_LABELS[appId] || appId;
      const resolved = resolveAppPath(appId);
      if (!resolved) {
        return {
          ok: false,
          code: 'APP_NOT_INSTALLED',
          error: `${label} was not found in standard Linux paths.`
        };
      }
      await runFile(resolved, []);
      return { ok: true, appId, label };
    },

    async controlMedia(action) {
      if (action === 'mute' || action === 'unmute' || action === 'volume_up' || action === 'volume_down') {
        const pactl = findFirstExisting(['/usr/bin/pactl', '/usr/local/bin/pactl'], exists);
        if (!pactl) {
          return { ok: false, code: 'UNSUPPORTED_MEDIA_CONTROL', error: 'PulseAudio/PipeWire pactl was not found on this Linux system.' };
        }
        const argsMap = {
          mute: ['set-sink-mute', '@DEFAULT_SINK@', '1'],
          unmute: ['set-sink-mute', '@DEFAULT_SINK@', '0'],
          volume_up: ['set-sink-volume', '@DEFAULT_SINK@', '+10%'],
          volume_down: ['set-sink-volume', '@DEFAULT_SINK@', '-10%']
        };
        await runFile(pactl, argsMap[action]);
        return { ok: true, action, confirmedPlayback: false, message: `Updated Linux audio (${action.replace('_', ' ')}).` };
      }

      const playerctl = findFirstExisting(['/usr/bin/playerctl', '/usr/local/bin/playerctl'], exists);
      if (!playerctl) {
        return {
          ok: false,
          code: 'UNSUPPORTED_MEDIA_CONTROL',
          error: 'Install playerctl on Linux to control media playback from DeskMate.'
        };
      }

      const verbMap = {
        play_pause: 'play-pause',
        play: 'play',
        pause: 'pause',
        next: 'next',
        previous: 'previous'
      };
      const verb = verbMap[action];
      if (!verb) {
        return { ok: false, code: 'UNSUPPORTED_MEDIA_ACTION', error: `Unsupported media action: ${action}` };
      }

      try {
        await runFile(playerctl, [verb]);
        const { stdout } = await runFile(playerctl, ['status']);
        const state = stdout.toLowerCase();
        return {
          ok: true,
          action,
          playerState: state,
          confirmedPlayback: state === 'playing',
          message: `Media player status: ${state}.`
        };
      } catch {
        return {
          ok: false,
          code: 'NO_ACTIVE_PLAYER',
          error: 'No active MPRIS media player found via playerctl.'
        };
      }
    }
  };
}

module.exports = { createLinuxAdapter };
