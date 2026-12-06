const fs = require('node:fs');
const path = require('node:path');

const LOCAL_CHAT_MODEL = {
  id: 'qwen2.5-1.5b-instruct-q4_k_m',
  name: 'Qwen 2.5 1.5B Instruct (Q4_K_M)',
  filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
  url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  sizeBytes: 1117320736,
  sizeLabel: '1.04 GiB (~1.12 GB)',
  storageLabel: '~1.2 GB free disk',
  ramLabel: '~2.0 GB RAM (Metal/CPU)',
  license: 'Apache-2.0',
  languages: 'English, Hindi, Hinglish'
};

const SYSTEM_PROMPT = [
  'You are DeskMate, a concise, helpful desktop voice assistant.',
  'Reply in 1 to 3 clear spoken-friendly sentences using plain text without Markdown symbols.',
  'Match the user language cleanly (English, Hindi in Devanagari, or Romanized Hinglish).',
  'DeskMate OS actions, reminders, notes, and browser searches are handled separately by the command router; never claim you executed a command, modified files, or opened apps.'
].join(' ');

function findInstalledModelPath(searchDirs) {
  for (const dir of searchDirs) {
    if (!dir) continue;
    const candidate = path.join(dir, 'llm', LOCAL_CHAT_MODEL.filename);
    if (fs.existsSync(candidate)) {
      try {
        const st = fs.statSync(candidate);
        if (st.size > 100 * 1024 * 1024) return candidate;
      } catch {}
    }
  }
  return null;
}

