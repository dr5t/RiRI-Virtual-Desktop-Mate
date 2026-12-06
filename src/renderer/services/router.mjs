const ALLOWED_BROWSERS = new Set(['brave', 'chrome', 'safari', 'edge', 'firefox', 'default']);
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

const KNOWN_APPS = [
  'brave browser',
  'google chrome',
  'microsoft edge',
  'visual studio code',
  'system settings',
  'system preferences',
  'apple music',
  'vs code',
  'calculator',
  'terminal',
  'spotify',
  'firefox',
  'notepad',
  'explorer',
  'settings',
  'finder',
  'vscode',
  'safari',
  'chrome',
  'brave',
  'notes',
  'music',
  'files',
  'edge',
  'calc',
  'code'
];

export function parseDueTime(rawTime, now = new Date()) {
  const input = String(rawTime || '').trim();
  if (!input) return null;

  const relMatch = input.match(/^in\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs)$/i);
  if (relMatch) {
    const amount = Number.parseInt(relMatch[1], 10);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1440) return null;
    const unit = relMatch[2].toLowerCase();
    const multiplier = unit.startsWith('h') ? 3600000 : 60000;
    return new Date(now.getTime() + amount * multiplier).toISOString();
  }

  const clockMatch = input.match(/^(?:at|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?:\s+today)?$/i);
  if (!clockMatch) return null;

  let hours = Number.parseInt(clockMatch[1], 10);
  const minutes = clockMatch[2] ? Number.parseInt(clockMatch[2], 10) : 0;
  const meridiem = clockMatch[3] ? clockMatch[3].replace(/\./g, '').toLowerCase() : '';

  if (minutes < 0 || minutes > 59) return null;

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  } else {
    if (hours < 0 || hours > 23) return null;
    if (hours >= 1 && hours <= 11) {
      const candidate = new Date(now);
      candidate.setHours(hours, minutes, 0, 0);
      if (candidate.getTime() <= now.getTime()) hours += 12;
    }
  }

  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  return target.toISOString();
}

export function formatDueTime(isoString) {
  if (!isoString) return 'Anytime today';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Anytime today';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function normalizeBrowserName(name) {
  const clean = String(name || '').trim().toLowerCase();
  if (clean.includes('brave')) return 'brave';
  if (clean.includes('chrome')) return 'chrome';
  if (clean.includes('safari')) return 'safari';
  if (clean.includes('edge')) return 'edge';
  if (clean.includes('firefox')) return 'firefox';
  return 'default';
}

function extractBrowserClause(text, fallbackBrowser = 'default') {
  let working = text.trim();
  let browser = fallbackBrowser;
  let explicitBrowser = false;

  const leadingMatch = working.match(
    /^open\s+(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox|default\s+browser)\s+(?:and\s+|to\s+)?(.+)$/i
  );
  if (leadingMatch) {
    browser = normalizeBrowserName(leadingMatch[1]);
    working = leadingMatch[2].trim();
    explicitBrowser = true;
  }

  const trailingMatch = working.match(
    /^(.+?)\s+(?:in|on|using|with)\s+(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox|default\s+browser)$/i
  );
  if (trailingMatch) {
    browser = normalizeBrowserName(trailingMatch[2]);
    working = trailingMatch[1].trim();
    explicitBrowser = true;
  }

  return { browser, text: working, explicitBrowser };
}

