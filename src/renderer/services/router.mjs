import { parseDueTimeIST, formatTimeIST, formatDateLongIST } from './time.mjs';
import { detectLanguage } from './tts.mjs';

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

const DEVANAGARI_KEYWORD_MAP = [
  [/यूट्यूब/g, 'YouTube'],
  [/ब्रेव/g, 'Brave'],
  [/क्रोम/g, 'Chrome'],
  [/सफारी/g, 'Safari'],
  [/एज/g, 'Edge'],
  [/फायरफॉक्स/g, 'Firefox'],
  [/कैलकुलेटर/g, 'Calculator'],
  [/टर्मिनल/g, 'Terminal'],
  [/स्पॉटिफाई/g, 'Spotify'],
  [/दीबिमस|दिब्यमस|दिब्यम्स|डीबीएमएस/g, 'DBMS'],
  [/नोमलाईशेशन|नॉर्मलाइज़ेशन/g, 'Normalization'],
  [/रीविजन|रेविजन/g, 'revision'],
  [/खोलो|ओपन करो/g, 'kholo'],
  [/सर्च करो|खोजो/g, 'search karo'],
  [/पानोट/g, 'par note'],
  [/नोट्स|नोट/g, 'note'],
  [/सेव करो|लिखो/g, 'save karo'],
  [/याद\s*दिल(?:ा\s*)?(?:देना|डेना)|याद्दिल\s*(?:देना|डेना)|याद\s*दिलाओ|दिला\s*देना|रिमाइंडर/g, 'yaad dila dena'],
  [/आज/g, 'aaj'],
  [/मेरे|मेरा/g, 'mere'],
  [/क्या/g, 'kya'],
  [/टास्क|काम/g, 'tasks'],
  [/पेंडिंग/g, 'pending'],
  [/बताओ|बता/g, 'bata'],
  [/हैं|है/g, 'hain'],
  [/शाम|साम/g, 'shaam'],
  [/सुबह/g, 'subah'],
  [/दोपहर/g, 'dopahar'],
  [/रात/g, 'raat'],
  [/भाजे|बजे/g, 'baje'],
  [/मिनट/g, 'minute'],
  [/बाद/g, 'baad'],
  [/पर/g, 'par'],
  [/में/g, 'mein'],
  [/और/g, 'aur'],
  [/तारीख|डेट/g, 'date'],
  [/समय|टाइम/g, 'time'],
  [/पूरा करो|कम्प्लीट करो/g, 'complete karo']
];

