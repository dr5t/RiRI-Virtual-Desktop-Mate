const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ALLOWED_BROWSERS = new Set(['brave', 'chrome', 'safari', 'default']);
const ALLOWED_SEARCH_HOSTS = new Set(['www.youtube.com', 'www.google.com']);

function getMacAppCandidates(appNames) {
  const homeApps = path.join(os.homedir(), 'Applications');
  const roots = ['/Applications', homeApps];
  const candidates = [];
  for (const root of roots) {
    for (const name of appNames) {
      candidates.push(path.join(root, name));
    }
  }
  return candidates;
}

function findInstalledPath(browserId, platform = process.platform) {
  if (browserId === 'default') return 'system-default';
  if (platform === 'darwin') {
    const map = {
      brave: getMacAppCandidates(['Brave Browser.app']),
      chrome: getMacAppCandidates(['Google Chrome.app']),
      safari: ['/Applications/Safari.app', '/System/Applications/Safari.app']
    };
    const paths = map[browserId] || [];
    return paths.find((candidate) => fs.existsSync(candidate)) || null;
  }
  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || '';
    const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const map = {
      brave: [
        path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
      ],
      chrome: [
        path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')
      ],
      safari: []
    };
    const paths = map[browserId] || [];
    return paths.find((candidate) => fs.existsSync(candidate)) || null;
  }
  const map = {
    brave: ['/usr/bin/brave-browser', '/usr/bin/brave', '/snap/bin/brave'],
    chrome: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'],
    safari: []
  };
  const paths = map[browserId] || [];
  return paths.find((candidate) => fs.existsSync(candidate)) || null;
}

function detectInstalledBrowsers(platform = process.platform) {
  const defs = [
    { id: 'brave', label: 'Brave' },
    { id: 'chrome', label: 'Chrome' },
    { id: 'safari', label: 'Safari' },
    { id: 'default', label: 'Default Browser' }
  ];
  return defs
    .filter((item) => platform === 'darwin' || item.id !== 'safari')
    .map((item) => {
      const resolvedPath = findInstalledPath(item.id, platform);
      return {
        id: item.id,
        label: item.label,
        available: Boolean(resolvedPath),
        path: resolvedPath
      };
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
  const rawUrl = site === 'youtube'
    ? `https://www.youtube.com/results?search_query=${encoded}`
    : `https://www.google.com/search?q=${encoded}`;
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_SEARCH_HOSTS.has(parsed.hostname)) {
    throw new Error('Blocked unsafe search URL.');
  }
  return parsed.toString();
}

function execFilePromise(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 8000 }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function openBrowserSearch({ browser = 'default', site = 'web', query }, { openExternal, platform = process.platform } = {}) {
  const requestedBrowser = ALLOWED_BROWSERS.has(browser) ? browser : null;
  if (!requestedBrowser) {
    return {
      ok: false,
      code: 'INVALID_BROWSER',
      fallbackAvailable: true,
      error: 'Unsupported browser selection. Only Brave, Chrome, Safari, or the default browser are allowed.'
    };
  }

  let url;
  try {
    url = buildSearchUrl({ site, query });
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_QUERY',
      fallbackAvailable: false,
      error: err.message
    };
  }

  if (requestedBrowser === 'default') {
    try {
      await openExternal(url);
      return { ok: true, browser: 'default', browserLabel: 'Default Browser', site, query: query.trim(), url };
    } catch (err) {
      return {
        ok: false,
        code: 'DEFAULT_OPEN_FAILED',
        fallbackAvailable: false,
        url,
        error: `Could not open the default browser: ${err.message}`
      };
    }
  }

  const installedPath = findInstalledPath(requestedBrowser, platform);
  const labels = { brave: 'Brave', chrome: 'Chrome', safari: 'Safari', default: 'Default Browser' };
  const label = labels[requestedBrowser];

  if (!installedPath) {
    return {
      ok: false,
      code: 'BROWSER_NOT_INSTALLED',
      requestedBrowser,
      browserLabel: label,
      site,
      query: query.trim(),
      url,
      fallbackAvailable: true,
      error: `${label} was not found on this computer. You can open the search in your default browser instead.`
    };
  }

  try {
    if (platform === 'darwin') {
      await execFilePromise('/usr/bin/open', ['-a', installedPath, url]);
    } else {
      await execFilePromise(installedPath, [url]);
    }
    return {
      ok: true,
      browser: requestedBrowser,
      browserLabel: label,
      site,
      query: query.trim(),
      url
    };
  } catch (err) {
    return {
      ok: false,
      code: 'BROWSER_LAUNCH_FAILED',
      requestedBrowser,
      browserLabel: label,
      site,
      query: query.trim(),
      url,
      fallbackAvailable: true,
      error: `Failed to launch ${label}: ${err.message}. You can open the search in your default browser instead.`
    };
  }
}

module.exports = {
  ALLOWED_BROWSERS,
  ALLOWED_SEARCH_HOSTS,
  detectInstalledBrowsers,
  buildSearchUrl,
  openBrowserSearch
};
