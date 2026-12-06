const HINGLISH_MARKERS = /\b(aaj|mera|mere|meri|kya|hain|hai|bata|batao|shaam|sham|subah|raat|dopahar|baje|yaad|dila|kholo|karo|kaam|abhi|hua|tarikh|par|mein|aur|dena|baad)\b/i;

const EN_FEMALE_PREFERRED = [
  'tara',
  'veena',
  'neerja',
  'heera',
  'isha',
  'raveena',
  'aditi',
  'samantha',
  'ava',
  'allison',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'serena',
  'kate',
  'victoria',
  'aria',
  'jenny',
  'sonia',
  'libby',
  'zira',
  'susan',
  'kathy',
  'flo',
  'shelley'
];

const HI_FEMALE_PREFERRED = [
  'lekha',
  'swara',
  'kalpana',
  'kanya',
  'priyamvada'
];

const EXCLUDED_ROBOTIC_OR_MALE = /\b(albert|aman|rishi|daniel|fred|junior|ralph|eddy|reed|grandpa|grandma|jester|organ|bad news|good news|bahh|bells|boing|bubbles|cellos|wobble|zarvox|trinoids|whisper|rocko|sandy|superstar|pratham)\b/i;

let activeOfflineCtx = null;
const activeUtterances = new Set();

export function detectLanguage(text) {
  const value = String(text || '');
  if (/[\u0900-\u097F]/.test(value) || HINGLISH_MARKERS.test(value)) {
    return 'hi';
  }
  return 'en';
}

function findPreferredVoice(list, preferredNames, langCheck) {
  for (const namePart of preferredNames) {
    const match = list.find(
      (v) =>
        langCheck(String(v.lang || '').toLowerCase()) &&
        String(v.name || '').toLowerCase().includes(namePart)
    );
    if (match) return match;
  }
  return null;
}

export function pickVoiceForLanguage(voices = [], lang = 'en', preferredVoiceName = 'auto') {
  const list = Array.isArray(voices) ? voices : [];
  const requested = typeof preferredVoiceName === 'string' && preferredVoiceName !== 'auto' && preferredVoiceName !== 'piper-female'
    ? preferredVoiceName.toLowerCase()
    : '';

  if (requested) {
    const exactMatch = list.find((v) => String(v.name || '').toLowerCase() === requested);
    if (exactMatch) {
      const exactLang = String(exactMatch.lang || '').toLowerCase();
      const matchesTarget = lang === 'hi' ? exactLang.startsWith('hi') : exactLang.startsWith('en');
      if (matchesTarget) {
        return {
          voice: exactMatch,
          hindiVoiceAvailable: list.some((v) => String(v.lang || '').toLowerCase().startsWith('hi')),
          fallbackReason: null
        };
      }
    }
  }

  if (lang === 'hi') {
    const hiFemale = findPreferredVoice(list, HI_FEMALE_PREFERRED, (l) => l.startsWith('hi'));
    const anyHi = hiFemale || list.find((v) => String(v.lang || '').toLowerCase().startsWith('hi') && !EXCLUDED_ROBOTIC_OR_MALE.test(v.name || ''));
    const fallbackHi = anyHi || list.find((v) => String(v.lang || '').toLowerCase().startsWith('hi'));
    if (fallbackHi) {
      return { voice: fallbackHi, hindiVoiceAvailable: true, fallbackReason: null };
    }
    const enFemaleFallback =
      findPreferredVoice(list, EN_FEMALE_PREFERRED, (l) => l === 'en-in') ||
      findPreferredVoice(list, EN_FEMALE_PREFERRED, (l) => l.startsWith('en')) ||
      list.find((v) => String(v.lang || '').toLowerCase() === 'en-in' && !EXCLUDED_ROBOTIC_OR_MALE.test(v.name || '')) ||
      list[0] ||
      null;
    return {
      voice: enFemaleFallback,
      hindiVoiceAvailable: false,
      fallbackReason: 'No Hindi system voice installed; using natural English fallback or optional offline Piper Hindi pack.'
    };
  }

  const enFemale =
    findPreferredVoice(list, EN_FEMALE_PREFERRED, (l) => l === 'en-in') ||
    findPreferredVoice(list, EN_FEMALE_PREFERRED, (l) => l === 'en-us' || l === 'en-gb' || l.startsWith('en')) ||
    list.find((v) => String(v.lang || '').toLowerCase() === 'en-in' && !EXCLUDED_ROBOTIC_OR_MALE.test(v.name || '')) ||
    list.find((v) => String(v.lang || '').toLowerCase().startsWith('en') && !EXCLUDED_ROBOTIC_OR_MALE.test(v.name || '')) ||
    list.find((v) => String(v.lang || '').toLowerCase().startsWith('en')) ||
    list[0] ||
    null;

  return {
    voice: enFemale,
    hindiVoiceAvailable: list.some((v) => String(v.lang || '').toLowerCase().startsWith('hi')),
    fallbackReason: null
  };
}

