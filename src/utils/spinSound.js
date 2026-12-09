/* Tiny synthesized sound effects for Spin & speak (Web Audio, no audio files to load).
   - tick(): short click for each word flip, rising in pitch as the reel slows
   - land(): a soft two-note chime when the word lands
   Browsers only allow audio after a user gesture, so call unlock() from the Spin click handler. */

const STORAGE_KEY = 'articulate_spin_sound';

export function loadSoundPref() {
  try { return localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { return true; }
}

export function saveSoundPref(on) {
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* storage unavailable */ }
}

export function createSpinSound() {
  let ctx = null;

  const get = () => {
    if (ctx) return ctx;
    const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!Ctx) return null;
    try { ctx = new Ctx(); } catch { ctx = null; }
    return ctx;
  };

  const blip = (c, { freq, start = 0, dur = 0.05, gain = 0.07, type = 'triangle' }) => {
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  };

  return {
    /** Create/resume the audio context inside a click handler. */
    unlock() {
      const c = get();
      if (c && c.state === 'suspended') c.resume().catch(() => {});
    },
    /** progress 0..1 through the spin; pitch climbs slightly as it slows down. */
    tick(progress = 0) {
      const c = get();
      if (!c || c.state !== 'running') return;
      blip(c, { freq: 520 + progress * 520, dur: 0.045, gain: 0.06, type: 'square' });
    },
    land() {
      const c = get();
      if (!c || c.state !== 'running') return;
      blip(c, { freq: 659.25, start: 0, dur: 0.22, gain: 0.09, type: 'sine' }); // E5
      blip(c, { freq: 987.77, start: 0.11, dur: 0.38, gain: 0.08, type: 'sine' }); // B5
    },
    close() {
      if (ctx) { try { ctx.close(); } catch { /* ignore */ } ctx = null; }
    },
  };
}
