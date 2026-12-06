const fs = require('node:fs');
const { execFile } = require('node:child_process');

const ALLOWED_BROWSERS = new Set(['brave', 'chrome', 'safari', 'edge', 'firefox', 'default']);
const ALLOWED_SEARCH_HOSTS = new Set(['www.youtube.com', 'www.google.com']);
const ALLOWED_MEDIA_ACTIONS = new Set([
  'play_pause',
  'pause',
  'play',
  'next',
  'previous',
  'mute',
  'unmute',
  'volume_up',
  'volume_down'
]);

const APP_ALIASES = {
  brave: 'brave',
  'brave browser': 'brave',
  chrome: 'chrome',
  'google chrome': 'chrome',
  safari: 'safari',
  edge: 'edge',
  'microsoft edge': 'edge',
  firefox: 'firefox',
  notes: 'notes',
  notepad: 'notes',
  calculator: 'calculator',
  calc: 'calculator',
  terminal: 'terminal',
  console: 'terminal',
  vscode: 'vscode',
  'vs code': 'vscode',
  'visual studio code': 'vscode',
  code: 'vscode',
  spotify: 'spotify',
  music: 'music',
  'apple music': 'music',
  finder: 'finder',
  files: 'finder',
  explorer: 'finder',
  settings: 'settings',
  'system settings': 'settings',
  'system preferences': 'settings'
};

const APP_LABELS = {
  brave: 'Brave',
  chrome: 'Chrome',
  safari: 'Safari',
  edge: 'Edge',
  firefox: 'Firefox',
  notes: 'Notes',
  calculator: 'Calculator',
  terminal: 'Terminal',
  vscode: 'VS Code',
  spotify: 'Spotify',
  music: 'Music',
  finder: 'Files',
  settings: 'Settings'
};

const BROWSER_LABELS = {
  brave: 'Brave',
  chrome: 'Chrome',
  safari: 'Safari',
  edge: 'Edge',
  firefox: 'Firefox',
  default: 'Default Browser'
};

function findFirstExisting(candidates, existsFn = fs.existsSync) {
  for (const candidate of candidates) {
    if (candidate && existsFn(candidate)) return candidate;
  }
  return null;
}

function execFilePromise(command, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 8000, ...options }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
      } else {
        resolve({ stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
      }
    });
  });
}

function buildSearchUrl({ site, query }) {
  const cleanQuery = typeof query === 'string' ? query.trim() : '';
  if (!cleanQuery || cleanQuery.length > 300) {
    throw new Error('Search query must be between 1 and 300 characters.');
  }
  if (site !== 'youtube' && site !== 'web') {
    throw new Error('Unsupported search destination.');
  }
  const encoded = encodeURIComponent(cleanQuery);
  const rawUrl =
    site === 'youtube'
      ? `https://www.youtube.com/results?search_query=${encoded}`
      : `https://www.google.com/search?q=${encoded}`;
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_SEARCH_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked unsafe search URL.');
  }
  return parsed.toString();
}

function normalizeAppId(rawName) {
  const clean = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:the\s+|app\s+)/i, '')
    .replace(/\s+app$/i, '');
  return APP_ALIASES[clean] || null;
}

module.exports = {
  ALLOWED_BROWSERS,
  ALLOWED_SEARCH_HOSTS,
  ALLOWED_MEDIA_ACTIONS,
  APP_LABELS,
  BROWSER_LABELS,
  findFirstExisting,
  execFilePromise,
  buildSearchUrl,
  normalizeAppId
};