export function listSelectableVoices({ synth = typeof window !== 'undefined' ? window.speechSynthesis : null, offlinePiperReady = false } = {}) {
  const options = [
    { value: 'auto', label: 'Auto (Recommended Female Voices)' }
  ];
  if (offlinePiperReady) {
    options.push({ value: 'piper-female', label: 'Offline Neural Female Pack (Amy EN + Priyamvada HI)' });
  }
  if (synth && typeof synth.getVoices === 'function') {
    const voices = synth.getVoices() || [];
    const seen = new Set();
    const sorted = [...voices]
      .filter((v) => {
        const l = String(v.lang || '').toLowerCase();
        return (l.startsWith('en') || l.startsWith('hi')) && !EXCLUDED_ROBOTIC_OR_MALE.test(v.name || '');
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    for (const v of sorted) {
      if (seen.has(v.name)) continue;
      seen.add(v.name);
      options.push({ value: v.name, label: `${v.name} (${v.lang})` });
    }
  }
  return options;
}

export function getSpeechVoiceCapabilities(
  synth = typeof window !== 'undefined' ? window.speechSynthesis : null,
  { preferredVoice = 'auto', offlinePiperReady = false } = {}
) {
  if (preferredVoice === 'piper-female' && offlinePiperReady) {
    return {
      available: true,
      hindiVoiceAvailable: true,
      hindiVoiceName: 'Priyamvada (hi-IN Piper)',
      englishVoiceName: 'Amy (en-US Piper)'
    };
  }
  const hasNativeWave =
    typeof window !== 'undefined' &&
    Boolean(window.deskmateAPI?.synthesizeOfflineTts) &&
    /mac/i.test(typeof navigator !== 'undefined' ? navigator.platform || '' : '');
  if (preferredVoice === 'auto' && hasNativeWave) {
    return {
      available: true,
      hindiVoiceAvailable: true,
      hindiVoiceName: 'Lekha (hi-IN macOS)',
      englishVoiceName: 'Tara (en-IN macOS)'
    };
  }
  if (preferredVoice === 'auto' && offlinePiperReady) {
    return {
      available: true,
      hindiVoiceAvailable: true,
      hindiVoiceName: 'Priyamvada (hi-IN Piper)',
      englishVoiceName: 'Amy (en-US Piper)'
    };
  }
  if (!synth || typeof synth.getVoices !== 'function') {
    return {
      available: offlinePiperReady,
      hindiVoiceAvailable: offlinePiperReady,
      hindiVoiceName: offlinePiperReady ? 'Priyamvada (hi-IN Piper)' : null,
      englishVoiceName: offlinePiperReady ? 'Amy (en-US Piper)' : null
    };
  }
  const voices = synth.getVoices() || [];
  const pickedEn = pickVoiceForLanguage(voices, 'en', preferredVoice);
  const pickedHi = pickVoiceForLanguage(voices, 'hi', preferredVoice);
  return {
    available: true,
    hindiVoiceAvailable: pickedHi.hindiVoiceAvailable || offlinePiperReady,
    hindiVoiceName: pickedHi.hindiVoiceAvailable
      ? `${pickedHi.voice.name} (${pickedHi.voice.lang})`
      : offlinePiperReady
        ? 'Priyamvada (hi-IN Piper)'
        : null,
    englishVoiceName: pickedEn.voice ? `${pickedEn.voice.name} (${pickedEn.voice.lang})` : null
  };
}

function stopActiveOfflineAudio() {
  if (activeOfflineCtx) {
    activeOfflineCtx.close().catch(() => {});
    activeOfflineCtx = null;
  }
}

async function playOfflinePiperAudio(text, lang, { onStart, onEnd, source = 'auto' } = {}) {
  const api = typeof window !== 'undefined' ? window.deskmateAPI : null;
  const AudioCtx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!api?.synthesizeOfflineTts || !AudioCtx) {
    if (onEnd) onEnd();
    return false;
  }
  try {
    const res = await api.synthesizeOfflineTts({ text, lang, source });
    if (!res?.ok || !Array.isArray(res.samples) || res.samples.length === 0) {
      return false;
    }
    stopActiveOfflineAudio();
    const ctx = new AudioCtx({ sampleRate: res.sampleRate });
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    activeOfflineCtx = ctx;
    const buffer = ctx.createBuffer(1, res.samples.length, res.sampleRate);
    buffer.copyToChannel(new Float32Array(res.samples), 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    if (onStart) onStart();
    await new Promise((resolve) => {
      src.onended = () => {
        if (activeOfflineCtx === ctx) {
          ctx.close().catch(() => {});
          activeOfflineCtx = null;
        }
        resolve();
      };
      src.start(0);
    });
    if (onEnd) onEnd();
    return true;
  } catch {
    stopActiveOfflineAudio();
    if (onEnd) onEnd();
    return false;
  }
}

export function stopAllSpeech(synth = typeof window !== 'undefined' ? window.speechSynthesis : null) {
  stopActiveOfflineAudio();
  if (synth && typeof synth.cancel === 'function') synth.cancel();
}

export function speakResponse(
  text,
  {
    enabled = true,
    muted = false,
    lang = 'auto',
    preferredVoice = 'auto',
    offlinePiperReady = false,
    synth = typeof window !== 'undefined' ? window.speechSynthesis : null,
    onStart,
    onEnd
  } = {}
) {
  if (!enabled || muted || !text) {
    return { spoken: false, hindiVoiceAvailable: false, fallbackReason: null };
  }
  const targetLang = lang === 'auto' ? detectLanguage(text) : lang;
  const voices = synth && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
  const picked = pickVoiceForLanguage(voices, targetLang, preferredVoice);

  const canUseWaveIpc =
    typeof window !== 'undefined' &&
    Boolean(window.deskmateAPI?.synthesizeOfflineTts) &&
    Boolean(window.AudioContext || window.webkitAudioContext);

  const shouldUsePiper =
    preferredVoice === 'piper-female' ||
    (preferredVoice === 'auto' && offlinePiperReady && !canUseWaveIpc);

  if (shouldUsePiper && offlinePiperReady) {
    if (synth) synth.cancel();
    if (canUseWaveIpc) {
      playOfflinePiperAudio(String(text), targetLang, { onStart, onEnd, source: 'piper' });
    } else {
      if (onStart) onStart();
      if (onEnd) onEnd();
    }
    return {
      spoken: true,
      hindiVoiceAvailable: true,
      voiceName: targetLang === 'hi' ? 'Priyamvada (hi-IN Piper)' : 'Amy (en-US Piper)',
      fallbackReason: null
    };
  }

  if (preferredVoice === 'auto' && canUseWaveIpc) {
    if (synth) synth.cancel();
    playOfflinePiperAudio(String(text), targetLang, { onStart, onEnd, source: 'auto' }).then((ok) => {
      if (!ok) {
        if (synth && typeof SpeechSynthesisUtterance !== 'undefined') {
          const fallback = new SpeechSynthesisUtterance(String(text));
          activeUtterances.add(fallback);
          fallback.lang = picked.voice?.lang || (targetLang === 'hi' ? 'hi-IN' : 'en-IN');
          if (picked.voice) fallback.voice = picked.voice;
          fallback.onend = () => { activeUtterances.delete(fallback); if (onEnd) onEnd(); };
          fallback.onerror = () => { activeUtterances.delete(fallback); if (onEnd) onEnd(); };
          synth.speak(fallback);
        } else if (onEnd) {
          onEnd();
        }
      }
    });
    return {
      spoken: true,
      hindiVoiceAvailable: true,
      voiceName: targetLang === 'hi' ? 'Lekha (hi-IN Natural)' : 'Tara (en-IN Natural)',
      fallbackReason: null
    };
  }

  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    if (onEnd) onEnd();
    return { spoken: false, hindiVoiceAvailable: false, fallbackReason: null };
  }
  try {
    stopAllSpeech(synth);
    const utterance = new SpeechSynthesisUtterance(String(text));
    activeUtterances.add(utterance);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.lang = picked.voice?.lang || (targetLang === 'hi' ? 'hi-IN' : 'en-IN');
    if (picked.voice) utterance.voice = picked.voice;
    if (onStart) utterance.onstart = onStart;
    const cleanupUtterance = () => {
      activeUtterances.delete(utterance);
      if (onEnd) onEnd();
    };
    utterance.onend = cleanupUtterance;
    utterance.onerror = cleanupUtterance;
    synth.speak(utterance);
    return {
      spoken: true,
      hindiVoiceAvailable: picked.hindiVoiceAvailable,
      voiceName: picked.voice?.name || utterance.lang,
      fallbackReason: targetLang === 'hi' ? picked.fallbackReason : null
    };
  } catch {
    if (onEnd) onEnd();
    return { spoken: false, hindiVoiceAvailable: false, fallbackReason: null };
  }
}

export function speakAndWait(text, options = {}) {
  return new Promise((resolve) => {
    const {
      enabled = true,
      muted = false,
      synth = typeof window !== 'undefined' ? window.speechSynthesis : null
    } = options;
    if (!enabled || muted || !text) {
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

    const timer = setTimeout(() => finish(true), 18000);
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
