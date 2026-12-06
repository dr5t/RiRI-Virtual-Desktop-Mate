function downsampleTo16k(input, inputRate) {
  if (inputRate === 16000) return new Float32Array(input);
  const ratio = inputRate / 16000;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] || 0;
    const b = input[Math.min(idx + 1, input.length - 1)] || 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

export async function startMicPcmStream({ onPcm16k, onLevel } = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture API is unavailable on this device.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      channelCount: 1
    }
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    for (const t of stream.getTracks()) t.stop();
    throw new Error('Web Audio API is unavailable.');
  }

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(2048, 1, 1);
  const muteGain = ctx.createGain();
  muteGain.gain.value = 0;

  let active = true;

  processor.onaudioprocess = (event) => {
    if (!active) return;
    const input = event.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i += 1) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    if (onLevel) onLevel(Math.min(1, rms * 4));
    if (onPcm16k) {
      const pcm16k = downsampleTo16k(input, ctx.sampleRate);
      onPcm16k(pcm16k);
    }
  };

  source.connect(processor);
  processor.connect(muteGain);
  muteGain.connect(ctx.destination);

  return {
    async stop() {
      if (!active) return;
      active = false;
      try {
        processor.disconnect();
        source.disconnect();
        muteGain.disconnect();
      } catch {}
      for (const track of stream.getTracks()) track.stop();
      await ctx.close().catch(() => {});
      await new Promise((r) => setTimeout(r, 60));
      if (onLevel) onLevel(0);
    }
  };
}
