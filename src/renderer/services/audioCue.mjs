function playTonePair(freqs, { muted = false, cuesEnabled = true } = {}) {
  if (muted || cuesEnabled === false || typeof window === 'undefined') return false;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.085;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 320);
    return true;
  } catch {
    return false;
  }
}

export async function playListeningCue(options = {}) {
  return playTonePair([523.25, 659.25], options);
}

export async function playDeactivationCue(options = {}) {
  return playTonePair([587.33, 440.0], options);
}
