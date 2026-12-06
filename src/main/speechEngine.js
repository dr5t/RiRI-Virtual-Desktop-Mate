const fs = require('node:fs');
const path = require('node:path');

const WAKE_REGEX = /\b(?:hey[\s,]+(?:riri|ri-ri|ri+\s*ri+|reeree|ree-ree|reery|reary|reerie)|hairiri|heyriri|heriri|hayriri|hairy[\s-]?ri)\b/i;

function matchesWakePhrase(text) {
  return WAKE_REGEX.test(String(text || ''));
}

function extractPostWakeCommand(text) {
  const clean = String(text || '').trim();
  const match = clean.match(/\b(?:hey[\s,]+(?:riri|ri-ri|ri+\s*ri+|reeree|ree-ree|reery|reary|reerie)|hairiri|heyriri|heriri|hayriri|hairy[\s-]?ri)[,:\s]*(.*)$/i);
  if (!match) return '';
  return match[1].replace(/^[.,!?।:\s]+|[.,!?।\s]+$/g, '').trim();
}

function mapLangPref(pref) {
  if (pref === 'hi-IN' || pref === 'hi') return 'hi';
  if (pref === 'en-IN' || pref === 'en-US' || pref === 'en') return 'en';
  return '';
}

function concatFloat32(a, b) {
  if (!a || a.length === 0) return b;
  const out = new Float32Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function computeRms(samples) {
  if (!samples || !samples.length) return 0;
  let sq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sq += s * s;
  }
  return Math.sqrt(sq / samples.length);
}

function feedVadIn512Chunks(vad, remainder, incoming) {
  const combined = concatFloat32(remainder, incoming);
  let offset = 0;
  while (offset + 512 <= combined.length) {
    vad.acceptWaveform(combined.subarray(offset, offset + 512));
    offset += 512;
  }
  return offset < combined.length ? combined.subarray(offset) : new Float32Array(0);
}

function resolveModels(searchDirs) {
  for (const root of searchDirs) {
    if (!root) continue;
    const vadPath = path.join(root, 'silero_vad.onnx');
    const smallDir = path.join(root, 'whisper', 'sherpa-onnx-whisper-small');
    const baseDir = path.join(root, 'whisper', 'sherpa-onnx-whisper-base');

    const hasSmall =
      fs.existsSync(path.join(smallDir, 'small-encoder.int8.onnx')) &&
      fs.existsSync(path.join(smallDir, 'small-decoder.int8.onnx')) &&
      fs.existsSync(path.join(smallDir, 'small-tokens.txt'));

    const hasBase =
      fs.existsSync(path.join(baseDir, 'base-encoder.int8.onnx')) &&
      fs.existsSync(path.join(baseDir, 'base-decoder.int8.onnx')) &&
      fs.existsSync(path.join(baseDir, 'base-tokens.txt'));

    if (fs.existsSync(vadPath) || hasSmall || hasBase) {
      return {
        modelsDir: root,
        vadPath: fs.existsSync(vadPath) ? vadPath : null,
        wakeSpec: hasSmall
          ? {
              name: 'whisper-small-int8 (EN)',
              encoder: path.join(smallDir, 'small-encoder.int8.onnx'),
              decoder: path.join(smallDir, 'small-decoder.int8.onnx'),
              tokens: path.join(smallDir, 'small-tokens.txt')
            }
          : hasBase
            ? {
                name: 'whisper-base-int8 (EN)',
                encoder: path.join(baseDir, 'base-encoder.int8.onnx'),
                decoder: path.join(baseDir, 'base-decoder.int8.onnx'),
                tokens: path.join(baseDir, 'base-tokens.txt')
              }
            : null,
        sttSpec: hasSmall
          ? {
              name: 'whisper-small-int8',
              encoder: path.join(smallDir, 'small-encoder.int8.onnx'),
              decoder: path.join(smallDir, 'small-decoder.int8.onnx'),
              tokens: path.join(smallDir, 'small-tokens.txt')
            }
          : hasBase
            ? {
                name: 'whisper-base-int8',
                encoder: path.join(baseDir, 'base-encoder.int8.onnx'),
                decoder: path.join(baseDir, 'base-decoder.int8.onnx'),
                tokens: path.join(baseDir, 'base-tokens.txt')
              }
            : null
      };
    }
  }

  return { modelsDir: searchDirs[0] || '', vadPath: null, wakeSpec: null, sttSpec: null };
}