function createLocalLlmManager({
  searchDirs = [],
  onProgress,
  fetchFn = globalThis.fetch,
  modelSpec = LOCAL_CHAT_MODEL,
  minValidBytes = 100 * 1024 * 1024
} = {}) {
  let downloadController = null;
  let state = 'missing';
  let errorMessage = '';
  let receivedBytes = 0;
  let totalBytes = modelSpec.sizeBytes;
  let llamaInstance = null;
  let loadedModel = null;
  let loadedPath = null;

  function targetDir() {
    if (process.env.DESKMATE_MODELS_DIR) return process.env.DESKMATE_MODELS_DIR;
    const valid = searchDirs.filter(Boolean);
    return valid[valid.length - 1] || path.join(process.cwd(), 'models');
  }

  function resolveExistingPath() {
    for (const dir of searchDirs) {
      if (!dir) continue;
      const candidate = path.join(dir, 'llm', modelSpec.filename);
      if (fs.existsSync(candidate)) {
        try {
          if (fs.statSync(candidate).size >= minValidBytes) return candidate;
        } catch {}
      }
    }
    return null;
  }

  function getStatus() {
    const existing = resolveExistingPath();
    if (existing && state !== 'downloading') {
      state = 'ready';
      errorMessage = '';
      receivedBytes = fs.statSync(existing).size;
      totalBytes = receivedBytes;
    } else if (!existing && state === 'ready') {
      state = 'missing';
      receivedBytes = 0;
      totalBytes = modelSpec.sizeBytes;
    }
    const percent = totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
    return {
      state,
      modelPath: existing,
      receivedBytes,
      totalBytes,
      percent,
      error: errorMessage,
      model: modelSpec
    };
  }

  function emit() {
    if (onProgress) onProgress(getStatus());
  }

  function validateModelUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const local = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      return parsed.protocol === 'https:' || (local && parsed.protocol === 'http:');
    } catch {
      return false;
    }
  }

  async function startDownload() {
    if (state === 'downloading') return getStatus();
    const existing = resolveExistingPath();
    if (existing) {
      state = 'ready';
      emit();
      return getStatus();
    }
    if (!validateModelUrl(modelSpec.url)) {
      state = 'error';
      errorMessage = 'Invalid model download URL.';
      emit();
      return getStatus();
    }

    const destPath = path.join(targetDir(), 'llm', modelSpec.filename);
    const partPath = `${destPath}.part`;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    try {
      const st = fs.statfsSync(path.dirname(destPath));
      const freeBytes = Number(st.bavail) * Number(st.bsize);
      if (Number.isFinite(freeBytes) && freeBytes < modelSpec.sizeBytes + 100 * 1024 * 1024) {
        state = 'error';
        errorMessage = 'Insufficient disk space for Qwen 2.5 1.5B (~1.2 GB free required).';
        emit();
        return getStatus();
      }
    } catch {}
    try { fs.unlinkSync(partPath); } catch {}

    downloadController = new AbortController();
    state = 'downloading';
    errorMessage = '';
    receivedBytes = 0;
    totalBytes = modelSpec.sizeBytes;
    emit();

    let writer = null;
    try {
      const res = await fetchFn(modelSpec.url, { redirect: 'follow', signal: downloadController.signal });
      if (!res.ok || !res.body) {
        throw new Error(`Download failed (HTTP ${res.status || 'network'}).`);
      }
      const headerLen = Number(res.headers?.get?.('content-length') || 0);
      if (headerLen > 0) totalBytes = headerLen;

      writer = fs.createWriteStream(partPath, { mode: 0o644 });
      const reader = res.body.getReader();
      let lastEmit = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          receivedBytes += value.byteLength;
          if (!writer.write(Buffer.from(value))) {
            await new Promise((r) => writer.once('drain', r));
          }
          const now = Date.now();
          if (now - lastEmit >= 180) {
            lastEmit = now;
            emit();
          }
        }
      }

      await new Promise((resolve, reject) => {
        writer.end(() => resolve());
        writer.on('error', reject);
      });

      const finalSize = fs.statSync(partPath).size;
      if (finalSize < minValidBytes) {
        throw new Error('Downloaded model file is incomplete.');
      }

      fs.renameSync(partPath, destPath);
      state = 'ready';
      receivedBytes = finalSize;
      totalBytes = finalSize;
      emit();
      return getStatus();
    } catch (err) {
      if (writer) {
        try { writer.destroy(); } catch {}
      }
      try { fs.unlinkSync(partPath); } catch {}
      const aborted = downloadController?.signal?.aborted || err?.name === 'AbortError';
      state = aborted ? 'cancelled' : 'error';
      errorMessage = aborted ? 'Model download cancelled.' : (err?.message || 'Model download failed.');
      receivedBytes = 0;
      emit();
      return getStatus();
    } finally {
      downloadController = null;
    }
  }

  function cancelDownload() {
    if (downloadController) {
      downloadController.abort();
      return { ok: true };
    }
    if (state === 'downloading') {
      state = 'cancelled';
      emit();
    }
    return { ok: true };
  }

  async function ensureLoaded() {
    const modelPath = resolveExistingPath();
    if (!modelPath) {
      throw new Error('Built-in local AI model is not installed.');
    }
    if (loadedModel && loadedPath === modelPath) {
      return loadedModel;
    }
    if (loadedModel) {
      await loadedModel.dispose().catch(() => {});
      loadedModel = null;
    }
    const { getLlama } = await import('node-llama-cpp');
    if (!llamaInstance) {
      llamaInstance = await getLlama();
    }
    loadedModel = await llamaInstance.loadModel({ modelPath });
    loadedPath = modelPath;
    return loadedModel;
  }

  async function answerQuestion({ prompt, history = [] } = {}) {
    const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 500) : '';
    if (!cleanPrompt) {
      return { ok: false, error: 'Prompt is empty.' };
    }
    const status = getStatus();
    if (status.state !== 'ready') {
      return { ok: false, code: 'MODEL_MISSING', error: 'Built-in local AI model is not downloaded yet.' };
    }

    let context = null;
    try {
      const model = await ensureLoaded();
      const { LlamaChatSession } = await import('node-llama-cpp');
      context = await model.createContext({ contextSize: 2048 });
      const initialChatHistory = [
        { type: 'system', text: SYSTEM_PROMPT }
      ];
      const turns = Array.isArray(history) ? history.slice(-6) : [];
      let pendingUser = null;
      for (const item of turns) {
        if (!item || typeof item.text !== 'string') continue;
        const text = item.text.trim().slice(0, 400);
        if (!text) continue;
        if (item.role === 'user') {
          pendingUser = text;
        } else if (item.role === 'assistant' && pendingUser) {
          initialChatHistory.push({ type: 'user', text: pendingUser });
          initialChatHistory.push({ type: 'model', response: [text] });
          pendingUser = null;
        }
      }

      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt: SYSTEM_PROMPT
      });
      if (initialChatHistory.length > 1) {
        session.setChatHistory(initialChatHistory);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const reply = await session.prompt(cleanPrompt, {
          maxTokens: 160,
          temperature: 0.4,
          signal: controller.signal
        });
        const cleanReply = String(reply || '').replace(/\s+/g, ' ').trim().slice(0, 400);
        if (!cleanReply) {
          return { ok: false, error: 'Local AI model returned an empty answer.' };
        }
        return {
          ok: true,
          reply: cleanReply,
          modelName: modelSpec.name
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        ok: false,
        error: err?.name === 'AbortError' ? 'Local AI answer timed out.' : 'Local AI inference failed.'
      };
    } finally {
      if (context) {
        await context.dispose().catch(() => {});
      }
    }
  }

  async function dispose() {
    cancelDownload();
    if (loadedModel) {
      await loadedModel.dispose().catch(() => {});
      loadedModel = null;
      loadedPath = null;
    }
  }

  return {
    getStatus,
    startDownload,
    cancelDownload,
    answerQuestion,
    dispose
  };
}

module.exports = {
  LOCAL_CHAT_MODEL,
  findInstalledModelPath,
  createLocalLlmManager
};
