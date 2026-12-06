import { startMicPcmStream } from './micStream.mjs';

const WAKE_REGEX = /\b(?:hey[\s,]+(?:riri|ri-ri|ri+\s*ri+|reeree|ree-ree|reery|reary|reerie)|hairiri|heyriri|heriri|hayriri|hairy[\s-]?ri)\b/i;

export function matchesWakePhrase(text) {
  return WAKE_REGEX.test(String(text || ''));
}

export function extractPostWakeCommand(text) {
  const clean = String(text || '').trim();
  const match = clean.match(/\b(?:hey[\s,]+(?:riri|ri-ri|ri+\s*ri+|reeree|ree-ree|reery|reary|reerie)|hairiri|heyriri|heriri|hayriri|hairy[\s-]?ri)[,:\s]*(.*)$/i);
  if (!match) return '';
  return match[1].replace(/^[.,!?।:\s]+|[.,!?।\s]+$/g, '').trim();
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
  let micStream = null;
  let busyPush = false;

  function emitState(nextStatus, detail = '') {
    status = nextStatus;
    if (onStateChange) onStateChange({ status, detail, enabled, paused, muted, sleeping });
  }

  async function stopCapture() {
    if (micStream) {
      await micStream.stop();
      micStream = null;
    }
    if (typeof window !== 'undefined' && window.deskmateAPI?.stopWakeDetector) {
      await window.deskmateAPI.stopWakeDetector().catch(() => {});
    }
    if (onLevel) onLevel(0);
  }

  async function startOfflineWake() {
    const api = typeof window !== 'undefined' ? window.deskmateAPI : null;
    if (!api?.startWakeDetector) {
      emitState('unsupported', 'Offline wake detector requires the DeskMate Electron runtime.');
      return;
    }

    const startRes = await api.startWakeDetector();
    if (!startRes?.ok) {
      enabled = false;
      const missing = startRes?.code === 'MODELS_MISSING';
      emitState(missing ? 'model-missing' : 'unsupported', startRes?.message || 'Offline wake models are missing.');
      if (onError) onError({ code: startRes?.code || 'MODELS_MISSING', message: startRes?.message });
      return;
    }

    try {
      micStream = await startMicPcmStream({
        onLevel,
        onPcm16k: async (pcm) => {
          if (!enabled || paused || muted || sleeping || busyPush || status !== 'listening-wake') return;
          busyPush = true;
          try {
            const res = await api.pushWakeAudio(Array.from(pcm));
            if (res?.detected) {
              await stopCapture();
              emitState('triggered', `Wake phrase "Hey RiRI" detected (${res.transcript}).`);
              if (onWakeDetected) {
                onWakeDetected({ transcript: res.transcript, trailingCommand: res.trailingCommand || '' });
              }
            }
          } catch {} finally {
            busyPush = false;
          }
        }
      });
      emitState('listening-wake', `Listening offline for "Hey RiRI" (${startRes.wakeModel}).`);
    } catch (err) {
      await stopCapture();
      enabled = false;
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      const msg = denied
        ? 'Microphone permission denied. Open System Settings -> Privacy & Security -> Microphone and enable DeskMate.'
        : `No usable microphone hardware found (${err?.message || 'error'}).`;
      emitState(denied ? 'mic-denied' : 'unsupported', msg);
      if (onError) onError({ code: denied ? 'not-allowed' : 'audio-capture', message: msg });
    }
  }

  async function sync() {
    if (!enabled) {
      await stopCapture();
      emitState('off', 'Hands-free wake listening is off.');
      return;
    }
    if (sleeping) {
      await stopCapture();
      emitState('paused', 'Paused while computer sleeps.');
      return;
    }
    if (muted) {
      await stopCapture();
      emitState('muted', 'Microphone is muted.');
      return;
    }
    if (paused) {
      await stopCapture();
      emitState('paused', 'Hands-free wake listening is paused.');
      return;
    }
    await startOfflineWake();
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
    async pauseForCommand() {
      await stopCapture();
    },
    async resumeAfterCommand() {
      await sync();
    },
    async stop() {
      enabled = false;
      paused = false;
      await stopCapture();
      emitState('off', 'Hands-free wake listening stopped.');
    }
  };
}
