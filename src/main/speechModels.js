const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { textToPhonemeCodepoints, prepareMixedHinglishForSpeech } = require('./phonemizer');

const execFileAsync = promisify(execFile);

const SPEECH_PACK_SPEC = {
  id: 'speech-pack',
  name: 'Silero VAD + Whisper Base (int8)',
  sizeBytes: 208201236,
  requiredDiskBytes: 500 * 1024 * 1024,
  sizeLabel: '198.6 MiB (~208 MB)',
  storageLabel: '~445 MB free disk',
  ramLabel: '~450 MB RAM',
  license: 'MIT / Apache-2.0',
  languages: 'Wake "Hey RiRI" + EN/HI/Hinglish STT'
};

const TTS_PACK_SPEC = {
  id: 'tts-pack',
  name: 'Piper Female Voices (Amy EN + Priyamvada HI)',
  sizeBytes: 134464356,
  requiredDiskBytes: 200 * 1024 * 1024,
  sizeLabel: '128.2 MiB (~134 MB)',
  storageLabel: '~160 MB free disk',
  ramLabel: '~180 MB RAM',
  license: 'MIT',
  languages: 'English (US) & Hindi (IN) offline neural'
};

function checkFreeDiskSpace(dirPath, requiredBytes) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const st = fs.statfsSync(dirPath);
    const freeBytes = Number(st.bavail) * Number(st.bsize);
    if (Number.isFinite(freeBytes) && freeBytes < requiredBytes) {
      const needMb = Math.ceil(requiredBytes / 1048576);
      const haveMb = Math.floor(freeBytes / 1048576);
      return { ok: false, error: `Insufficient disk space: need ${needMb} MiB free, only ${haveMb} MiB available.` };
    }
  } catch {}
  return { ok: true };
}

function isNonEmptyFile(filePath, minBytes = 1024) {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).size >= minBytes;
  } catch {
    return false;
  }
}

function resolveSpeechPackReady(searchDirs) {
  for (const root of searchDirs) {
    if (!root) continue;
    const vadOk = isNonEmptyFile(path.join(root, 'silero_vad.onnx'), 100 * 1024);
    const smallDir = path.join(root, 'whisper', 'sherpa-onnx-whisper-small');
    const baseDir = path.join(root, 'whisper', 'sherpa-onnx-whisper-base');
    const smallOk =
      isNonEmptyFile(path.join(smallDir, 'small-encoder.int8.onnx'), 1024 * 1024) &&
      isNonEmptyFile(path.join(smallDir, 'small-decoder.int8.onnx'), 1024 * 1024) &&
      isNonEmptyFile(path.join(smallDir, 'small-tokens.txt'), 1024);
    const baseOk =
      isNonEmptyFile(path.join(baseDir, 'base-encoder.int8.onnx'), 1024 * 1024) &&
      isNonEmptyFile(path.join(baseDir, 'base-decoder.int8.onnx'), 1024 * 1024) &&
      isNonEmptyFile(path.join(baseDir, 'base-tokens.txt'), 1024);
    if (vadOk && (smallOk || baseOk)) {
      return { ready: true, root, activeModel: smallOk ? 'whisper-small-int8' : 'whisper-base-int8' };
    }
  }
  return { ready: false, root: null, activeModel: null };
}

function findPiperVoiceFiles(ttsRoot, folderName) {
  const dir = path.join(ttsRoot, folderName);
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir);
  const onnxFile = entries.find((f) => f.endsWith('.onnx'));
  const tokensOk = isNonEmptyFile(path.join(dir, 'tokens.txt'), 100);
  const dataDir = path.join(dir, 'espeak-ng-data');
  if (!onnxFile || !tokensOk || !fs.existsSync(dataDir)) return null;
  const onnxPath = path.join(dir, onnxFile);
  if (!isNonEmptyFile(onnxPath, 500 * 1024)) return null;
  return {
    model: onnxPath,
    tokens: path.join(dir, 'tokens.txt'),
    dataDir
  };
}

