function isValidCloudEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.trim() || /[\x00-\x1f\x7f]/.test(endpoint)) return false;
  try {
    const parsed = new URL(endpoint.trim());
    if (parsed.username !== '' || parsed.password !== '') return false;
    const host = parsed.hostname.toLowerCase();
    const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    const isLocal = bareHost === '127.0.0.1' || bareHost === 'localhost' || bareHost === '::1';
    if (parsed.protocol === 'http:') return isLocal;
    if (parsed.protocol !== 'https:') return false;
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|fc|fd|fe80|::ffff:)/.test(bareHost)) return false;
    return true;
  } catch {
    return false;
  }
}

function getCloudStatus(settings = {}) {
  if (!settings.cloudEnabled || !isValidCloudEndpoint(settings.cloudEndpoint)) {
    return {
      configured: false,
      status: 'unavailable',
      message: 'Cloud fallback unavailable (not configured). Local reminders still run while DeskMate is open.'
    };
  }
  return {
    configured: true,
    status: 'ready',
    endpoint: settings.cloudEndpoint,
    emailConfigured: Boolean(settings.cloudEmail),
    whatsappOptedIn: Boolean(settings.cloudWhatsappOptIn && settings.cloudWhatsapp)
  };
}

async function syncCloudReminders(store, fetchFn = globalThis.fetch) {
  const state = store.loadState();
  const settings = state.settings;
  const status = getCloudStatus(settings);
  if (!status.configured) {
    return { ok: false, configured: false, tasks: state.tasks, message: status.message };
  }

  const optedInTasks = state.tasks.filter((t) => t.cloudSync);
  const headers = { 'Content-Type': 'application/json' };
  if (settings.cloudToken) {
    headers.Authorization = `Bearer ${settings.cloudToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetchFn(`${settings.cloudEndpoint.replace(/\/$/, '')}/api/tasks/sync`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        timezone: 'Asia/Kolkata',
        recipient: {
          email: settings.cloudEmail || '',
          whatsapp: settings.cloudWhatsapp || '',
          whatsappOptIn: Boolean(settings.cloudWhatsappOptIn)
        },
        tasks: optedInTasks.map((t) => ({
          id: t.id,
          title: t.title,
          dueAt: t.dueAt,
          completed: t.completed,
          cloudChannels: t.cloudChannels,
          updatedAt: t.updatedAt
        }))
      })
    });

    if (!res.ok) {
      return {
        ok: false,
        configured: true,
        tasks: state.tasks,
        message: `Cloud sync failed (HTTP ${res.status}). Local reminders stay active.`
      };
    }

    const body = await res.json();
    const updatedTasks = store.applyCloudTasks(body.tasks || []);
    return {
      ok: true,
      configured: true,
      syncedCount: optedInTasks.length,
      tasks: updatedTasks,
      message: `Synced ${optedInTasks.length} opted-in cloud reminder${optedInTasks.length === 1 ? '' : 's'}.`
    };
  } catch {
    return {
      ok: false,
      configured: true,
      tasks: state.tasks,
      message: 'Cloud server is unreachable right now. Local reminders stay active.'
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  isValidCloudEndpoint,
  getCloudStatus,
  syncCloudReminders
};