export function parseCommand(rawText, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const preferredBrowser = options.preferredBrowser || 'default';
  const original = String(rawText || '').trim();
  const normalized = original.replace(/[.!?]+$/g, '').trim();

  if (!normalized) return { type: 'empty', raw: original };

  if (/^(help|commands|what\s+can\s+you\s+do|show\s+commands|guide)$/i.test(normalized)) {
    return { type: 'help', raw: original };
  }

  if (/^(?:what(?:'s|\s+is)?\s+(?:the\s+)?(?:current\s+)?time(?:\s+is\s+it)?|what\s+time\s+is\s+it|time\s+now|tell\s+(?:me\s+)?(?:the\s+)?time|current\s+time|time)$/i.test(normalized)) {
    return { type: 'time', raw: original };
  }

  if (/^(?:what(?:'s|\s+is)?\s+(?:today'?s\s+)?date(?:\s+today)?|current\s+date|today'?s\s+date|what\s+day\s+is\s+it|date)$/i.test(normalized)) {
    return { type: 'date', raw: original };
  }

  if (/^(?:(?:show|list|view|open|what\s+are)\s+(?:my\s+)?(?:today'?s\s+)?(?:tasks|reminders|to-?do|board)|tasks|reminders|today'?s\s+tasks)$/i.test(normalized)) {
    return { type: 'list_tasks', raw: original };
  }

  if (/^(?:clear|delete)\s+(?:all\s+)?(?:command\s+)?(?:history|log)$/i.test(normalized)) {
    return {
      type: 'clear_history',
      requiresConfirmation: true,
      confirmationPrompt: 'Clear all saved command history?',
      raw: original
    };
  }

  if (/^(?:delete|clear)\s+all\s+notes$/i.test(normalized)) {
    return {
      type: 'clear_notes',
      requiresConfirmation: true,
      confirmationPrompt: 'Delete all saved local notes?',
      raw: original
    };
  }

  if (/^(?:pause|stop)\s+(?:the\s+)?(?:music|media|song|track|playback)$/i.test(normalized)) {
    return { type: 'media_control', action: 'pause', raw: original };
  }
  if (/^(?:resume|unpause)\s+(?:the\s+)?(?:music|media|song|track|playback)$/i.test(normalized)) {
    return { type: 'media_control', action: 'play', raw: original };
  }
  if (/^(?:play\/?pause|toggle\s+(?:music|playback|media))$/i.test(normalized)) {
    return { type: 'media_control', action: 'play_pause', raw: original };
  }
  if (/^(?:next|skip)\s+(?:track|song|music)$/i.test(normalized) || /^skip$/i.test(normalized)) {
    return { type: 'media_control', action: 'next', raw: original };
  }
  if (/^(?:previous|prev|last)\s+(?:track|song)$/i.test(normalized)) {
    return { type: 'media_control', action: 'previous', raw: original };
  }
  if (/^mute(?:\s+(?:volume|audio|sound|system))?$/i.test(normalized)) {
    return { type: 'media_control', action: 'mute', raw: original };
  }
  if (/^unmute(?:\s+(?:volume|audio|sound|system))?$/i.test(normalized)) {
    return { type: 'media_control', action: 'unmute', raw: original };
  }
  if (/^(?:volume\s+up|turn\s+up\s+(?:the\s+)?volume|louder)$/i.test(normalized)) {
    return { type: 'media_control', action: 'volume_up', raw: original };
  }
  if (/^(?:volume\s+down|turn\s+down\s+(?:the\s+)?volume|quieter)$/i.test(normalized)) {
    return { type: 'media_control', action: 'volume_down', raw: original };
  }

  const noteMatch =
    normalized.match(/^(?:save|take|add|create|write|make)\s+(?:a\s+)?note(?:\s+(?:about|on|that|:))?\s+(.+)$/i) ||
    normalized.match(/^note\s*[:\-]\s*(.+)$/i);
  if (noteMatch && noteMatch[1].trim()) {
    return { type: 'save_note', text: noteMatch[1].trim(), raw: original };
  }

  const remindRelativeFront = normalized.match(/^remind\s+me\s+(in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))\s+to\s+(.+)$/i);
  if (remindRelativeFront) {
    const dueAt = parseDueTime(remindRelativeFront[1], now);
    const title = remindRelativeFront[2].trim();
    if (title && dueAt) return { type: 'create_reminder', title, dueAt, raw: original };
  }

  const remindMatch = normalized.match(/^(?:remind\s+me\s+to|(?:add|create|set)\s+(?:a\s+)?(?:reminder|task)(?:\s+to)?)\s+(.+)$/i);
  if (remindMatch) {
    const body = remindMatch[1].trim();
    const tailTimeMatch = body.match(/^(.+?)\s+((?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?(?:\s+today)?|in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))$/i);
    if (tailTimeMatch) {
      const title = tailTimeMatch[1].trim();
      const dueAt = parseDueTime(tailTimeMatch[2], now);
      if (title && dueAt) return { type: 'create_reminder', title, dueAt, raw: original };
      if (title && !dueAt) {
        return {
          type: 'unsupported',
          raw: original,
          reason: `Could not understand the reminder time "${tailTimeMatch[2]}". Try e.g. "at 6:30 PM" or "in 15 minutes".`
        };
      }
    }
    if (body) return { type: 'create_reminder', title: body, dueAt: null, raw: original };
  }

  const openAppMatch = normalized.match(/^(?:open|launch|start)\s+(.+)$/i);
  if (openAppMatch) {
    const target = openAppMatch[1].trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+app$/, '');
    const matchedKnown = KNOWN_APPS.find((name) => name === target);
    if (matchedKnown && !/\b(?:and|search|youtube)\b/i.test(normalized)) {
      return { type: 'open_app', appName: matchedKnown, raw: original };
    }
    if (!/\b(?:and|search|youtube|for)\b/i.test(normalized) && target.split(/\s+/).length <= 3) {
      return { type: 'open_app', appName: target, raw: original };
    }
  }

  const { browser, text: withoutBrowser } = extractBrowserClause(normalized, preferredBrowser);

  if (/^play\s+music$/i.test(withoutBrowser)) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'youtube',
      query: 'study music',
      isMusicIntent: true,
      raw: original
    };
  }

  const playMatch = withoutBrowser.match(/^play\s+(.+?)(?:\s+on\s+youtube)?$/i);
  if (playMatch && playMatch[1].trim()) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'youtube',
      query: playMatch[1].trim(),
      isMusicIntent: true,
      raw: original
    };
  }

  const ytMatch =
    withoutBrowser.match(/^(?:open\s+youtube\s+(?:and\s+)?search(?:\s+for)?|search\s+(?:on\s+)?youtube\s+(?:for\s+)?|youtube\s+search(?:\s+for)?|open\s+youtube\s+(?:for\s+)?)\s*(.+)$/i) ||
    withoutBrowser.match(/^search\s+(?:for\s+)?(.+?)\s+on\s+youtube$/i);
  if (ytMatch && ytMatch[1].trim()) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'youtube',
      query: ytMatch[1].trim(),
      isMusicIntent: false,
      raw: original
    };
  }

  const webMatch = withoutBrowser.match(/^(?:search\s+(?:the\s+web\s+|google\s+)?(?:for\s+)?|google\s+|look\s+up\s+)(.+)$/i);
  if (webMatch && webMatch[1].trim()) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'web',
      query: webMatch[1].trim(),
      isMusicIntent: false,
      raw: original
    };
  }

  return {
    type: 'unsupported',
    raw: original,
    reason: 'Command not recognized locally. Try "help" to see supported commands.'
  };
}