function resolveTtsPackReady(searchDirs) {
  for (const root of searchDirs) {
    if (!root) continue;
    const ttsRoot = path.join(root, 'tts');
    const en = findPiperVoiceFiles(ttsRoot, 'vits-piper-en_US-amy-medium');
    const hi = findPiperVoiceFiles(ttsRoot, 'vits-piper-hi_IN-priyamvada-medium');
    if (en && hi) {
      return { ready: true, root, en, hi };
    }
  }
  return { ready: false, root: null, en: null, hi: null };
}

function createPackDownloadManager({
  searchDirs = [],
  onProgress,
  fetchFn = globalThis.fetch,
  extractTarFn
} = {}) {
  const ttsEngines = new Map();
  const stateMap = {
    speech: { state: 'missing', receivedBytes: 0, totalBytes: SPEECH_PACK_SPEC.sizeBytes, error: '', controller: null },
    tts: { state: 'missing', receivedBytes: 0, totalBytes: TTS_PACK_SPEC.sizeBytes, error: '', controller: null }
  };

  function targetRoot() {
    if (process.env.DESKMATE_MODELS_DIR) return process.env.DESKMATE_MODELS_DIR;
    const valid = searchDirs.filter(Boolean);
    return valid[valid.length - 1] || path.join(process.cwd(), 'models');
  }

  function validateHttpsUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const local = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      return parsed.protocol === 'https:' || (local && parsed.protocol === 'http:');
    } catch {
      return false;
    }
  }

  async function extractArchive(archivePath, destDir) {
    if (extractTarFn) return extractTarFn(archivePath, destDir);
    await execFileAsync('tar', ['-xjf', archivePath, '-C', destDir], { shell: false });
  }

  function getStatus(kind) {
    const entry = stateMap[kind];
    const spec = kind === 'speech' ? SPEECH_PACK_SPEC : TTS_PACK_SPEC;
    const check = kind === 'speech' ? resolveSpeechPackReady(searchDirs) : resolveTtsPackReady(searchDirs);
    if (check.ready && entry.state !== 'downloading') {
      entry.state = 'ready';
      entry.error = '';
      entry.receivedBytes = spec.sizeBytes;
      entry.totalBytes = spec.sizeBytes;
    } else if (!check.ready && entry.state === 'ready') {
      entry.state = 'missing';
      entry.receivedBytes = 0;
    }
    const percent = entry.totalBytes > 0 ? Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100)) : 0;
    return {
      kind,
      state: entry.state,
      receivedBytes: entry.receivedBytes,
      totalBytes: entry.totalBytes,
      percent,
      error: entry.error,
      activeModel: check.activeModel || null,
      model: spec
    };
  }

  function emit(kind) {
    if (onProgress) onProgress(getStatus(kind));
  }

  async function streamFile(url, partPath, signal, onBytes) {
    if (!validateHttpsUrl(url)) throw new Error('Blocked invalid model URL.');
    fs.mkdirSync(path.dirname(partPath), { recursive: true });
    const res = await fetchFn(url, { redirect: 'follow', signal });
    if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status || 'network'}).`);
    const writer = fs.createWriteStream(partPath, { mode: 0o644 });
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          onBytes(value.byteLength);
          if (!writer.write(Buffer.from(value))) {
            await new Promise((r) => writer.once('drain', r));
          }
        }
      }
      await new Promise((resolve, reject) => {
        writer.end(() => resolve());
        writer.on('error', reject);
      });
    } catch (err) {
      writer.destroy();
      try { fs.unlinkSync(partPath); } catch {}
      throw err;
    }
  }

  async function startDownload(kind, customFiles = null) {
    const entry = stateMap[kind];
    if (!entry) throw new Error('Unknown model pack.');
    if (entry.state === 'downloading') return getStatus(kind);
    const current = getStatus(kind);
    if (current.state === 'ready') {
      emit(kind);
      return current;
    }

    const spec = kind === 'speech' ? SPEECH_PACK_SPEC : TTS_PACK_SPEC;
    const root = targetRoot();
    const spaceCheck = checkFreeDiskSpace(root, spec.requiredDiskBytes);
    if (!spaceCheck.ok) {
      entry.state = 'error';
      entry.error = spaceCheck.error;
      emit(kind);
      return getStatus(kind);
    }

    const files = customFiles || (kind === 'speech'
      ? [
          {
            url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
            dest: path.join(root, 'silero_vad.onnx'),
            extractDir: null
          },
          {
            url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.tar.bz2',
            dest: path.join(root, 'whisper-base.tar.bz2'),
            extractDir: path.join(root, 'whisper')
          }
        ]
      : [
          {
            url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-amy-medium.tar.bz2',
            dest: path.join(root, 'tts', 'piper-en-amy.tar.bz2'),
            extractDir: path.join(root, 'tts')
          },
          {
            url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-hi_IN-priyamvada-medium.tar.bz2',
            dest: path.join(root, 'tts', 'piper-hi-priyamvada.tar.bz2'),
            extractDir: path.join(root, 'tts')
          }
        ]);

    entry.controller = new AbortController();
    entry.state = 'downloading';
    entry.error = '';
    entry.receivedBytes = 0;
    entry.totalBytes = spec.sizeBytes;
    emit(kind);

    let lastEmit = 0;
    try {
      for (const item of files) {
        const partPath = `${item.dest}.part`;
        try { fs.unlinkSync(partPath); } catch {}
        await streamFile(item.url, partPath, entry.controller.signal, (bytes) => {
          entry.receivedBytes += bytes;
          const now = Date.now();
          if (now - lastEmit >= 180) {
            lastEmit = now;
            emit(kind);
          }
        });
        if (item.extractDir) {
          fs.mkdirSync(item.extractDir, { recursive: true });
          await extractArchive(partPath, item.extractDir);
          try { fs.unlinkSync(partPath); } catch {}
        } else {
          fs.renameSync(partPath, item.dest);
        }
      }

      const verified = kind === 'speech' ? resolveSpeechPackReady(searchDirs) : resolveTtsPackReady(searchDirs);
      if (!verified.ready) {
        throw new Error('Downloaded model files failed verification.');
      }
      entry.state = 'ready';
      entry.receivedBytes = spec.sizeBytes;
      emit(kind);
      return getStatus(kind);
    } catch (err) {
      const aborted = entry.controller?.signal?.aborted || err?.name === 'AbortError';
      entry.state = aborted ? 'cancelled' : 'error';
      entry.error = aborted ? 'Download cancelled.' : (err?.message || 'Model download failed.');
      entry.receivedBytes = 0;
      emit(kind);
      return getStatus(kind);
    } finally {
      entry.controller = null;
    }
  }

  function cancelDownload(kind) {
    const entry = stateMap[kind];
    if (entry?.controller) {
      entry.controller.abort();
    } else if (entry && entry.state === 'downloading') {
      entry.state = 'cancelled';
      emit(kind);
    }
    return { ok: true };
  }

  function parseWavPcm16(wavPath) {
    const buf = fs.readFileSync(wavPath);
    let offset = 12;
    let sampleRate = 22050;
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 20 <= buf.length) {
        sampleRate = buf.readUInt32LE(offset + 12);
      } else if (id === 'data') {
        const start = offset + 8;
        const end = Math.min(buf.length, start + size);
        const count = Math.floor((end - start) / 2);
        const samples = new Array(count);
        for (let i = 0; i < count; i++) {
          samples[i] = buf.readInt16LE(start + i * 2) / 32768;
        }
        return { samples, sampleRate };
      }
      offset += 8 + size + (size % 2);
    }
    return null;
  }

  async function synthesizeSystemFemaleTts({ text, lang = 'en' } = {}) {
    if (process.platform !== 'darwin') {
      return { ok: false, code: 'SYSTEM_TTS_UNSUPPORTED', error: 'Native wave synthesis is macOS-only.' };
    }
    const clean = typeof text === 'string' ? text.replace(/[\r\n]+/g, ' ').trim().slice(0, 500) : '';
    if (!clean) return { ok: false, error: 'Empty text.' };
    const spokenText = lang === 'hi' ? prepareMixedHinglishForSpeech(clean, 'hi') : clean;
    const candidates = lang === 'hi' ? ['Lekha', 'Tara', 'Samantha'] : ['Tara', 'Samantha', 'Karen'];
    for (const voice of candidates) {
      const tmpWav = path.join(os.tmpdir(), `deskmate-say-${crypto.randomUUID()}.wav`);
      try {
        await execFileAsync(
          'say',
          ['-v', voice, '-r', '175', '-o', tmpWav, '--data-format=LEI16@22050', spokenText],
          { shell: false, timeout: 10000 }
        );
        const parsed = parseWavPcm16(tmpWav);
        if (parsed?.samples?.length >= 3000) {
          return {
            ok: true,
            samples: parsed.samples,
            sampleRate: parsed.sampleRate,
            voiceName: `${voice} (macOS Natural)`
          };
        }
      } catch {} finally {
        try { fs.unlinkSync(tmpWav); } catch {}
      }
    }
    return { ok: false, error: 'macOS system voice synthesis failed.' };
  }

  async function synthesizeOfflineTts({ text, lang = 'en', source = 'auto' } = {}) {
    const clean = typeof text === 'string' ? text.trim().slice(0, 500) : '';
    if (!clean) return { ok: false, error: 'Empty text.' };
    if (source === 'system' || (source === 'auto' && process.platform === 'darwin')) {
      const sysRes = await synthesizeSystemFemaleTts({ text: clean, lang });
      if (sysRes.ok || source === 'system') return sysRes;
    }
    const resolved = resolveTtsPackReady(searchDirs);
    if (!resolved.ready) {
      return { ok: false, code: 'TTS_MISSING', error: 'Offline female voice pack not installed.' };
    }
    const key = lang === 'hi' ? 'hi' : 'en';
    const voiceCfg = key === 'hi' ? resolved.hi : resolved.en;
    try {
      if (!ttsEngines.has(key)) {
        const sherpa = require('sherpa-onnx-node');
        const tts = await sherpa.OfflineTts.createAsync({
          model: {
            vits: {
              model: voiceCfg.model,
              tokens: voiceCfg.tokens
            },
            numThreads: 2,
            provider: 'cpu',
            debug: 0
          }
        });
        ttsEngines.set(key, tts);
      }
      const phonemeCodepoints = textToPhonemeCodepoints(clean, { lang: key, tokensPath: voiceCfg.tokens });
      if (!phonemeCodepoints.length) {
        return { ok: false, error: 'Unable to phonemize speech text.' };
      }
      const audio = await ttsEngines.get(key).generateAsync({
        text: '',
        sid: 0,
        speed: 1.0,
        enableExternalBuffer: false,
        generationConfig: { phonemeCodepoints, speed: 1.0 }
      });
      if (!audio?.samples?.length) return { ok: false, error: 'No audio generated.' };
      return {
        ok: true,
        samples: Array.from(audio.samples),
        sampleRate: audio.sampleRate,
        voiceName: key === 'hi' ? 'Priyamvada (hi-IN Piper)' : 'Amy (en-US Piper)'
      };
    } catch {
      return { ok: false, error: 'Offline TTS synthesis failed.' };
    }
  }

  function cancelAll() {
    cancelDownload('speech');
    cancelDownload('tts');
  }

  return {
    getStatus,
    getAllStatuses() {
      return {
        speech: getStatus('speech'),
        tts: getStatus('tts')
      };
    },
    startDownload,
    cancelDownload,
    synthesizeOfflineTts,
    synthesizeSystemFemaleTts,
    cancelAll
  };
}

module.exports = {
  SPEECH_PACK_SPEC,
  TTS_PACK_SPEC,
  checkFreeDiskSpace,
  resolveSpeechPackReady,
  resolveTtsPackReady,
  createPackDownloadManager
};
