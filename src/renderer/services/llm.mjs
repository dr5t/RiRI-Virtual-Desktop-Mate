const ALLOWED_LLM_TYPES = new Set([
  'open_app',
  'open_browser_search',
  'save_note',
  'create_reminder',
  'list_tasks',
  'media_control',
  'time',
  'date',
  'help',
  'unsupported'
]);

const SYSTEM_PROMPT = [
  'You are DeskMate intent classifier. Output ONLY valid JSON, no prose.',
  'Never output shell commands, scripts, or file paths.',
  'Allowed types: open_app, open_browser_search, save_note, create_reminder, list_tasks, media_control, time, date, help, unsupported.',
  'Schemas:',
  '{"type":"open_app","appName":"notes|calculator|terminal|vscode|spotify|music|finder|settings|brave|chrome|safari|edge|firefox"}',
  '{"type":"open_browser_search","browser":"brave|chrome|safari|edge|firefox|default","site":"youtube|web","query":"...","isMusicIntent":false}',
  '{"type":"save_note","text":"..."}',
  '{"type":"create_reminder","title":"...","timeText":"6:30 PM"}',
  '{"type":"media_control","action":"play_pause|play|pause|next|previous|mute|unmute|volume_up|volume_down"}',
  '{"type":"list_tasks"} | {"type":"time"} | {"type":"date"} | {"type":"help"} | {"type":"unsupported"}'
].join('\n');

export async function proposeIntentWithLLM(text, config = {}) {
  if (!config.llmEnabled || !config.llmEndpoint) return null;

  const endpoint = String(config.llmEndpoint).trim();
  if (/[\x00-\x1f\x7f\\]/.test(endpoint)) return null;
  let parsedUrl;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    return null;
  }
  if (parsedUrl.username !== '' || parsedUrl.password !== '') return null;

  const bareHost = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLocal = bareHost === '127.0.0.1' || bareHost === 'localhost' || bareHost === '::1';
  if (parsedUrl.protocol === 'http:') {
    if (!isLocal) return null;
  } else if (parsedUrl.protocol === 'https:') {
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|fc|fd|fe80|::ffff:)/i.test(bareHost)) {
      return null;
    }
  } else {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.llmModel || 'llama3.2:3b',
        prompt: `${SYSTEM_PROMPT}\nUser: ${String(text).slice(0, 300)}`,
        stream: false,
        format: 'json'
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = typeof data?.response === 'string' ? data.response : '';
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !ALLOWED_LLM_TYPES.has(parsed.type)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
