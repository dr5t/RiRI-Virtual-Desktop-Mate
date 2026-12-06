const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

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
  }
];

async function downloadFile(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buffer);
}

async function ensureModels({ only } = {}) {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  for (const item of ASSETS) {
    if (only && !only.includes(item.name)) continue;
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
