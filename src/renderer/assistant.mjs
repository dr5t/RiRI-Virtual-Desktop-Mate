function getBridge() {
  if (typeof window !== 'undefined' && window.deskmateAPI) {
    return window.deskmateAPI;
  }
  return null;
}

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
      if (candidate.getTime() <= now.getTime()) {
        hours += 12;
      }
    }
  }

  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  return target.toISOString();
}

function extractBrowserClause(text, fallbackBrowser = 'default') {
  let working = text.trim();
  let browser = fallbackBrowser;
  let explicitBrowser = false;

  const leadingMatch = working.match(/^open\s+(brave|chrome|google\s+chrome|safari|default\s+browser)\s+(?:and\s+|to\s+)?(.+)$/i);
  if (leadingMatch) {
    browser = normalizeBrowserName(leadingMatch[1]);
    working = leadingMatch[2].trim();
    explicitBrowser = true;
  }

  const trailingMatch = working.match(/^(.+?)\s+(?:in|on|using|with)\s+(brave|chrome|google\s+chrome|safari|default\s+browser)$/i);
  if (trailingMatch) {
    browser = normalizeBrowserName(trailingMatch[2]);
    working = trailingMatch[1].trim();
    explicitBrowser = true;
  }

  return { browser, text: working, explicitBrowser };
}

function normalizeBrowserName(name) {
  const clean = String(name || '').trim().toLowerCase();
  if (clean.includes('brave')) return 'brave';
  if (clean.includes('chrome')) return 'chrome';
  if (clean.includes('safari')) return 'safari';
  return 'default';
}

export function parseCommand(rawText, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const preferredBrowser = options.preferredBrowser || 'default';
  const original = String(rawText || '').trim();
  const normalized = original.replace(/[.!?]+$/g, '').trim();

  if (!normalized) {
    return { type: 'empty', raw: original };
  }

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

  const noteMatch =
    normalized.match(/^(?:save|take|add|create|write|make)\s+(?:a\s+)?note(?:\s+(?:about|on|that|:))?\s+(.+)$/i) ||
    normalized.match(/^note\s*[:\-]\s*(.+)$/i);
  if (noteMatch) {
    const noteText = noteMatch[1].trim();
    if (noteText) {
      return { type: 'save_note', text: noteText, raw: original };
    }
  }

  const remindRelativeFront = normalized.match(/^remind\s+me\s+(in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))\s+to\s+(.+)$/i);
  if (remindRelativeFront) {
    const dueAt = parseDueTime(remindRelativeFront[1], now);
    const title = remindRelativeFront[2].trim();
    if (title && dueAt) {
      return { type: 'create_reminder', title, dueAt, raw: original };
    }
  }

  const remindMatch = normalized.match(/^(?:remind\s+me\s+to|(?:add|create|set)\s+(?:a\s+)?(?:reminder|task)(?:\s+to)?)\s+(.+)$/i);
  if (remindMatch) {
    const body = remindMatch[1].trim();
    const tailTimeMatch = body.match(/^(.+?)\s+((?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?(?:\s+today)?|in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))$/i);
    if (tailTimeMatch) {
      const title = tailTimeMatch[1].trim();
      const dueAt = parseDueTime(tailTimeMatch[2], now);
      if (title && dueAt) {
        return { type: 'create_reminder', title, dueAt, raw: original };
      }
      if (title && !dueAt) {
        return {
          type: 'unsupported',
          raw: original,
          reason: `Could not understand the reminder time "${tailTimeMatch[2]}". Try e.g. "at 6:30 PM" or "in 15 minutes".`
        };
      }
    }
    if (body) {
      return { type: 'create_reminder', title: body, dueAt: null, raw: original };
    }
  }

  const { browser, text: withoutBrowser, explicitBrowser } = extractBrowserClause(normalized, preferredBrowser);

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

  if (explicitBrowser && /^(?:open\s+)?(?:brave|chrome|google\s+chrome|safari|default\s+browser)$/i.test(normalized)) {
    return {
      type: 'unsupported',
      raw: original,
      reason: 'Include what you want to search for, e.g. "Open Brave and search YouTube for lo-fi study music."'
    };
  }

  return {
    type: 'unsupported',
    raw: original,
    reason: 'Command not recognized locally. Try "help" to see supported voice and typed commands.'
  };
}

export async function getAvailableBrowsers() {
  const bridge = getBridge();
  if (!bridge) {
    return [{ id: 'default', label: 'Default Browser', available: true, path: 'browser-fallback' }];
  }
  return bridge.getAvailableBrowsers();
}

export async function openBrowserSearch({ browser = 'default', site = 'web', query }) {
  const bridge = getBridge();
  if (!bridge) {
    return {
      ok: false,
      code: 'NO_DESKTOP_BRIDGE',
      fallbackAvailable: false,
      error: 'Desktop browser launcher is available only in the DeskMate Electron app.'
    };
  }
  return bridge.openBrowserSearch({ browser, site, query });
}

export async function saveNote(note) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.saveNote(note);
}

export async function deleteNote(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.deleteNote(id);
}

export async function createReminder({ title, dueAt = null }) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.createTask({ title, dueAt });
}

export async function listTasks() {
  const bridge = getBridge();
  if (!bridge) return [];
  const state = await bridge.loadState();
  return state.tasks || [];
}

export async function completeTask(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.toggleTask(id);
}

export async function deleteTask(id) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.deleteTask(id);
}

