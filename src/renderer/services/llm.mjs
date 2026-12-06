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
  'chat_reply',
  'unsupported'
]);

const SYSTEM_PROMPT = [
  'You are DeskMate assistant. Output ONLY valid JSON, no markdown or extra text.',
  'Never output shell commands, scripts, or file paths.',
  'Allowed types: open_app, open_browser_search, save_note, create_reminder, list_tasks, media_control, time, date, help, chat_reply, unsupported.',
  'Use chat_reply only for short natural conversation or general Q&A (under 240 chars): {"type":"chat_reply","reply":"..."}',
  'Action schemas:',
  '{"type":"open_app","appName":"notes|calculator|terminal|vscode|spotify|music|finder|settings|brave|chrome|safari|edge|firefox"}',
  '{"type":"open_browser_search","browser":"brave|chrome|safari|edge|firefox|default","site":"youtube|web","query":"...","isMusicIntent":false}',
  '{"type":"save_note","text":"..."}',
  '{"type":"create_reminder","title":"...","timeText":"6:30 PM"}',
  '{"type":"media_control","action":"play_pause|play|pause|next|previous|mute|unmute|volume_up|volume_down"}',
  '{"type":"list_tasks"} | {"type":"time"} | {"type":"date"} | {"type":"help"}'
].join('\n');

export function validateLlmEndpoint(rawEndpoint) {
  const endpoint = String(rawEndpoint || '').trim();
  if (!endpoint || /[\x00-\x1f\x7f\\]/.test(endpoint)) return null;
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
    return isLocal ? { url: parsedUrl.toString(), origin: parsedUrl.origin, isLocal: true } : null;
  }
  if (parsedUrl.protocol === 'https:') {
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|fc|fd|fe80|::ffff:)/i.test(bareHost)) {
      return null;
    }
    return { url: parsedUrl.toString(), origin: parsedUrl.origin, isLocal };
  }
  return null;
}

export async function detectLocalOllama({ endpoint = 'http://127.0.0.1:11434/api/generate', fetchFn = globalThis.fetch } = {}) {
  const checked = validateLlmEndpoint(endpoint);
  if (!checked || !checked.isLocal) return { detected: false, models: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetchFn(`${checked.origin}/api/tags`, { signal: controller.signal });
    if (!res.ok) return { detected: false, models: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    return { detected: true, models };
  } catch {
    return { detected: false, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function proposeIntentWithLLM(text, config = {}, { fetchFn = globalThis.fetch } = {}) {
  if (!config.llmEnabled || !config.llmEndpoint) return null;
  const checked = validateLlmEndpoint(config.llmEndpoint);
  if (!checked) return null;

  const isOpenAiCompat = checked.url.includes('/chat/completions');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (config.llmApiKey && typeof config.llmApiKey === 'string') {
      headers.Authorization = `Bearer ${config.llmApiKey.replace(/[\r\n\0]/g, '').trim()}`;
    }
    const payload = isOpenAiCompat
      ? {
          model: config.llmModel || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: String(text).slice(0, 400) }
          ]
        }
      : {
          model: config.llmModel || 'llama3.2:3b',
          prompt: `${SYSTEM_PROMPT}\nUser: ${String(text).slice(0, 400)}`,
          stream: false,
          format: 'json'
        };

    const res = await fetchFn(checked.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = isOpenAiCompat
      ? String(data?.choices?.[0]?.message?.content || '')
      : String(data?.response || '');
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !ALLOWED_LLM_TYPES.has(parsed.type)) {
      return null;
    }
    if (parsed.type === 'chat_reply') {
      const reply = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 260) : '';
      return reply ? { type: 'chat_reply', reply } : null;
    }
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
