const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { LOCAL_CHAT_MODEL } = require('../src/main/localLlm');

const MODELS_DIR = process.env.DESKMATE_MODELS_DIR || path.join(__dirname, '..', 'models');

const ASSETS = [
  {
    name: 'vad',
    checkFile: path.join(MODELS_DIR, 'silero_vad.onnx'),
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    directFile: path.join(MODELS_DIR, 'silero_vad.onnx')
  },
  {
    name: 'whisper-base',
    checkFile: path.join(MODELS_DIR, 'whisper', 'sherpa-onnx-whisper-base', 'base-tokens.txt'),
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.tar.bz2',
    archiveName: 'whisper-base.tar.bz2',
    extractDir: path.join(MODELS_DIR, 'whisper')
  },
  {
    name: 'whisper-small',
    checkFile: path.join(MODELS_DIR, 'whisper', 'sherpa-onnx-whisper-small', 'small-tokens.txt'),
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.tar.bz2',
    archiveName: 'whisper-small.tar.bz2',
    extractDir: path.join(MODELS_DIR, 'whisper')
  },
  {
    name: 'llm',
    optionalByDefault: true,
    checkFile: path.join(MODELS_DIR, 'llm', LOCAL_CHAT_MODEL.filename),
    url: LOCAL_CHAT_MODEL.url,
    directFile: path.join(MODELS_DIR, 'llm', LOCAL_CHAT_MODEL.filename)
  }
];

async function downloadFile(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const writer = fs.createWriteStream(destPath);
  const reader = res.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && !writer.write(Buffer.from(value))) {
        await new Promise((r) => writer.once('drain', r));
      }
    }
    await new Promise((resolve, reject) => {
      writer.end(() => resolve());
      writer.on('error', reject);
    });
  } catch (err) {
    writer.destroy();
    throw err;
  }
}

async function ensureModels({ only } = {}) {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  for (const item of ASSETS) {
    if (only ? !only.includes(item.name) : item.optionalByDefault) continue;
    if (fs.existsSync(item.checkFile)) {
      console.log(`[ok] ${item.name} already present`);
      continue;
    }
    if (item.directFile) {
      console.log(`[downloading] ${item.name}...`);
      await downloadFile(item.url, item.directFile);
      console.log(`[done] ${item.name}`);
      continue;
    }
    const archivePath = path.join(MODELS_DIR, item.archiveName);
    console.log(`[downloading] ${item.name}...`);
    await downloadFile(item.url, archivePath);
    fs.mkdirSync(item.extractDir, { recursive: true });
    execFileSync('tar', ['-xjf', archivePath, '-C', item.extractDir]);
    fs.unlinkSync(archivePath);
    console.log(`[done] ${item.name}`);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const only = args.length ? args : null;
  ensureModels({ only }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { ensureModels, MODELS_DIR };