export async function saveSettings(settings) {
  const bridge = getBridge();
  if (!bridge) throw new Error('Desktop storage bridge unavailable.');
  return bridge.saveSettings(settings);
}

export async function updateCommandHistory(entry) {
  const bridge = getBridge();
  if (!bridge) return [];
  return bridge.pushHistory(entry);
}

export function speakResponse(text, { enabled = true, synth = typeof window !== 'undefined' ? window.speechSynthesis : null, onStart, onEnd } = {}) {
  if (!enabled || !text || !synth || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  try {
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    if (onStart) utterance.onstart = onStart;
    if (onEnd) {
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
    }
    synth.speak(utterance);
    return true;
  } catch {
    if (onEnd) onEnd();
    return false;
  }
}

export function startListening({
  onListeningChange,
  onInterim,
  onTranscript,
  onError
} = {}) {
  const RecognitionCtor =
    typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  if (!RecognitionCtor) {
    const message = 'Speech recognition is not supported in this desktop runtime. Use the typed command bar below.';
    if (onError) onError({ code: 'UNSUPPORTED', message });
    return { started: false, stop() {} };
  }

  const recognition = new RecognitionCtor();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finished = false;
  let receivedTranscript = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    if (onListeningChange) onListeningChange(false);
  };

  recognition.onstart = () => {
    if (onListeningChange) onListeningChange(true);
  };

  recognition.onresult = (event) => {
    let interimText = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) finalText += piece;
      else interimText += piece;
    }
    if (interimText && onInterim) onInterim(interimText.trim());
    if (finalText.trim()) {
      receivedTranscript = true;
      finish();
      if (onTranscript) onTranscript(finalText.trim());
    }
  };

  recognition.onerror = (event) => {
    finish();
    const code = event?.error || 'unknown';
    const messages = {
      'not-allowed': 'Microphone permission was denied. Enable mic access in System Settings or use typed commands.',
      'service-not-allowed': 'Speech recognition service is blocked in this Electron runtime. Use the typed command bar below.',
      'audio-capture': 'No microphone input was detected. Check your audio input or type your command below.',
      network: 'Browser speech recognition requires speech service connectivity unavailable here. Type your command below.',
      'no-speech': 'No speech was detected. Click the mic to try again or type your command.'
    };
    if (onError) {
      onError({
        code,
        message: messages[code] || `Voice input stopped (${code}). Type your command below.`
      });
    }
  };

  recognition.onend = () => {
    const wasFinished = finished;
    finish();
    if (!wasFinished && !receivedTranscript && onError) {
      onError({ code: 'no-speech', message: 'Listening ended with no command captured. Try again or type a command.' });
    }
  };

  try {
    recognition.start();
    return {
      started: true,
      stop() {
        try {
          recognition.stop();
        } catch {}
        finish();
      }
    };
  } catch (err) {
    finish();
    if (onError) {
      onError({
        code: 'START_FAILED',
        message: `Could not start voice capture: ${err.message}. Use the typed command bar below.`
      });
    }
    return { started: false, stop() {} };
  }
}

export function formatDueTime(isoString) {
  if (!isoString) return 'Anytime today';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Anytime today';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export async function executeCommand(intent, deps = {}) {
  const now = deps.now instanceof Date ? deps.now : new Date();
  const actions = {
    openBrowserSearch: deps.openBrowserSearch || openBrowserSearch,
    saveNote: deps.saveNote || saveNote,
    createReminder: deps.createReminder || createReminder,
    listTasks: deps.listTasks || listTasks
  };

  switch (intent.type) {
    case 'empty':
      return {
        ok: false,
        intent: 'empty',
        message: 'Enter a command or click the mic to speak.',
        speakText: null
      };

    case 'time': {
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const msg = `Current time is ${timeStr}.`;
      return { ok: true, intent: 'time', message: msg, speakText: msg };
    }

    case 'date': {
      const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      const msg = `Today is ${dateStr}.`;
      return { ok: true, intent: 'date', message: msg, speakText: msg };
    }

    case 'help': {
      const msg =
        'Supported commands: search YouTube or the web in Brave, Chrome, Safari, or Default browser; save notes; add tasks or reminders with a time; ask for time, date, or today’s tasks.';
      return {
        ok: true,
        intent: 'help',
        openHelp: true,
        message: msg,
        speakText: 'You can search YouTube or the web in Brave or Chrome, save notes, set reminders, or check your tasks and time.'
      };
    }

    case 'list_tasks': {
      const tasks = await actions.listTasks();
      const pending = tasks.filter((t) => !t.completed);
      const msg =
        tasks.length === 0
          ? 'Today’s board is empty. Add a task or say "Remind me to finish DBMS at 6:30 PM."'
          : `You have ${pending.length} pending task${pending.length === 1 ? '' : 's'} out of ${tasks.length} on Today’s board.`;
      return {
        ok: true,
        intent: 'list_tasks',
        focusView: 'tasks',
        message: msg,
        speakText: msg
      };
    }

    case 'save_note': {
      const result = await actions.saveNote({ text: intent.text });
      const msg = `Saved note: "${result.note.text}".`;
      return {
        ok: true,
        intent: 'save_note',
        notes: result.notes,
        message: msg,
        speakText: 'Note saved.'
      };
    }

    case 'create_reminder': {
      const result = await actions.createReminder({ title: intent.title, dueAt: intent.dueAt });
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

    case 'open_browser_search': {
      const launch = await actions.openBrowserSearch({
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
      return {
        ok: true,
        intent: 'open_browser_search',
        message: msg,
        speakText: spoken
      };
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
