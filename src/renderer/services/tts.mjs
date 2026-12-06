const HINGLISH_MARKERS = /\b(aaj|mera|mere|meri|kya|hain|hai|bata|batao|shaam|sham|subah|raat|dopahar|baje|yaad|dila|kholo|karo|kaam|abhi|hua|tarikh|par|mein|aur|dena|baad)\b/i;

export function detectLanguage(text) {
  const value = String(text || '');
  if (/[\u0900-\u097F]/.test(value) || HINGLISH_MARKERS.test(value)) {
    return 'hi';
  }
  return 'en';
}

export function pickVoiceForLanguage(voices = [], lang = 'en') {
  const list = Array.isArray(voices) ? voices : [];
  if (lang === 'hi') {
    const hindiVoice =
      list.find((v) => String(v.lang || '').toLowerCase() === 'hi-in') ||
      list.find((v) => String(v.lang || '').toLowerCase().startsWith('hi'));
    if (hindiVoice) {
      return { voice: hindiVoice, hindiVoiceAvailable: true, fallbackReason: null };
    }
    return {
      voice: list.find((v) => String(v.lang || '').toLowerCase() === 'en-in') || list[0] || null,
      hindiVoiceAvailable: false,
      fallbackReason: 'No Hindi system voice is installed; using default voice.'
    };
  }
  const enVoice =
    list.find((v) => String(v.lang || '').toLowerCase() === 'en-in') ||
    list.find((v) => String(v.lang || '').toLowerCase().startsWith('en')) ||
    list[0] ||
    null;
  return { voice: enVoice, hindiVoiceAvailable: list.some((v) => String(v.lang || '').toLowerCase().startsWith('hi')), fallbackReason: null };
}

export function getSpeechVoiceCapabilities(synth = typeof window !== 'undefined' ? window.speechSynthesis : null) {
  if (!synth || typeof synth.getVoices !== 'function') {
    return { available: false, hindiVoiceAvailable: false, hindiVoiceName: null };
  }
  const voices = synth.getVoices() || [];
  const hi = voices.find((v) => String(v.lang || '').toLowerCase().startsWith('hi'));
  return {
    available: true,
    hindiVoiceAvailable: Boolean(hi),
    hindiVoiceName: hi ? `${hi.name} (${hi.lang})` : null
  };
}

export function speakResponse(
  text,
  {
    enabled = true,
    muted = false,
    lang = 'auto',
    synth = typeof window !== 'undefined' ? window.speechSynthesis : null,
    onStart,
    onEnd
  } = {}
) {
  if (!enabled || muted || !text || !synth || typeof SpeechSynthesisUtterance === 'undefined') {
    return { spoken: false, hindiVoiceAvailable: false, fallbackReason: null };
  }
  try {
    synth.cancel();
    const targetLang = lang === 'auto' ? detectLanguage(text) : lang;
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const picked = pickVoiceForLanguage(voices, targetLang);
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.lang = picked.voice?.lang || (targetLang === 'hi' ? 'hi-IN' : 'en-IN');
    if (picked.voice) utterance.voice = picked.voice;
    if (onStart) utterance.onstart = onStart;
    if (onEnd) {
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
    }
    synth.speak(utterance);
    return {
      spoken: true,
      hindiVoiceAvailable: picked.hindiVoiceAvailable,
      fallbackReason: targetLang === 'hi' ? picked.fallbackReason : null
    };
  } catch {
    if (onEnd) onEnd();
    return { spoken: false, hindiVoiceAvailable: false, fallbackReason: null };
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
    const result = speakResponse(text, {
      ...options,
      onStart: options.onStart,
      onEnd: () => {
        clearTimeout(timer);
        finish(true);
      }
    });

    if (!result.spoken) {
      clearTimeout(timer);
      finish(false);
    }
  });
}
