// Every sound is synthesized: oscillators for tones, one shared noise buffer for thuds and whooshes, and a
// tiny music-box loop on its own bus. The loop is replaced by the Mixkit track in assets/audio/bgm.mp3 when
// it loads (see assets/audio/MUSIC-LICENSE.txt); the six short lines were recorded locally with the macOS
// zh_CN voice "Flo". Nothing is fetched from the internet, so the whole soundtrack works offline.
const STEP_OF_BAR = 8;
const BAR_SECONDS = 60 / 96 / 2;

const MUSIC_FILE = 'assets/audio/bgm.mp3';

// Announcer lines, one file per cue; each cue also gets a minimum gap so cues never machine-gun.
const VOICE = {
  start: 'assets/audio/voice/start.wav',
  go: 'assets/audio/voice/go.wav',
  checkpoint: 'assets/audio/voice/checkpoint.wav',
  win: 'assets/audio/voice/win.wav',
  fall: 'assets/audio/voice/fall.wav',
  secret: 'assets/audio/voice/secret.wav',
};
const VOICE_GAP = { checkpoint: 5, win: 3, fall: 7, secret: 7 };

// Cheerful C-major loop, one entry per eighth note; 0 is a rest.
const MELODY = [
  84, 79, 81, 79, 76, 79, 81, 84,
  86, 84, 81, 79, 76, 74, 72, 74,
  81, 84, 86, 84, 81, 79, 77, 79,
  76, 79, 81, 76, 74, 72, 69, 67,
];
const BASS = [48, 45, 41, 43];
const CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];

const midi = (note) => 440 * 2 ** ((note - 69) / 12);