function createSpeechEngine({ searchDirs = [] } = {}) {
  let sherpa = null;
  try {
    sherpa = require('sherpa-onnx-node');
  } catch {
    sherpa = null;
  }

  let wakeRec = null;
  let wakeVad = null;
  let wakeRemainder = new Float32Array(0);
  let sttRecs = new Map();
  let cmdVad = null;
  let cmdVadSilenceSec = 2.0;
  let cmdRemainder = new Float32Array(0);
  let cmdLang = '';
  let cmdSamples = [];
  let cmdTotalSamples = 0;
  let cmdSilenceSec = 2.0;
  let cmdNoSpeechSec = 7.0;
  let cmdHeardSpeech = false;
  let cmdSpeechSamples = 0;
  let cmdTrailingSilenceSamples = 0;
  let cmdNoiseFloor = 0.005;
  let cmdNoiseFrames = 0;
  let cmdActive = false;
  let wakeActive = false;

  function inspect() {
    const found = resolveModels(searchDirs);
    const engineLoaded = Boolean(sherpa);
    const vadReady = engineLoaded && Boolean(found.vadPath);
    const wakeReady = vadReady && Boolean(found.wakeSpec);
    const sttReady = vadReady && Boolean(found.sttSpec);
    return {
      engineLoaded,
      vadReady,
      wakeReady,
      sttReady,
      ready: wakeReady && sttReady,
      wakeModel: found.wakeSpec?.name || null,
      sttModel: found.sttSpec?.name || null,
      modelsDir: found.modelsDir,
      found
    };
  }

  function makeWhisperRecognizer(spec, language) {
    return new sherpa.OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        whisper: {
          encoder: spec.encoder,
          decoder: spec.decoder,
          language,
          task: 'transcribe'
        },
        tokens: spec.tokens,
        numThreads: 2,
        provider: 'cpu',
        debug: 0
      }
    });
  }

  function getSttRecognizer(spec, lang) {
    const key = `${spec.name}:${lang}`;
    if (!sttRecs.has(key)) {
      sttRecs.set(key, makeWhisperRecognizer(spec, lang));
    }
    return sttRecs.get(key);
  }

