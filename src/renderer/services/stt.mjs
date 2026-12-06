export function isSpeechRecognitionAvailable() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function captureOneCommand({
  muted = false,
  onListeningChange,
  onInterim,
  onTranscript,
  onError
} = {}) {
  if (muted) {
    if (onError) onError({ code: 'MUTED', message: 'Microphone is muted. Unmute it or type a command below.' });
    return { started: false, stop() {} };
  }

  const RecognitionCtor =
    typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  if (!RecognitionCtor) {
    const message = 'Speech-to-text is not supported in this desktop runtime. Use the typed command bar below.';
    if (onError) onError({ code: 'UNSUPPORTED', message });
    return { started: false, stop() {} };
  }

  const recognition = new RecognitionCtor();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finished = false;
  let receivedTranscript = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    if (onListeningChange) onListeningChange(false);
  };

  recognition.onstart = () => {
    if (onListeningChange) onListeningChange(true);
  };

  recognition.onresult = (event) => {
    let interimText = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) finalText += piece;
      else interimText += piece;
    }
    if (interimText && onInterim) onInterim(interimText.trim());
    if (finalText.trim()) {
      receivedTranscript = true;
      finish();
      if (onTranscript) onTranscript(finalText.trim());
    }
  };

  recognition.onerror = (event) => {
    finish();
    const code = event?.error || 'unknown';
    const messages = {
      'not-allowed': 'Microphone permission was denied. Enable mic access in System Settings or use typed commands.',
      'service-not-allowed': 'Speech-to-text service is unavailable in this Electron build. Type your command below.',
      'audio-capture': 'No microphone device was detected. Check your audio input or type your command below.',
      network: 'Speech recognition requires speech service connectivity unavailable here. Type your command below.',
      'no-speech': 'No speech was detected. Click Push to Talk again or type your command.'
    };
    if (onError) {
      onError({
        code,
        message: messages[code] || `Voice input stopped (${code}). Type your command below.`
      });
    }
  };

  recognition.onend = () => {
    const wasFinished = finished;
    finish();
    if (!wasFinished && !receivedTranscript && onError) {
      onError({ code: 'no-speech', message: 'Listening ended with no command captured. Try again or type a command.' });
    }
  };

  try {
    recognition.start();
    return {
      started: true,
      stop() {
        try {
          recognition.stop();
        } catch {}
        finish();
      }
    };
  } catch (err) {
    finish();
    if (onError) {
      onError({
        code: 'START_FAILED',
        message: `Could not start voice capture: ${err.message}. Use the typed command bar below.`
      });
    }
    return { started: false, stop() {} };
  }
}
