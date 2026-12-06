import { startMicPcmStream } from './micStream.mjs';

export const SUPPORTED_STT_LANGUAGES = new Set(['auto', 'en-IN', 'hi-IN', 'en-US']);

export function resolveRecognitionLang(pref = 'auto') {
  if (pref === 'hi-IN') return 'hi-IN';
  if (pref === 'en-IN') return 'en-IN';
  if (pref === 'en-US') return 'en-US';
  return 'auto';
}

export function captureOneCommand({
  muted = false,
  lang = 'auto',
  silenceSec = 2,
  noSpeechSec = 7,
  onListeningChange,
  onLevel,
  onTranscript,
  onError
} = {}) {
  if (muted) {
    if (onError) onError({ code: 'MUTED', message: 'Microphone is muted. Unmute it or type a command below.' });
    return { started: false, stop() {} };
  }

  const api = typeof window !== 'undefined' ? window.deskmateAPI : null;
  if (!api?.startCommandCapture) {
    if (onError) {
      onError({
        code: 'UNSUPPORTED',
        message: 'Offline speech-to-text requires the DeskMate Electron app. Use typed commands below.'
      });
    }
    return { started: false, stop() {} };
  }

  let finished = false;
  let micStream = null;
  let busyPush = false;

  const cleanup = async () => {
    if (micStream) {
      const s = micStream;
      micStream = null;
      await s.stop();
    }
    if (onLevel) onLevel(0);
    if (onListeningChange) onListeningChange(false);
  };

  (async () => {
    const started = await api.startCommandCapture({
      lang: resolveRecognitionLang(lang),
      silenceSec,
      noSpeechSec
    });
    if (!started?.ok) {
      finished = true;
      await cleanup();
      if (onError) onError({ code: started?.code || 'MODELS_MISSING', message: started?.message || 'Offline speech models missing. Open Setup to download.' });
      return;
    }

    try {
      if (onListeningChange) onListeningChange(true);
      micStream = await startMicPcmStream({
        onLevel,
        onPcm16k: async (pcm) => {
          if (finished || busyPush) return;
          busyPush = true;
          try {
            const res = await api.pushCommandAudio(Array.from(pcm));
            if (res?.done && !finished) {
              finished = true;
              await cleanup();
              if (res.text) {
                if (onTranscript) onTranscript(res.text, res);
              } else if (onError) {
                onError({
                  code: res.timedOut ? 'timeout' : 'no-speech',
                  message: res.timedOut
                    ? 'Listening timed out with no speech detected.'
                    : 'No speech detected before the pause. Try again or type a command.'
                });
              }
            }
          } catch (err) {
            if (!finished) {
              finished = true;
              await cleanup();
              if (onError) onError({ code: 'STT_FAILED', message: err?.message || 'Voice transcription failed.' });
            }
          } finally {
            busyPush = false;
          }
        }
      });
    } catch (err) {
      finished = true;
      await cleanup();
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      if (onError) {
        onError({
          code: denied ? 'not-allowed' : 'audio-capture',
          message: denied
            ? 'Microphone permission was denied. Open System Settings -> Privacy & Security -> Microphone and enable DeskMate.'
            : `No microphone hardware detected (${err?.message || 'error'}). Use typed commands below.`
        });
      }
    }
  })();

  return {
    started: true,
    async stop() {
      if (finished) return;
      finished = true;
      if (micStream) {
        const s = micStream;
        micStream = null;
        await s.stop();
      }
      if (onLevel) onLevel(0);
      try {
        const res = await api.finishCommandCapture();
        if (onListeningChange) onListeningChange(false);
        if (res?.text && onTranscript) onTranscript(res.text, res);
        else if (onError) onError({ code: 'no-speech', message: 'No speech captured. Type a command or try again.' });
      } catch {
        if (onListeningChange) onListeningChange(false);
      }
    }
  };
}