function trimSpeechSegment(samples) {
  if (!samples || samples.length <= 24000) return samples;
  const win = 512;
  let lastActive = samples.length;
  for (let end = samples.length; end >= win; end -= win) {
    let peak = 0;
    for (let i = end - win; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    if (peak >= 0.005) {
      lastActive = end;
      break;
    }
  }
  const clippedEnd = Math.min(samples.length, lastActive + 4800);
  return clippedEnd >= 8000 ? samples.subarray(0, clippedEnd) : samples;
}

function decodeWithRecognizer(rec, samples) {
  const trimmed = trimSpeechSegment(samples);
  const pcm = trimmed instanceof Float32Array && trimmed.byteOffset === 0 && trimmed.byteLength === trimmed.buffer.byteLength
    ? trimmed
    : new Float32Array(trimmed || []);
  const stream = rec.createStream();
  stream.setOption('max_tokens_per_second', '40');
  stream.acceptWaveform({ sampleRate: 16000, samples: pcm });
  rec.decode(stream);
  return rec.getResult(stream);
}

  return {
    getStatus() {
      const info = inspect();
      return {
        ready: info.ready,
        wakeReady: info.wakeReady,
        sttReady: info.sttReady,
        vadReady: info.vadReady,
        wakeModel: info.wakeModel,
        sttModel: info.sttModel,
        modelsDir: info.modelsDir,
        message: info.ready
          ? `Offline speech ready (Wake: ${info.wakeModel}; STT: ${info.sttModel}).`
          : 'Offline voice models not downloaded yet. Open Setup to download (~198.6 MiB); typed commands work anytime.'
      };
    },

    startWake() {
      const info = inspect();
      if (!info.wakeReady) {
        return {
          ok: false,
          code: 'MODELS_MISSING',
          message: 'Offline wake models not downloaded yet. Download them in Setup; typed commands work anytime.'
        };
      }
      if (!wakeRec) wakeRec = makeWhisperRecognizer(info.found.wakeSpec, 'en');
      if (!wakeVad) {
        wakeVad = new sherpa.Vad(
          {
            sileroVad: {
              model: info.found.vadPath,
              threshold: 0.35,
              minSilenceDuration: 0.35,
              minSpeechDuration: 0.15,
              windowSize: 512,
              maxSpeechDuration: 3.5
            },
            sampleRate: 16000,
            numThreads: 1,
            provider: 'cpu',
            debug: 0
          },
          20
        );
      } else {
        wakeVad.reset();
      }
      wakeRemainder = new Float32Array(0);
      wakeActive = true;
      return { ok: true, wakeModel: info.wakeModel };
    },

    pushWakeAudio(rawSamples) {
      if (!wakeActive || !wakeVad || !wakeRec) return { detected: false };
      const samples = rawSamples instanceof Float32Array ? rawSamples : new Float32Array(rawSamples || []);
      if (samples.length === 0) return { detected: false };

      wakeRemainder = feedVadIn512Chunks(wakeVad, wakeRemainder, samples);
      while (!wakeVad.isEmpty()) {
        const seg = wakeVad.front(false);
        wakeVad.pop();
        if (!seg?.samples || seg.samples.length < 3200) continue;
        const result = decodeWithRecognizer(wakeRec, seg.samples);
        const text = String(result?.text || '').trim();
        if (matchesWakePhrase(text)) {
          wakeVad.reset();
          wakeRemainder = new Float32Array(0);
          return {
            detected: true,
            transcript: text,
            trailingCommand: extractPostWakeCommand(text)
          };
        }
      }
      return { detected: false };
    },

    stopWake() {
      wakeActive = false;
      wakeRemainder = new Float32Array(0);
      if (wakeVad) wakeVad.reset();
      return { ok: true };
    },

    startCommand({ lang = 'auto', silenceSec = 2.0, noSpeechSec = 7.0 } = {}) {
      const info = inspect();
      if (!info.sttReady) {
        return {
          ok: false,
          code: 'MODELS_MISSING',
          message: 'Offline speech models not downloaded yet. Download them in Setup; typed commands work anytime.'
        };
      }
      cmdLang = mapLangPref(lang);
      const parsedSilence = Number(silenceSec);
      cmdSilenceSec = Number.isFinite(parsedSilence) ? Math.max(0.4, Math.min(5.0, parsedSilence)) : 2.0;
      const parsedNoSpeech = Number(noSpeechSec);
      cmdNoSpeechSec = Number.isFinite(parsedNoSpeech) ? Math.max(2.0, Math.min(15.0, parsedNoSpeech)) : 7.0;
      getSttRecognizer(info.found.sttSpec, cmdLang);
      if (!cmdVad || Math.abs(cmdVadSilenceSec - cmdSilenceSec) > 0.05) {
        cmdVadSilenceSec = cmdSilenceSec;
        cmdVad = new sherpa.Vad(
          {
            sileroVad: {
              model: info.found.vadPath,
              threshold: 0.35,
              minSilenceDuration: cmdVadSilenceSec,
              minSpeechDuration: 0.15,
              windowSize: 512,
              maxSpeechDuration: 18.0
            },
            sampleRate: 16000,
            numThreads: 1,
            provider: 'cpu',
            debug: 0
          },
          30
        );
      } else {
        cmdVad.reset();
      }
      cmdRemainder = new Float32Array(0);
      cmdSamples = [];
      cmdTotalSamples = 0;
      cmdHeardSpeech = false;
      cmdSpeechSamples = 0;
      cmdTrailingSilenceSamples = 0;
      cmdNoiseFloor = 0.005;
      cmdNoiseFrames = 0;
      cmdActive = true;
      return { ok: true, sttModel: info.sttModel, lang: cmdLang || 'auto', silenceSec: cmdSilenceSec };
    },

    pushCommandAudio(rawSamples) {
      if (!cmdActive || !cmdVad) return { done: false };
      const samples = rawSamples instanceof Float32Array ? rawSamples : new Float32Array(rawSamples || []);
      if (samples.length === 0) return { done: false };

      const rms = computeRms(samples);
      if (!cmdHeardSpeech && cmdNoiseFrames < 6) {
        cmdNoiseFloor = ((cmdNoiseFloor * cmdNoiseFrames) + Math.min(rms, 0.03)) / (cmdNoiseFrames + 1);
        cmdNoiseFrames += 1;
      }
      const speechThreshold = Math.max(0.012, cmdNoiseFloor * 2.5);
      if (rms >= speechThreshold) {
        cmdSpeechSamples += samples.length;
        cmdTrailingSilenceSamples = 0;
        if (cmdSpeechSamples >= 2400) {
          cmdHeardSpeech = true;
        }
      } else if (cmdHeardSpeech) {
        cmdTrailingSilenceSamples += samples.length;
      }

      cmdSamples.push(samples);
      cmdTotalSamples += samples.length;
      cmdRemainder = feedVadIn512Chunks(cmdVad, cmdRemainder, samples);

      if (!cmdVad.isEmpty()) {
        const seg = cmdVad.front(false);
        cmdVad.pop();
        if (seg?.samples && seg.samples.length >= 3200) {
          cmdActive = false;
          try {
            const info = inspect();
            const rec = getSttRecognizer(info.found.sttSpec, cmdLang);
            const result = decodeWithRecognizer(rec, seg.samples);
            return {
              done: true,
              text: String(result?.text || '').trim(),
              detectedLang: result?.lang || cmdLang || 'auto',
              modelName: info.sttModel
            };
          } finally {
            cmdVad.reset();
            cmdRemainder = new Float32Array(0);
            cmdSamples = [];
            cmdTotalSamples = 0;
          }
        }
      }

      if (cmdHeardSpeech && cmdTrailingSilenceSamples >= Math.round((cmdSilenceSec + 0.15) * 16000)) {
        return this.finishCommand();
      }
      if (!cmdHeardSpeech && cmdTotalSamples >= Math.round(cmdNoSpeechSec * 16000)) {
        cmdActive = false;
        cmdVad.reset();
        cmdRemainder = new Float32Array(0);
        cmdSamples = [];
        cmdTotalSamples = 0;
        return { done: true, text: '', timedOut: true };
      }
      if (cmdTotalSamples >= 16000 * 18) {
        return this.finishCommand();
      }
      return { done: false };
    },

    finishCommand() {
      if (!cmdActive) return { done: true, text: '' };
      cmdActive = false;
      const hadSpeech = cmdHeardSpeech;
      let audio = null;
      if (cmdVad) {
        cmdVad.flush();
        if (!cmdVad.isEmpty()) {
          audio = cmdVad.front(false)?.samples || null;
          cmdVad.pop();
        }
        cmdVad.reset();
      }
      if (!audio && hadSpeech && cmdSamples.length > 0) {
        const total = cmdSamples.reduce((acc, a) => acc + a.length, 0);
        if (total >= 3200) {
          audio = new Float32Array(total);
          let offset = 0;
          for (const chunk of cmdSamples) {
            audio.set(chunk, offset);
            offset += chunk.length;
          }
        }
      }
      cmdRemainder = new Float32Array(0);
      cmdSamples = [];
      cmdTotalSamples = 0;
      if (!audio || audio.length < 3200) return { done: true, text: '' };

      const info = inspect();
      if (!info.sttReady) return { done: true, text: '' };
      const rec = getSttRecognizer(info.found.sttSpec, cmdLang);
      const result = decodeWithRecognizer(rec, audio);
      return {
        done: true,
        text: String(result?.text || '').trim(),
        detectedLang: result?.lang || cmdLang || 'auto',
        modelName: info.sttModel
      };
    },

    transcribeWaveBuffer(samples, { lang = 'auto' } = {}) {
      const info = inspect();
      if (!info.sttReady) throw new Error('Offline STT models missing.');
      const mapped = mapLangPref(lang);
      const rec = getSttRecognizer(info.found.sttSpec, mapped);
      const result = decodeWithRecognizer(rec, samples);
      return {
        text: String(result?.text || '').trim(),
        detectedLang: result?.lang || mapped || 'auto',
        modelName: info.sttModel
      };
    }
  };
}

module.exports = {
  createSpeechEngine,
  matchesWakePhrase,
  extractPostWakeCommand,
  mapLangPref
};