export function createAudio() {
  let ctx = null;
  let master = null;
  let musicBus = null;
  let songBus = null;
  let songSource = null;
  let voiceBus = null;
  let noise = null;
  let enabled = true;
  let scene = 'home';
  let timer = 0;
  let nextNote = 0;
  let step = 0;
  const voices = new Map();
  const lastSaid = new Map();
  let saidAt = -10;
  let pending = null;

  function makeNoise() {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function tone(when, { freq, to = freq, type = 'sine', dur = 0.2, gain = 0.07, attack = 0.008, glide = 0, vibrato = 0, rate = 6, bus = master }) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), when + (glide || dur * 0.85));
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(when);
      lfo.stop(when + dur + 0.04);
      lfo.onended = () => { lfo.disconnect(); depth.disconnect(); };
    }
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(gain, when + attack);
    env.gain.exponentialRampToValueAtTime(0.0008, when + dur);
    osc.connect(env).connect(bus);
    osc.start(when);
    osc.stop(when + dur + 0.02);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
  }

  function hiss(when, { dur = 0.2, gain = 0.05, from = 1400, to = 400, type = 'bandpass', q = 1 }) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, when);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), when + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(gain, when + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0008, when + dur);
    source.connect(filter).connect(env).connect(master);
    source.start(when);
    source.stop(when + dur + 0.02);
    source.onended = () => { source.disconnect(); filter.disconnect(); env.disconnect(); };
  }

  const bell = (when, note, gain = 0.055, dur = 0.3) => {
    tone(when, { freq: midi(note), type: 'sine', dur, gain });
    tone(when, { freq: midi(note + 12), type: 'triangle', dur: dur * 0.6, gain: gain * 0.25 });
  };

  const play = {
    // A light "boing" with a puff of air, the way a jumping mascot should sound.
    jump(now) {
      tone(now, { freq: 340, to: 760, type: 'triangle', dur: 0.16, gain: 0.08 });
      hiss(now, { dur: 0.08, gain: 0.014, from: 2400, to: 1000, type: 'highpass' });
    },
    // Stars get a sparkle two-note chime; coins a plain bright ding, so the island still sounds different.
    star(now) {
      bell(now, 88, 0.05, 0.24);
      bell(now + 0.075, 91, 0.045, 0.3);
      tone(now, { freq: 2637, type: 'sine', dur: 0.16, gain: 0.014 });
    },
    coin(now) {
      bell(now, 91, 0.05, 0.16);
      bell(now + 0.07, 96, 0.045, 0.22);
    },
    checkpoint(now) {
      [79, 83, 88].forEach((note, index) => bell(now + index * 0.07, note, 0.045, 0.42));
    },
    roll(now) {
      hiss(now, { dur: 0.28, gain: 0.05, from: 600, to: 2600, q: 0.8 });
      tone(now, { freq: 130, to: 90, dur: 0.2, gain: 0.06 });
    },
    bump(now) {
      tone(now, { freq: 150, to: 70, dur: 0.18, gain: 0.11 });
      hiss(now, { dur: 0.12, gain: 0.06, from: 900, to: 200, type: 'lowpass' });
    },
    fall(now) {
      tone(now, { freq: 780, to: 180, dur: 0.5, gain: 0.065, vibrato: 30, rate: 7 });
      hiss(now, { dur: 0.5, gain: 0.018, from: 1200, to: 300 });
    },
    spring(now) {
      tone(now, { freq: 170, to: 620, type: 'triangle', dur: 0.16, gain: 0.08 });
      tone(now + 0.16, { freq: 620, to: 330, type: 'triangle', dur: 0.18, gain: 0.055, vibrato: 26, rate: 16 });
    },
    win(now) {
      [72, 76, 79, 84].forEach((note, index) => bell(now + index * 0.1, note, 0.055, 0.5));
      [60, 64, 67].forEach((note) => tone(now + 0.3, { freq: midi(note), type: 'triangle', dur: 0.9, gain: 0.02 }));
      hiss(now + 0.3, { dur: 0.5, gain: 0.012, from: 4000, to: 3000, type: 'highpass' });
    },
  };

  function schedule() {
    if (!ctx) return;
    const playing = enabled && ctx.state === 'running' && (scene === 'home' || scene === 'playing' || scene === 'complete');
    // The song keeps running across pause so it resumes mid-phrase; only its gain follows the scene.
    if (songSource) {
      songBus.gain.setTargetAtTime(playing ? 0.6 : 0, ctx.currentTime, 0.08);
      return;
    }
    if (!playing) { nextNote = Math.max(nextNote, ctx.currentTime + 0.1); return; }
    if (nextNote < ctx.currentTime) nextNote = ctx.currentTime + 0.05;
    const horizon = ctx.currentTime + 0.35;
    while (nextNote < horizon) {
      const bar = Math.floor(step / STEP_OF_BAR) % 4;
      const beat = step % STEP_OF_BAR;
      const note = MELODY[step % MELODY.length];
      if (note) {
        const at = nextNote + (beat === 0 ? 0 : 0.002);
        tone(at, { freq: midi(note), dur: 0.42, gain: 0.045, attack: 0.004, bus: musicBus });
        tone(at, { freq: midi(note + 12), type: 'triangle', dur: 0.24, gain: 0.008, bus: musicBus });
      }
      if (beat === 0 || beat === 4) {
        tone(nextNote, { freq: midi(BASS[bar]), type: 'triangle', dur: 0.5, gain: 0.05, bus: musicBus });
      }
      if (beat === 0) {
        for (const chordNote of CHORDS[bar]) {
          tone(nextNote, { freq: midi(chordNote), dur: 1.7, gain: 0.011, attack: 0.12, bus: musicBus });
        }
      }
      nextNote += BAR_SECONDS;
      step = (step + 1) % (STEP_OF_BAR * 4);
    }
  }

  // The file song replaces the synthesized loop once decoded; until then (or if the file is missing) the
  // synth loop below keeps the soundtrack going.
  function loadSong() {
    fetch(MUSIC_FILE)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((body) => (body ? ctx.decodeAudioData(body) : null))
      .then((buffer) => {
        if (!buffer) return;
        songSource = ctx.createBufferSource();
        songSource.buffer = buffer;
        songSource.loop = true;
        songSource.connect(songBus);
        songSource.start();
      })
      .catch(() => {}); // Same story as the voice lines: no file, no problem, the synth covers it.
  }

  function loadVoices() {
    for (const [name, url] of Object.entries(VOICE)) {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((body) => (body ? ctx.decodeAudioData(body) : null))
        .then((buffer) => {
          if (!buffer) return;
          voices.set(name, buffer);
          if (pending === name) { pending = null; speak(name); }
        })
        .catch(() => {}); // A missing line just stays silent; the synth SFX still carries the game.
    }
  }

  // Ducks the music under a line, then lifts it back, so a 2 s sentence stays readable over the loop.
  function speak(name) {
    if (!enabled || !ctx) return;
    const buffer = voices.get(name);
    if (!buffer) { pending = name; return; }
    const now = ctx.currentTime;
    if (now - saidAt < 0.9) return;
    if (now < (lastSaid.get(name) ?? -Infinity) + (VOICE_GAP[name] ?? 3)) return;
    lastSaid.set(name, now);
    saidAt = now;
    musicBus.gain.cancelScheduledValues(now);
    musicBus.gain.setTargetAtTime(0.18, now, 0.06);
    musicBus.gain.setTargetAtTime(0.5, now + buffer.duration, 0.3);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(voiceBus);
    source.start(now + 0.02);
    source.onended = () => source.disconnect();
  }

  return {
    // Called from a real click/tap; browsers only start audio after one.
    unlock() {
      if (!ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.value = 0.85;
        master.connect(ctx.destination);
        musicBus = ctx.createGain();
        musicBus.gain.value = 0.5;
        musicBus.connect(master);
        songBus = ctx.createGain();
        songBus.gain.value = 0;
        songBus.connect(musicBus);
        voiceBus = ctx.createGain();
        voiceBus.gain.value = 0.9;
        voiceBus.connect(master);
        noise = makeNoise();
        loadSong();
        loadVoices();
        // A tab left in the background must not keep the soundtrack audible behind whatever the child is
        // looking at now; hiding silences the game, showing it brings the music back.
        document.addEventListener('visibilitychange', () => {
          if (!master || !ctx) return;
          master.gain.setTargetAtTime(document.hidden || !enabled ? 0 : 0.85, ctx.currentTime, 0.05);
        });
        nextNote = ctx.currentTime + 0.3;
        timer = setInterval(schedule, 80);
      }
      // Safari parks the context as 'interrupted' as well as 'suspended', and both need the resume.
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      return ctx;
    },
    get state() { return ctx ? ctx.state : 'closed'; },
    // Muting at the master means anything already in flight - a voice line, queued synth notes, the song -
    // goes quiet immediately, not just the next thing asking to play.
    setEnabled(on) {
      enabled = on;
      if (master && ctx) master.gain.setTargetAtTime(on ? 0.85 : 0, ctx.currentTime, 0.02);
    },
    setScene(next) { scene = next; },
    play(kind) {
      if (!enabled || !ctx || ctx.state !== 'running') return;
      play[kind]?.(ctx.currentTime + 0.005);
    },
    say(name) { speak(name); },
    stop() {
      clearInterval(timer);
      timer = 0;
      if (ctx) ctx.close().catch(() => {});
      ctx = null;
    },
  };
}