function normalizeSpeechText(text) {
  let out = String(text || '').trim();
  if (/[\u0600-\u06FF]/.test(out)) {
    out = out
      .replace(/ابھی/g, 'abhi')
      .replace(/کیا/g, 'kya')
      .replace(/سمے|وقت/g, 'time')
      .replace(/ہو[\u00C0-\u024F\s]*ہے|ہے/g, 'hai')
      .replace(/میرے|میرا/g, 'mere')
      .replace(/آج/g, 'aaj')
      .replace(/کام/g, 'tasks')
      .replace(/ہیں/g, 'hain');
  }
  if (/[\u0900-\u097F]/.test(out)) {
    for (const [pattern, replacement] of DEVANAGARI_KEYWORD_MAP) {
      out = out.replace(pattern, replacement);
    }
  }
  return out
    .replace(/^(?:hey\s+)?riri[,:\s]+/i, '')
    .replace(/^(?:and\s+search\s+(?:for\s+)?)?(brave|chrome|safari|edge|firefox)\s*(?:k(?:h)?olo|color|kolo)\b/i, '$1 kholo')
    .replace(/\byoutube\s+(?:pa|par|pe)\s*lo[\s-]*(?:fi|fee)\b/gi, 'youtube par lo-fi')
    .replace(/\byoutube\s+pa\s*lo[\s-]*(?:fi|fee)\b/gi, 'youtube par lo-fi')
    .replace(/\bsearch\s+(?:carro|kuro)\b/gi, 'search karo')
    .replace(/\bpa+no[td]e\b/gi, 'par note')
    .replace(/\bper\s+no[td]e\s+save(?:\s+(?:karo|carro))?\b/gi, 'par note save karo')
    .replace(/\bshamsix\b/gi, 'shaam 6')
    .replace(/\b(?:shyam|shams)\b(?=\s+\d{1,2}\s*(?::\d{2})?\s*(?:bhaje|bhajya|bajya|baje|bje)\b)/gi, 'shaam')
    .replace(/\b(?:bhaje|bhajya|bhajye|bajya)\b/gi, 'baje')
    .replace(/\bbhajyeyad\s*diladena\b/gi, 'baje yaad dila dena')
    .replace(/\byaa?d\s*dill?a(?:\s*d[eo]na?)?/gi, 'yaad dila dena')
    .replace(/\b(\d{1,2})\s*o'?clock,?\s*(?:yaad\s+)?dila\s*dena\b/gi, '$1 baje yaad dila dena')
    .replace(/[.!?।]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isStopConversationPhrase(text) {
  const clean = String(text || '')
    .toLowerCase()
    .replace(/^(?:hey\s+)?riri[,:\s]+/i, '')
    .replace(/[.!?।]+$/g, '')
    .trim();
  return /^(?:stop|stop\s+listening|that'?s\s+all|that\s+is\s+all|nothing\s+else|done|exit|cancel|bye|goodbye|bas(?:\s+ho\s+gaya)?|ho\s+gaya|theek\s+hai|band\s+karo)$/i.test(
    clean
  );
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

  const leadingEn = working.match(
    /^open\s+(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox|default\s+browser)\s+(?:and\s+|to\s+)?(.+)$/i
  );
  if (leadingEn) {
    browser = normalizeBrowserName(leadingEn[1]);
    working = leadingEn[2].trim();
    explicitBrowser = true;
  }

  const leadingHi = working.match(
    /^(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox)\s+(?:kholo|open\s+karo)\s+(?:(?:aur|or)\s+)?(.+)$/i
  );
  if (leadingHi) {
    browser = normalizeBrowserName(leadingHi[1]);
    working = leadingHi[2].trim();
    explicitBrowser = true;
  }

  const leadingInHi = working.match(
    /^(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox)\s+(?:mein|me|par)\s+(.+)$/i
  );
  if (leadingInHi) {
    browser = normalizeBrowserName(leadingInHi[1]);
    working = leadingInHi[2].trim();
    explicitBrowser = true;
  }

  const trailingMatch = working.match(
    /^(.+?)\s+(?:in|on|using|with|mein|me)\s+(brave|chrome|google\s+chrome|safari|edge|microsoft\s+edge|firefox|default\s+browser)$/i
  );
  if (trailingMatch) {
    browser = normalizeBrowserName(trailingMatch[2]);
    working = trailingMatch[1].trim();
    explicitBrowser = true;
  }

  return { browser, text: working, explicitBrowser };
}

export function parseDueTime(rawTime, now = new Date()) {
  return parseDueTimeIST(rawTime, now);
}

export function formatDueTime(isoString) {
  return formatTimeIST(isoString);
}

export function parseCommand(rawText, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const preferredBrowser = options.preferredBrowser || 'default';
  const original = String(rawText || '').trim();
  const replyLang = detectLanguage(original);
  const normalized = normalizeSpeechText(original);

  if (!normalized) return { type: 'empty', raw: original, replyLang };

  if (/^(help|commands|what\s+can\s+you\s+do|show\s+commands|guide|madad|kya\s+kar\s+sakte\s+ho)$/i.test(normalized)) {
    return { type: 'help', raw: original, replyLang };
  }

  if (
    /^(?:what(?:'s|\s+is)?\s+(?:the\s+)?(?:current\s+)?time(?:\s+is\s+it)?|what\s+time\s+is\s+it|time\s+now|tell\s+(?:me\s+)?(?:the\s+)?time|current\s+time|time|abhi\s+kya\s+time\s+(?:hua\s+hai|hai)|kya\s+time\s+hua\s+hai|time\s+bata(?:o)?)$/i.test(
      normalized
    )
  ) {
    return { type: 'time', raw: original, replyLang };
  }

  if (
    /^(?:what(?:'s|\s+is)?\s+(?:today'?s\s+)?date(?:\s+today)?|current\s+date|today'?s\s+date|what\s+day\s+is\s+it|date|aaj\s+(?:ki\s+)?(?:date|tarikh)\s+(?:kya\s+hai)?|aaj\s+kya\s+din\s+hai)$/i.test(
      normalized
    )
  ) {
    return { type: 'date', raw: original, replyLang };
  }

  if (
    /^(?:(?:show|list|view|open|what\s+are)\s+(?:my\s+)?(?:today'?s\s+)?(?:tasks|reminders|to-?do|board)|tasks|reminders|today'?s\s+tasks|aaj\s+(?:ke|mere|meri)\s+(?:kya\s+)?tasks?\s*(?:hain|hai|batao?)?|(?:mera|mere|meri)\s+pending\s+(?:kaam|tasks?)\s*(?:batao?|bata|dikhao)?|pending\s+(?:kaam|tasks?)\s*(?:batao?|bata)?)$/i.test(
      normalized
    )
  ) {
    const pendingOnly = /pending/i.test(normalized);
    return { type: 'list_tasks', pendingOnly, raw: original, replyLang };
  }

  const completeMatch =
    normalized.match(/^(?:complete|finish|done|mark\s+done)\s+(?:task\s+)?(.+?)(?:\s+done)?$/i) ||
    normalized.match(/^mark\s+(.+?)\s+(?:as\s+)?(?:complete|completed|done)$/i) ||
    normalized.match(/^(.+?)\s+(?:task\s+)?(?:complete\s+karo|done\s+karo|ho\s+gaya)$/i);
  if (completeMatch && completeMatch[1].trim() && !/^(?:today'?s|all|my)$/i.test(completeMatch[1].trim())) {
    return { type: 'complete_task', query: completeMatch[1].trim(), raw: original, replyLang };
  }

  if (/^(?:clear|delete)\s+(?:all\s+)?(?:command\s+)?(?:history|log)$/i.test(normalized)) {
    return {
      type: 'clear_history',
      requiresConfirmation: true,
      confirmationPrompt: 'Clear all saved command history?',
      raw: original,
      replyLang
    };
  }

  if (/^(?:delete|clear)\s+all\s+notes$/i.test(normalized)) {
    return {
      type: 'clear_notes',
      requiresConfirmation: true,
      confirmationPrompt: 'Delete all saved local notes?',
      raw: original,
      replyLang
    };
  }

  if (/^(?:pause|stop)\s+(?:the\s+)?(?:music|media|song|track|playback)$/i.test(normalized) || /^music\s+(?:pause|band)\s+karo$/i.test(normalized)) {
    return { type: 'media_control', action: 'pause', raw: original, replyLang };
  }
  if (/^(?:resume|unpause)\s+(?:the\s+)?(?:music|media|song|track|playback)$/i.test(normalized) || /^music\s+(?:resume|chalao)\s+karo$/i.test(normalized)) {
    return { type: 'media_control', action: 'play', raw: original, replyLang };
  }
  if (/^(?:play\/?pause|toggle\s+(?:music|playback|media))$/i.test(normalized)) {
    return { type: 'media_control', action: 'play_pause', raw: original, replyLang };
  }
  if (/^(?:next|skip)\s+(?:track|song|music)$/i.test(normalized) || /^(?:skip|next\s+song\s+karo)$/i.test(normalized)) {
    return { type: 'media_control', action: 'next', raw: original, replyLang };
  }
  if (/^(?:previous|prev|last)\s+(?:track|song)$/i.test(normalized)) {
    return { type: 'media_control', action: 'previous', raw: original, replyLang };
  }
  if (/^mute(?:\s+(?:volume|audio|sound|system))?$/i.test(normalized) || /^volume\s+mute\s+karo$/i.test(normalized)) {
    return { type: 'media_control', action: 'mute', raw: original, replyLang };
  }
  if (/^unmute(?:\s+(?:volume|audio|sound|system))?$/i.test(normalized)) {
    return { type: 'media_control', action: 'unmute', raw: original, replyLang };
  }
  if (/^(?:volume\s+up|turn\s+up\s+(?:the\s+)?volume|louder)$/i.test(normalized)) {
    return { type: 'media_control', action: 'volume_up', raw: original, replyLang };
  }
  if (/^(?:volume\s+down|turn\s+down\s+(?:the\s+)?volume|quieter)$/i.test(normalized)) {
    return { type: 'media_control', action: 'volume_down', raw: original, replyLang };
  }

  const noteHiMatch = normalized.match(/^(.+?)\s+(?:par|pe)\s+(?:ek\s+)?note\s+(?:save|likh|add)(?:\s*(?:karo|do))?$/i);
  if (noteHiMatch && noteHiMatch[1].trim()) {
    return { type: 'save_note', text: noteHiMatch[1].trim(), raw: original, replyLang };
  }

  const noteMatch =
    normalized.match(/^(?:save|take|add|create|write|make)\s+(?:a\s+)?note(?:\s+(?:about|on|that|:))?\s+(.+)$/i) ||
    normalized.match(/^note\s*[:\-]\s*(.+)$/i);
  if (noteMatch && noteMatch[1].trim()) {
    return { type: 'save_note', text: noteMatch[1].trim(), raw: original, replyLang };
  }

  const remindHiMatch = normalized.match(
    /^(.+?)\s+(?:(?:yaad\s+)?dila\s*(?:dena|do|de)|remind\s+kar\s*(?:dena|do)?)$/i
  );
  if (remindHiMatch) {
    const body = remindHiMatch[1].trim();
    const timeTail = body.match(
      /^(.+?)\s+((?:(?:subah|savere|dopahar|shaam|sham|raat)\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?\s*(?:baje|bje)(?:\s+ko)?|\d+\s*(?:minute|minutes|min|mins|ghante|ghanta|hour|hours|hr|hrs)\s*(?:baad|mein))$/i
    );
    if (timeTail) {
      const title = timeTail[1].replace(/[,\s]+$/g, '').trim();
      const dueAt = parseDueTimeIST(timeTail[2].replace(/\s+ko$/i, ''), now);
      if (title && dueAt) {
        return { type: 'create_reminder', title, dueAt, raw: original, replyLang };
      }
    }
    if (body) {
      return { type: 'create_reminder', title: body, dueAt: null, raw: original, replyLang };
    }
  }

  const remindRelativeFront = normalized.match(/^remind\s+me\s+(in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))\s+to\s+(.+)$/i);
  if (remindRelativeFront) {
    const dueAt = parseDueTimeIST(remindRelativeFront[1], now);
    const title = remindRelativeFront[2].trim();
    if (title && dueAt) return { type: 'create_reminder', title, dueAt, raw: original, replyLang };
  }

  const remindMatch = normalized.match(/^(?:remind\s+me\s+to|(?:add|create|set)\s+(?:a\s+)?(?:reminder|task)(?:\s+to)?)\s+(.+)$/i);
  if (remindMatch) {
    const body = remindMatch[1].trim();
    const tailTimeMatch = body.match(
      /^(.+?)\s+((?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?(?:\s+today)?|in\s+\d+\s*(?:minute|minutes|min|mins|hour|hours|hr|hrs))$/i
    );
    if (tailTimeMatch) {
      const title = tailTimeMatch[1].trim();
      const dueAt = parseDueTimeIST(tailTimeMatch[2], now);
      if (title && dueAt) return { type: 'create_reminder', title, dueAt, raw: original, replyLang };
      if (title && !dueAt) {
        return {
          type: 'unsupported',
          raw: original,
          replyLang,
          reason: `Could not understand the reminder time "${tailTimeMatch[2]}". Try e.g. "at 6:30 PM" or "shaam 6 baje".`
        };
      }
    }
    if (body) return { type: 'create_reminder', title: body, dueAt: null, raw: original, replyLang };
  }

  const openAppHiMatch = normalized.match(/^(.+?)\s+(?:kholo|open\s+karo)$/i);
  if (openAppHiMatch && !/\b(?:aur|search|youtube)\b/i.test(normalized)) {
    const target = openAppHiMatch[1].trim().toLowerCase();
    return { type: 'open_app', appName: target, raw: original, replyLang };
  }

  const openAppMatch = normalized.match(/^(?:open|launch|start)\s+(.+)$/i);
  if (openAppMatch) {
    const target = openAppMatch[1].trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+app$/, '');
    const matchedKnown = KNOWN_APPS.find((name) => name === target);
    if (matchedKnown && !/\b(?:and|search|youtube)\b/i.test(normalized)) {
      return { type: 'open_app', appName: matchedKnown, raw: original, replyLang };
    }
    if (!/\b(?:and|search|youtube|for)\b/i.test(normalized) && target.split(/\s+/).length <= 3) {
      return { type: 'open_app', appName: target, raw: original, replyLang };
    }
  }

  const { browser, text: withoutBrowser, explicitBrowser } = extractBrowserClause(normalized, preferredBrowser);

  if (/^play\s+music$/i.test(withoutBrowser) || /^music\s+(?:chalao|play\s+karo)$/i.test(withoutBrowser)) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'youtube',
      query: 'study music',
      isMusicIntent: true,
      raw: original,
      replyLang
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
      raw: original,
      replyLang
    };
  }

  const ytHiMatch = explicitBrowser
    ? withoutBrowser.match(/^youtube\s+(?:par|pe|pa)\s+(.+?)(?:\s+search(?:\s+(?:karo|kuro))?)?$/i)
    : withoutBrowser.match(/^youtube\s+(?:par|pe|pa)\s+(.+?)\s+search(?:\s+(?:karo|kuro))?$/i);
  if (ytHiMatch && ytHiMatch[1].trim()) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'youtube',
      query: ytHiMatch[1].trim(),
      isMusicIntent: false,
      raw: original,
      replyLang
    };
  }

  const webHiMatch = withoutBrowser.match(/^(.+?)\s+search\s+karo$/i);
  if (webHiMatch && webHiMatch[1].trim()) {
    return {
      type: 'open_browser_search',
      browser,
      site: 'web',
      query: webHiMatch[1].trim(),
      isMusicIntent: false,
      raw: original,
      replyLang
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
      raw: original,
      replyLang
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
      raw: original,
      replyLang
    };
  }

  return {
    type: 'unsupported',
    raw: original,
    replyLang,
    reason:
      replyLang === 'hi'
        ? 'Yeh command local rules mein match nahi hui. "Help" try karein.'
        : 'Command not recognized locally. Try "help" to see supported commands.'
  };
}

export function validateIntent(intent, options = {}) {
  if (!intent || typeof intent !== 'object') return { type: 'unsupported', reason: 'Invalid intent.' };
  const now = options.now instanceof Date ? options.now : new Date();
  const replyLang = intent.replyLang === 'hi' ? 'hi' : 'en';

  switch (intent.type) {
    case 'empty':
    case 'help':
    case 'time':
    case 'date':
      return { ...intent, replyLang };
    case 'list_tasks':
      return { type: 'list_tasks', pendingOnly: Boolean(intent.pendingOnly), raw: intent.raw || '', replyLang };
    case 'complete_task': {
      const query = typeof intent.query === 'string' ? intent.query.trim().slice(0, 120) : '';
      return query ? { type: 'complete_task', query, raw: intent.raw || query, replyLang } : { type: 'unsupported' };
    }
    case 'clear_history':
    case 'clear_notes':
      return {
        ...intent,
        replyLang,
        requiresConfirmation: true,
        confirmationPrompt: intent.confirmationPrompt || `Confirm ${intent.type.replace('_', ' ')}?`
      };
    case 'open_app': {
      const appName = typeof intent.appName === 'string' ? intent.appName.trim().slice(0, 60) : '';
      return appName ? { type: 'open_app', appName, raw: intent.raw || appName, replyLang } : { type: 'unsupported' };
    }
    case 'media_control': {
      return ALLOWED_MEDIA_ACTIONS.has(intent.action)
        ? { type: 'media_control', action: intent.action, raw: intent.raw || intent.action, replyLang }
        : { type: 'unsupported', reason: 'Unsupported media control action.', replyLang };
    }
    case 'save_note': {
      const text = typeof intent.text === 'string' ? intent.text.trim().slice(0, 2000) : '';
      return text ? { type: 'save_note', text, raw: intent.raw || text, replyLang } : { type: 'unsupported' };
    }
    case 'create_reminder': {
      const title = typeof intent.title === 'string' ? intent.title.trim().slice(0, 200) : '';
      if (!title) return { type: 'unsupported' };
      const dueAt = intent.dueAt || (intent.timeText ? parseDueTimeIST(intent.timeText, now) : null);
      return { type: 'create_reminder', title, dueAt, raw: intent.raw || title, replyLang };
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
        raw: intent.raw || query,
        replyLang
      };
    }
    case 'chat_reply': {
      const reply = typeof intent.reply === 'string' ? intent.reply.trim().slice(0, 260) : '';
      return reply ? { type: 'chat_reply', reply, raw: intent.raw || '', replyLang } : { type: 'unsupported' };
    }
    default:
      return {
        type: 'unsupported',
        raw: intent.raw || '',
        replyLang,
        reason: intent.reason || 'Unsupported command.'
      };
  }
}

export async function executeCommand(rawIntent, deps = {}) {
  const now = deps.now instanceof Date ? deps.now : new Date();
  const intent = validateIntent(rawIntent, { now });
  const hi = intent.replyLang === 'hi';

  if (intent.requiresConfirmation && !deps.confirmed) {
    return {
      ok: true,
      pendingConfirmation: true,
      intent: intent.type,
      confirmIntent: intent,
      message: intent.confirmationPrompt,
      speakText: null,
      replyLang: intent.replyLang
    };
  }

  switch (intent.type) {
    case 'empty':
      return { ok: false, intent: 'empty', message: 'Enter a command or enable voice.', speakText: null, replyLang: 'en' };

    case 'time': {
      const t = formatTimeIST(now);
      const msg = hi ? `Abhi ${t} IST ho rahe hain.` : `Current time is ${t} IST.`;
      return { ok: true, intent: 'time', message: msg, speakText: msg, replyLang: intent.replyLang };
    }

    case 'date': {
      const d = formatDateLongIST(now);
      const msg = hi ? `Aaj ${d} hai.` : `Today is ${d}.`;
      return { ok: true, intent: 'date', message: msg, speakText: msg, replyLang: intent.replyLang };
    }

    case 'help': {
      const msg =
        'Supported: English, Hinglish, and Hindi commands for tasks, reminders (IST), notes, Brave/Chrome/YouTube search, desktop apps, and media controls.';
      return {
        ok: true,
        intent: 'help',
        openHelp: true,
        message: msg,
        speakText: 'You can manage tasks, set IST reminders, save notes, search YouTube in Brave or Chrome, open apps, or control media.',
        replyLang: 'en'
      };
    }

    case 'list_tasks': {
      const tasks = await deps.listTasks();
      const pending = tasks.filter((t) => !t.completed);
      if (pending.length === 0) {
        const msg = hi
          ? 'Aaj aapka koi pending task nahi hai.'
          : 'No pending tasks on Today’s board.';
        return { ok: true, intent: 'list_tasks', focusView: 'tasks', message: msg, speakText: msg, replyLang: intent.replyLang };
      }
      const preview = pending
        .slice(0, 3)
        .map((t) => (t.dueAt ? `${t.title} (${formatTimeIST(t.dueAt)})` : t.title))
        .join(', ');
      const msg = hi
        ? `Aaj aapke ${pending.length} pending task${pending.length === 1 ? '' : 's'} hain: ${preview}.`
        : `You have ${pending.length} pending task${pending.length === 1 ? '' : 's'}: ${preview}.`;
      return { ok: true, intent: 'list_tasks', focusView: 'tasks', message: msg, speakText: msg, replyLang: intent.replyLang };
    }

    case 'complete_task': {
      const tasks = await deps.listTasks();
      const q = intent.query.toLowerCase();
      const target = tasks.find((t) => !t.completed && t.title.toLowerCase().includes(q));
      if (!target) {
        const msg = hi
          ? `"${intent.query}" naam ka koi pending task nahi mila.`
          : `No pending task matching "${intent.query}" was found.`;
        return { ok: false, intent: 'complete_task', message: msg, speakText: null, replyLang: intent.replyLang };
      }
      const res = await deps.completeTask(target.id);
      const msg = hi
        ? `Task "${target.title}" complete mark kar diya.`
        : `Marked "${target.title}" as completed.`;
      return { ok: true, intent: 'complete_task', tasks: res.tasks, message: msg, speakText: msg, replyLang: intent.replyLang };
    }

    case 'save_note': {
      const result = await deps.saveNote({ text: intent.text });
      const msg = hi
        ? `"${result.note.text}" par note save kar diya.`
        : `Saved note: "${result.note.text}".`;
      return {
        ok: true,
        intent: 'save_note',
        notes: result.notes,
        message: msg,
        speakText: hi ? 'Note save ho gaya.' : 'Note saved.',
        replyLang: intent.replyLang
      };
    }

    case 'clear_notes': {
      const notes = await deps.clearNotes();
      return { ok: true, intent: 'clear_notes', notes, message: 'Cleared all saved notes.', speakText: 'All notes cleared.', replyLang: 'en' };
    }

    case 'clear_history': {
      const history = await deps.clearHistory();
      return { ok: true, intent: 'clear_history', history, message: 'Command log cleared.', speakText: 'Command log cleared.', replyLang: 'en' };
    }

    case 'create_reminder': {
      const result = await deps.createReminder({ title: intent.title, dueAt: intent.dueAt });
      const whenLabel = result.task.dueAt ? formatTimeIST(result.task.dueAt) : '';
      const msg = hi
        ? `"${result.task.title}"${whenLabel ? ` (${whenLabel} IST)` : ''} Today's board par add kar diya.`
        : `Added task "${result.task.title}"${whenLabel ? ` for ${whenLabel} IST` : ''} to Today’s board.`;
      const spoken = hi
        ? `Reminder set kar diya${whenLabel ? `, ${whenLabel}` : ''}: ${result.task.title}.`
        : `Reminder added${whenLabel ? ` for ${whenLabel}` : ''}: ${result.task.title}.`;
      return {
        ok: true,
        intent: 'create_reminder',
        tasks: result.tasks,
        message: msg,
        speakText: spoken,
        replyLang: intent.replyLang
      };
    }

    case 'open_app': {
      const launch = await deps.openApp(intent.appName);
      if (!launch.ok) {
        return { ok: false, intent: 'open_app', message: launch.error, speakText: null, replyLang: intent.replyLang };
      }
      const msg = hi ? `${launch.label} khol diya.` : `Opened ${launch.label}.`;
      return { ok: true, intent: 'open_app', message: msg, speakText: msg, replyLang: intent.replyLang };
    }

    case 'media_control': {
      const res = await deps.controlMedia(intent.action);
      if (!res.ok) {
        return { ok: false, intent: 'media_control', message: res.error, speakText: null, replyLang: intent.replyLang };
      }
      return { ok: true, intent: 'media_control', message: res.message, speakText: res.message, replyLang: 'en' };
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
          speakText: null,
          replyLang: intent.replyLang
        };
      }
      const siteLabel = intent.site === 'youtube' ? 'YouTube' : 'web';
      let msg;
      let spoken;
      if (intent.isMusicIntent) {
        msg = hi
          ? `${launch.browserLabel} mein "${intent.query}" ke YouTube results khol diye. Track select karein.`
          : `Opened YouTube search results for "${intent.query}" in ${launch.browserLabel}. Pick a track to start playback.`;
        spoken = hi
          ? `${launch.browserLabel} mein YouTube results khol diye.`
          : `Opened YouTube results for ${intent.query} in ${launch.browserLabel}.`;
      } else {
        msg = hi
          ? `${launch.browserLabel} mein "${intent.query}" ka ${siteLabel} search khol diya.`
          : `Opened ${siteLabel} search for "${intent.query}" in ${launch.browserLabel}.`;
        spoken = msg;
      }
      return { ok: true, intent: 'open_browser_search', message: msg, speakText: spoken, replyLang: intent.replyLang };
    }

    case 'chat_reply': {
      return { ok: true, intent: 'chat_reply', message: intent.reply, speakText: intent.reply, replyLang: intent.replyLang };
    }

    default:
      return {
        ok: false,
        intent: 'unsupported',
        message: intent.reason || 'Unsupported command. Type "help" to view available commands.',
        speakText: null,
        replyLang: intent.replyLang
      };
  }
}
