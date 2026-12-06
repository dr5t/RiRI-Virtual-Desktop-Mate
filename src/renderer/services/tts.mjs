export function speakResponse(
  text,
  {
    enabled = true,
    muted = false,
    synth = typeof window !== 'undefined' ? window.speechSynthesis : null,
    onStart,
    onEnd
  } = {}
) {
  if (!enabled || muted || !text || !synth || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  try {
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    if (onStart) utterance.onstart = onStart;
    if (onEnd) {
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
    }
    synth.speak(utterance);
    return true;
  } catch {
    if (onEnd) onEnd();
    return false;
  }
}

export function speakAndWait(text, options = {}) {
  return new Promise((resolve) => {
    const { enabled = true, muted = false, synth = typeof window !== 'undefined' ? window.speechSynthesis : null } = options;
    if (!enabled || muted || !text || !synth || typeof SpeechSynthesisUtterance === 'undefined') {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (spoken) => {
      if (settled) return;
      settled = true;
      if (options.onEnd) options.onEnd();
      resolve(spoken);
    };

    const timer = setTimeout(() => finish(true), 3200);
    const ok = speakResponse(text, {
      ...options,
      onStart: options.onStart,
      onEnd: () => {
        clearTimeout(timer);
        finish(true);
      }
    });

    if (!ok) {
      clearTimeout(timer);
      finish(false);
    }
  });
}
