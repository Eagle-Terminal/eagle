type AppSound = 'hover' | 'click';

let context: AudioContext | undefined;
let lastHover = -Infinity;

const tones = {
  hover: [{ delay: 0, duration: 0.045, start: 850, end: 520, gain: 0.04 }],
  click: [
    { delay: 0, duration: 0.052, start: 480, end: 680, gain: 0.05 },
    { delay: 0.035, duration: 0.068, start: 690, end: 920, gain: 0.038 },
  ],
};

function appAudio() {
  if (typeof window.AudioContext !== 'function' || window.navigator.userActivation?.hasBeenActive === false) return;
  try {
    if (!context || context.state === 'closed') {
      context = new window.AudioContext();
      lastHover = -Infinity;
    }
    return context;
  } catch {
    return undefined;
  }
}

export function prepareAppSounds() {
  const audio = appAudio();
  if (audio?.state === 'suspended') void audio.resume().catch(() => {});
}

export function playAppSound(sound: AppSound) {
  const audio = appAudio();
  if (!audio) return;
  function play(audio: AudioContext) {
    if (sound === 'hover' && audio.currentTime - lastHover < 0.028) return;
    if (sound === 'hover') lastHover = audio.currentTime;
    for (const tone of tones[sound]) {
      const start = audio.currentTime + 0.005 + tone.delay;
      const end = start + tone.duration;
      const voice = audio.createOscillator();
      const envelope = audio.createGain();
      voice.type = 'triangle';
      voice.frequency.setValueAtTime(tone.start, start);
      voice.frequency.exponentialRampToValueAtTime(tone.end, end);
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(tone.gain, start + 0.004);
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      voice.connect(envelope);
      envelope.connect(audio.destination);
      voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
      voice.start(start);
      voice.stop(end);
    }
  }

  if (audio.state === 'running') play(audio);
  else if (sound === 'click') void audio.resume().then(() => play(audio)).catch(() => {});
  else prepareAppSounds();
}