export function validateIntent(intent, options = {}) {
  if (!intent || typeof intent !== 'object') return { type: 'unsupported', reason: 'Invalid intent.' };
  const now = options.now instanceof Date ? options.now : new Date();

  switch (intent.type) {
    case 'empty':
    case 'help':
    case 'time':
    case 'date':
    case 'list_tasks':
      return intent;
    case 'clear_history':
    case 'clear_notes':
      return {
        ...intent,
        requiresConfirmation: true,
        confirmationPrompt: intent.confirmationPrompt || `Confirm ${intent.type.replace('_', ' ')}?`
      };
    case 'open_app': {
      const appName = typeof intent.appName === 'string' ? intent.appName.trim().slice(0, 60) : '';
      return appName ? { type: 'open_app', appName, raw: intent.raw || appName } : { type: 'unsupported' };
    }
    case 'media_control': {
      return ALLOWED_MEDIA_ACTIONS.has(intent.action)
        ? { type: 'media_control', action: intent.action, raw: intent.raw || intent.action }
        : { type: 'unsupported', reason: 'Unsupported media control action.' };
    }
    case 'save_note': {
      const text = typeof intent.text === 'string' ? intent.text.trim().slice(0, 2000) : '';
      return text ? { type: 'save_note', text, raw: intent.raw || text } : { type: 'unsupported' };
    }
    case 'create_reminder': {
      const title = typeof intent.title === 'string' ? intent.title.trim().slice(0, 200) : '';
      if (!title) return { type: 'unsupported' };
      const dueAt = intent.dueAt || (intent.timeText ? parseDueTime(intent.timeText, now) : null);
      return { type: 'create_reminder', title, dueAt, raw: intent.raw || title };
    }
    case 'open_browser_search': {
      const query = typeof intent.query === 'string' ? intent.query.trim().slice(0, 300) : '';
      const browser = ALLOWED_BROWSERS.has(intent.browser) ? intent.browser : 'default';
      const site = intent.site === 'youtube' ? 'youtube' : 'web';
      if (!query) return { type: 'unsupported' };
      return {
        type: 'open_browser_search',
        browser,
        site,
        query,
        isMusicIntent: Boolean(intent.isMusicIntent),
        raw: intent.raw || query
      };
    }
    default:
      return {
        type: 'unsupported',
        raw: intent.raw || '',
        reason: intent.reason || 'Unsupported command.'
      };
  }
}

