const { createDarwinAdapter } = require('./darwin');
const { createWin32Adapter } = require('./win32');
const { createLinuxAdapter } = require('./linux');
const {
  ALLOWED_BROWSERS,
  ALLOWED_MEDIA_ACTIONS,
  BROWSER_LABELS,
  validateSafeSearchUrl,
  buildSearchUrl,
  normalizeAppId
} = require('./shared');

function getPlatformAdapter(platform = process.platform, deps = {}) {
  if (platform === 'darwin') return createDarwinAdapter(deps);
  if (platform === 'win32') return createWin32Adapter(deps);
  return createLinuxAdapter(deps);
}

async function openBrowserSearch({ browser = 'default', site = 'web', query }, { openExternal, adapter } = {}) {
  const activeAdapter = adapter || getPlatformAdapter();
  const requestedBrowser = typeof browser === 'string' && ALLOWED_BROWSERS.has(browser) ? browser : null;
  if (!requestedBrowser) {
    return {
      ok: false,
      code: 'INVALID_BROWSER',
      fallbackAvailable: true,
      error: 'Unsupported browser selection. Allowed: Brave, Chrome, Safari, Edge, Firefox, or Default Browser.'
    };
  }

  let url;
  try {
    url = validateSafeSearchUrl(buildSearchUrl({ site, query }));
  } catch (err) {
    return { ok: false, code: 'INVALID_QUERY', fallbackAvailable: false, error: err.message };
  }

  try {
    const result = await activeAdapter.openUrlInBrowser(requestedBrowser, url, openExternal);
    if (!result.ok) {
      return {
        ...result,
        requestedBrowser,
        browserLabel: BROWSER_LABELS[requestedBrowser] || requestedBrowser,
        site,
        query: query.trim(),
        url
      };
    }
    return {
      ok: true,
      browser: result.browser,
      browserLabel: result.browserLabel,
      site,
      query: query.trim(),
      url
    };
  } catch {
    return {
      ok: false,
      code: 'BROWSER_LAUNCH_FAILED',
      requestedBrowser,
      browserLabel: BROWSER_LABELS[requestedBrowser] || requestedBrowser,
      site,
      query: query.trim(),
      url,
      fallbackAvailable: requestedBrowser !== 'default',
      error: `Failed to launch ${BROWSER_LABELS[requestedBrowser] || requestedBrowser}. You can open in your default browser instead.`
    };
  }
}

async function launchAllowedApp(rawAppName, { adapter } = {}) {
  const activeAdapter = adapter || getPlatformAdapter();
  const appId = normalizeAppId(rawAppName);
  if (!appId) {
    return {
      ok: false,
      code: 'UNSUPPORTED_APP',
      error: 'Requested app is not in DeskMate’s supported desktop app list.'
    };
  }
  try {
    return await activeAdapter.openApp(appId);
  } catch {
    return {
      ok: false,
      code: 'APP_LAUNCH_FAILED',
      error: `Could not launch ${appId}.`
    };
  }
}

async function runMediaControl(action, { adapter } = {}) {
  const activeAdapter = adapter || getPlatformAdapter();
  if (typeof action !== 'string' || !ALLOWED_MEDIA_ACTIONS.has(action)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MEDIA_ACTION',
      error: 'Unsupported media action.'
    };
  }
  try {
    return await activeAdapter.controlMedia(action);
  } catch {
    return {
      ok: false,
      code: 'MEDIA_CONTROL_FAILED',
      error: 'Media control action could not be completed.'
    };
  }
}

module.exports = {
  getPlatformAdapter,
  openBrowserSearch,
  launchAllowedApp,
  runMediaControl,
  validateSafeSearchUrl,
  buildSearchUrl,
  normalizeAppId
};
