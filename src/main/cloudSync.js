function isValidCloudEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.trim()) return false;
  try {
    const parsed = new URL(endpoint.trim());
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal);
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
  } catch (err) {
    return {
      ok: false,
      configured: true,
      tasks: state.tasks,
      message: `Cloud server unreachable (${err?.message || 'network error'}). Local reminders stay active.`
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  getCloudStatus,
  syncCloudReminders
};
