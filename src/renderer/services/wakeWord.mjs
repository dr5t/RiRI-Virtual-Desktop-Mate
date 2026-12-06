const WAKE_REGEX = /\bhey[\s,]+(?:riri|ri-ri|ri\s+ri|reeree|ree-ree)\b/i;

export function matchesWakePhrase(text) {
  return WAKE_REGEX.test(String(text || ''));
}

export function extractPostWakeCommand(text) {
  const clean = String(text || '').trim();
  const match = clean.match(/\bhey[\s,]+(?:riri|ri-ri|ri\s+ri|reeree|ree-ree)[,:\s]*(.*)$/i);
  if (!match) return '';
  return match[1].trim();
}

export function createWakeWordController({
  onWakeDetected,
  onStateChange,
  onLevel,
  onError
} = {}) {
  let enabled = false;
  let paused = false;
  let muted = false;
  let sleeping = false;
  let status = 'off';
  let stream = null;
  let audioCtx = null;
  let levelTimer = null;
  let recognition = null;
  let restartTimer = null;

  function emitState(nextStatus, detail = '') {
    status = nextStatus;
    if (onStateChange) onStateChange({ status, detail, enabled, paused, muted, sleeping });
  }

  function stopAudioMonitor() {
    if (levelTimer) {
      clearInterval(levelTimer);
      levelTimer = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (onLevel) onLevel(0);
  }

  function stopRecognition() {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (recognition) {
      const ref = recognition;
      recognition = null;
      try {
        ref.onresult = null;
        ref.onerror = null;
        ref.onend = null;
        ref.stop();
      } catch {}
    }
  }

  function stopAll() {
    stopRecognition();
    stopAudioMonitor();
  }

  async function startAudioMonitor() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture API is unavailable on this device.');
    }
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = new AudioCtx();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);

    levelTimer = setInterval(() => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const v = (samples[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / samples.length);
      if (onLevel) onLevel(Math.min(1, rms * 4));
    }, 120);
  }

  function startWakeRecognitionLoop() {
    const RecognitionCtor =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!RecognitionCtor) {
      stopAll();
      emitState('unsupported', 'Wake engine unavailable in this Electron build. Use Push to Talk or typed commands.');
      return;
    }

    if (!enabled || paused || muted || sleeping) return;

    const rec = new RecognitionCtor();
    recognition = rec;
    rec.lang = 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const transcript = event.results[i][0]?.transcript || '';
        if (matchesWakePhrase(transcript)) {
          const trailing = extractPostWakeCommand(transcript);
          stopRecognition();
          emitState('triggered', 'Wake phrase "Hey RiRI" detected.');
          if (onWakeDetected) onWakeDetected({ transcript: transcript.trim(), trailingCommand: trailing });
          return;
        }
      }
    };

    rec.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') return;
      stopAll();
      if (code === 'not-allowed' || code === 'audio-capture') {
        enabled = false;
        emitState('unsupported', 'Microphone access is denied or unavailable. Use Push to Talk or typed commands.');
        if (onError) onError({ code, message: 'Microphone access denied or unavailable for wake listening.' });
        return;
      }
      emitState('unsupported', `Wake listener unavailable (${code}) here. Use Push to Talk, Test Cue, or typed commands.`);
      if (onError) onError({ code, message: `Wake-word engine stopped (${code}).` });
    };

    rec.onend = () => {
      if (recognition === rec) {
        recognition = null;
        if (enabled && !paused && !muted && !sleeping && status === 'listening-wake') {
          restartTimer = setTimeout(startWakeRecognitionLoop, 250);
        }
      }
    };

    try {
      rec.start();
    } catch {
      stopAll();
      emitState('unsupported', 'Could not start wake-word listener. Use Push to Talk or typed commands.');
    }
  }

  async function sync() {
    if (!enabled) {
      stopAll();
      emitState('off', 'Hands-free wake listening is off.');
      return;
    }
    if (sleeping) {
      stopAll();
      emitState('paused', 'Paused while computer sleeps.');
      return;
    }
    if (muted) {
      stopAll();
      emitState('muted', 'Microphone is muted.');
      return;
    }
    if (paused) {
      stopAll();
      emitState('paused', 'Hands-free wake listening is paused.');
      return;
    }

    try {
      if (!stream) await startAudioMonitor();
      emitState('listening-wake', 'Listening locally for "Hey RiRI" while awake.');
      startWakeRecognitionLoop();
    } catch (err) {
      stopAll();
      enabled = false;
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      const msg = denied
        ? 'Microphone permission denied. Enable mic access or use typed commands.'
        : `No usable microphone hardware found (${err?.message || 'error'}).`;
      emitState('unsupported', msg);
      if (onError) onError({ code: denied ? 'not-allowed' : 'audio-capture', message: msg });
    }
  }

  return {
    getState() {
      return { status, enabled, paused, muted, sleeping };
    },
    async setEnabled(next) {
      enabled = Boolean(next);
      if (!enabled) paused = false;
      await sync();
    },
    async setPaused(next) {
      paused = Boolean(next);
      await sync();
    },
    async setMuted(next) {
      muted = Boolean(next);
      await sync();
    },
    async setSleeping(next) {
      sleeping = Boolean(next);
      await sync();
    },
    async resumeAfterCommand() {
      await sync();
    },
    stop() {
      enabled = false;
      paused = false;
      stopAll();
      emitState('off', 'Hands-free wake listening stopped.');
    }
  };
}