export async function executeCommand(rawIntent, deps = {}) {
  const now = deps.now instanceof Date ? deps.now : new Date();
  const intent = validateIntent(rawIntent, { now });

  if (intent.requiresConfirmation && !deps.confirmed) {
    return {
      ok: true,
      pendingConfirmation: true,
      intent: intent.type,
      confirmIntent: intent,
      message: intent.confirmationPrompt,
      speakText: null
    };
  }

  switch (intent.type) {
    case 'empty':
      return { ok: false, intent: 'empty', message: 'Enter a command or enable voice.', speakText: null };

    case 'time': {
      const msg = `Current time is ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
      return { ok: true, intent: 'time', message: msg, speakText: msg };
    }

    case 'date': {
      const msg = `Today is ${now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`;
      return { ok: true, intent: 'date', message: msg, speakText: msg };
    }

    case 'help': {
      const msg =
        'Supported commands: open desktop apps, search YouTube or the web in Brave/Chrome/Safari/Edge/Firefox, save notes, set reminders, check date/time/tasks, and control media.';
      return {
        ok: true,
        intent: 'help',
        openHelp: true,
        message: msg,
        speakText: 'You can open apps, search YouTube or the web, save notes, set reminders, check tasks and time, or control media.'
      };
    }

    case 'list_tasks': {
      const tasks = await deps.listTasks();
      const pending = tasks.filter((t) => !t.completed);
      const msg =
        tasks.length === 0
          ? 'Today’s board is empty. Add a task or say "Remind me to finish DBMS at 6:30 PM."'
          : `You have ${pending.length} pending task${pending.length === 1 ? '' : 's'} out of ${tasks.length} on Today’s board.`;
      return { ok: true, intent: 'list_tasks', focusView: 'tasks', message: msg, speakText: msg };
    }

    case 'save_note': {
      const result = await deps.saveNote({ text: intent.text });
      const msg = `Saved note: "${result.note.text}".`;
      return { ok: true, intent: 'save_note', notes: result.notes, message: msg, speakText: 'Note saved.' };
    }

    case 'clear_notes': {
      const notes = await deps.clearNotes();
      return { ok: true, intent: 'clear_notes', notes, message: 'Cleared all saved notes.', speakText: 'All notes cleared.' };
    }

    case 'clear_history': {
      const history = await deps.clearHistory();
      return { ok: true, intent: 'clear_history', history, message: 'Command log cleared.', speakText: 'Command log cleared.' };
    }

    case 'create_reminder': {
      const result = await deps.createReminder({ title: intent.title, dueAt: intent.dueAt });
      const whenLabel = result.task.dueAt ? ` for ${formatDueTime(result.task.dueAt)}` : '';
      const msg = `Added task "${result.task.title}"${whenLabel} to Today’s board.`;
      return {
        ok: true,
        intent: 'create_reminder',
        tasks: result.tasks,
        message: msg,
        speakText: `Reminder added${whenLabel}: ${result.task.title}.`
      };
    }

    case 'open_app': {
      const launch = await deps.openApp(intent.appName);
      if (!launch.ok) {
        return { ok: false, intent: 'open_app', message: launch.error, speakText: null };
      }
      const msg = `Opened ${launch.label}.`;
      return { ok: true, intent: 'open_app', message: msg, speakText: msg };
    }

    case 'media_control': {
      const res = await deps.controlMedia(intent.action);
      if (!res.ok) {
        return { ok: false, intent: 'media_control', message: res.error, speakText: null };
      }
      return {
        ok: true,
        intent: 'media_control',
        message: res.message,
        speakText: res.message
      };
    }

    case 'open_browser_search': {
      const launch = await deps.openBrowserSearch({
        browser: intent.browser,
        site: intent.site,
        query: intent.query
      });
      if (!launch.ok) {
        return {
          ok: false,
          intent: 'open_browser_search',
          message: launch.error,
          fallbackSearch: launch.fallbackAvailable
            ? { browser: 'default', site: intent.site, query: intent.query, url: launch.url }
            : null,
          speakText: null
        };
      }
      const siteLabel = intent.site === 'youtube' ? 'YouTube' : 'web';
      const msg = intent.isMusicIntent
        ? `Opened YouTube search results for "${intent.query}" in ${launch.browserLabel}. Pick a track to start playback.`
        : `Opened ${siteLabel} search for "${intent.query}" in ${launch.browserLabel}.`;
      const spoken = intent.isMusicIntent
        ? `Opened YouTube results for ${intent.query} in ${launch.browserLabel}.`
        : `Opened ${siteLabel} search in ${launch.browserLabel}.`;
      return { ok: true, intent: 'open_browser_search', message: msg, speakText: spoken };
    }

    default:
      return {
        ok: false,
        intent: 'unsupported',
        message: intent.reason || 'Unsupported command. Type "help" to view available commands.',
        speakText: null
      };
  }
}
