import '../styles/spin.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSpinWord, submitSpin } from '../services/api';
import { usePageNavbar } from '../contexts/PageNavbarContext';
import { MicIcon, RefreshIcon, SparkIcon, SearchIcon, StopIcon, ClockIcon, VolumeIcon, VolumeOffIcon } from '../components/icons';
import { createSpinSound, loadSoundPref, saveSoundPref } from '../utils/spinSound';

const SPEAK_SECONDS = 60;
const RESEARCH_SECONDS = 180;
/** A recording shorter than this is not worth analysing. */
const MIN_SPOKEN_SECONDS = 5;

const MODES = [
  { key: 'off_the_cuff', label: 'Off the cuff', hint: 'Minimal prep. Think quick on your feet.' },
  { key: 'deep_research', label: 'Deep research', hint: 'Take 3 minutes to read up on it first, then explain it out loud.' },
];

const DEFAULT_CATEGORIES = [
  { key: 'general', label: 'General' },
  { key: 'tech', label: 'Tech' },
  { key: 'career', label: 'Career' },
  { key: 'society', label: 'Society' },
  { key: 'science', label: 'Science' },
  { key: 'culture', label: 'Culture' },
];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const MIC_SUPPORTED = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window !== 'undefined' && !!window.MediaRecorder;

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(1, '0')}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

function micErrorMessage(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access is blocked. Click the lock icon next to the web address, allow the microphone for this site, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in or check your device settings.';
  if (name === 'NotReadableError') return 'Your microphone is being used by another app. Close it and try again.';
  return err?.message || 'Could not start the microphone.';
}

function pickMimeType() {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return options.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

export default function Spin() {
  const navigate = useNavigate();
  const { setPageNavbar } = usePageNavbar();

  const [mode, setMode] = useState('off_the_cuff');
  const [category, setCategory] = useState('general');
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [word, setWord] = useState('');
  const [spinning, setSpinning] = useState(false);
  /* While the reel spins we flash decoy words; flipKey/landKey replay the CSS animations. */
  const [reelWord, setReelWord] = useState('');
  const [flipKey, setFlipKey] = useState(0);
  const [landKey, setLandKey] = useState(0);
  const [soundOn, setSoundOn] = useState(loadSoundPref);
  /* idle -> (prep, deep research only) -> speaking -> analyzing */
  const [phase, setPhase] = useState('idle');
  const [prepLeft, setPrepLeft] = useState(RESEARCH_SECONDS);
  const [speakLeft, setSpeakLeft] = useState(SPEAK_SECONDS);
  const [notes, setNotes] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const startedAtRef = useRef(0);
  const tickRef = useRef(null);
  const audioCtxRef = useRef(null);
  const meterRef = useRef(null);
  const finishingRef = useRef(false);
  const wordRef = useRef('');
  const soundRef = useRef(null);
  if (!soundRef.current) soundRef.current = createSpinSound();
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const firstLoadRef = useRef(true);
  wordRef.current = word;

  useEffect(() => {
    setPageNavbar({ title: 'Spin & speak' });
    return () => setPageNavbar({});
  }, [setPageNavbar]);

  const stopMic = useCallback(() => {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    if (meterRef.current) { cancelAnimationFrame(meterRef.current); meterRef.current = null; }
    if (audioCtxRef.current) { try { audioCtxRef.current.close(); } catch { /* ignore */ } audioCtxRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    setLevel(0);
  }, []);

  useEffect(() => () => {
    const r = recorderRef.current;
    if (r && r.state !== 'inactive') { r.onstop = null; try { r.stop(); } catch { /* ignore */ } }
    stopMic();
    soundRef.current?.close();
  }, [stopMic]);

  /* ---- spin ---- */
  const requestIdRef = useRef(0);
  const loadWord = useCallback(async (m, c, exclude = '', { animate = false } = {}) => {
    const id = ++requestIdRef.current;
    setError('');
    setReelWord('');
    setSpinning(true);
    try {
      const data = await getSpinWord({ mode: m, category: c, exclude });
      if (id !== requestIdRef.current) return; // a newer request replaced this one
      if (Array.isArray(data.categories) && data.categories.length) setCategories(data.categories);

      if (animate && !prefersReducedMotion()) {
        /* Slot-machine reel: flip through decoy words, slowing down, then land on the real one. */
        const reel = Array.isArray(data.reel) && data.reel.length ? data.reel : [data.word];
        const steps = Math.min(18, Math.max(10, reel.length + 4));
        let last = '';
        for (let i = 0; i < steps; i += 1) {
          if (id !== requestIdRef.current) return;
          let next = reel[Math.floor(Math.random() * reel.length)];
          for (let tries = 0; next === last && reel.length > 1 && tries < 5; tries += 1) next = reel[Math.floor(Math.random() * reel.length)];
          last = next;
          setReelWord(next);
          setFlipKey((k) => k + 1);
          if (soundOnRef.current) soundRef.current.tick(i / steps);
          await sleep(55 + 190 * (i / steps) ** 2);
        }
        if (id !== requestIdRef.current) return;
      }

      setWord(data.word);
      setNotes('');
      setPrepLeft(data.prep_seconds || RESEARCH_SECONDS);
      setLandKey((k) => k + 1);
      if (animate && soundOnRef.current) soundRef.current.land();
    } catch (e) {
      if (id !== requestIdRef.current) return;
      setError(e?.error || e?.detail || 'Could not get a word. Check your connection and try again.');
    } finally {
      if (id === requestIdRef.current) { setSpinning(false); setReelWord(''); }
    }
  }, []);

  const unlockSound = () => { if (soundOnRef.current) soundRef.current.unlock(); };

  const spin = () => {
    if (spinning || phase !== 'idle') return;
    unlockSound();
    loadWord(mode, category, word, { animate: true });
  };

  /* A fresh word on first load (no animation) and whenever the mode or category changes (spins). */
  useEffect(() => {
    const animate = !firstLoadRef.current;
    firstLoadRef.current = false;
    loadWord(mode, category, '', { animate });
  }, [mode, category, loadWord]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    saveSoundPref(next);
    if (next) soundRef.current.unlock();
  };

  const changeMode = (m) => { if (phase === 'idle' && m !== mode) { unlockSound(); setMode(m); } };

  /* ---- research countdown (deep research only) ---- */
  const startPrep = () => {
    setError('');
    setPrepLeft(RESEARCH_SECONDS);
    setPhase('prep');
  };

  useEffect(() => {
    if (phase !== 'prep') return undefined;
    const startedAt = Date.now();
    const id = setInterval(() => {
      const left = RESEARCH_SECONDS - Math.floor((Date.now() - startedAt) / 1000);
      setPrepLeft(Math.max(0, left));
      if (left <= 0) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [phase]);

  /* ---- speaking ---- */
  const finish = useCallback(() => {
    if (finishingRef.current) return;
    const r = recorderRef.current;
    if (!r || r.state === 'inactive') return;
    finishingRef.current = true;
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    r.stop(); // onstop uploads
  }, []);

  const startSpeaking = async () => {
    setError('');
    if (!MIC_SUPPORTED) { setError('This browser cannot record audio. Try the latest Chrome, Edge, Firefox or Safari.'); return; }
    if (!window.isSecureContext) { setError('The microphone needs a secure (https) connection.'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError(micErrorMessage(e));
      return;
    }
    streamRef.current = stream;

    /* Live level bar so people can see the mic is working. */
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const loop = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) { const v = (data[i] - 128) / 128; sum += v * v; }
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 5));
        meterRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch { /* the meter is optional */ }

    const mimeType = pickMimeType();
    let recorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch (e) {
      stopMic();
      setError(micErrorMessage(e));
      return;
    }
    chunksRef.current = [];
    finishingRef.current = false;
    recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data); };
    recorder.onstop = async () => {
      const spoken = Math.min(SPEAK_SECONDS + 5, (Date.now() - startedAtRef.current) / 1000);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
      stopMic();
      recorderRef.current = null;
      if (spoken < MIN_SPOKEN_SECONDS || blob.size < 1000) {
        setPhase('idle');
        setSpeakLeft(SPEAK_SECONDS);
        setError('That was too short to analyse. Tap Start and speak for at least a few seconds.');
        return;
      }
      setPhase('analyzing');
      try {
        const session = await submitSpin({ audioBlob: blob, word: wordRef.current, mode, category, spokenDurationSeconds: spoken });
        navigate(`/conversations/${session.id}`, { replace: true });
      } catch (e) {
        setPhase('idle');
        setSpeakLeft(SPEAK_SECONDS);
        setError(e?.error || e?.detail || 'Something went wrong while analysing your answer. Please try again.');
      }
    };
    recorderRef.current = recorder;
    recorder.start(1000);
    startedAtRef.current = Date.now();
    setSpeakLeft(SPEAK_SECONDS);
    setPhase('speaking');
    tickRef.current = setInterval(() => {
      const left = SPEAK_SECONDS - (Date.now() - startedAtRef.current) / 1000;
      setSpeakLeft(Math.max(0, left));
      if (left <= 0) finish();
    }, 200);
  };

  const cancelSpeaking = () => {
    const r = recorderRef.current;
    if (r && r.state !== 'inactive') { r.onstop = null; try { r.stop(); } catch { /* ignore */ } }
    recorderRef.current = null;
    stopMic();
    setPhase('idle');
    setSpeakLeft(SPEAK_SECONDS);
  };

  /* ---- display helpers ---- */
  const modeInfo = MODES.find((m) => m.key === mode);
  const ring = useMemo(() => {
    const r = 70;
    const c = 2 * Math.PI * r;
    return { r, c, offset: c * (1 - speakLeft / SPEAK_SECONDS) };
  }, [speakLeft]);
  const searchUrl = word ? `https://www.google.com/search?q=${encodeURIComponent(word)}` : '#';
  const busy = phase !== 'idle';

  return (
    <div className="spin-page">
      <header className="ui-page-head">
        <div>
          <span className="ui-eyebrow">Spin &amp; speak</span>
          <h1 className="ui-h1">Get a word. Speak for one minute.</h1>
          <p className="ui-sub">
            Spin for a random word, {mode === 'deep_research' ? 'research it for three minutes, ' : ''}then talk about it for 60 seconds.
            You get a report on your pace, filler words and more.
          </p>
        </div>
      </header>

      <section className="ui-card spin-card">
        <div className="spin-controls">
          <div className="ui-segment" role="radiogroup" aria-label="Practice mode">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={mode === m.key}
                className={mode === m.key ? 'is-active' : ''}
                onClick={() => changeMode(m.key)}
                disabled={busy || spinning}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="spin-controls-right">
          <select
            className="ui-select spin-category"
            value={category}
            onChange={(e) => { unlockSound(); setCategory(e.target.value); }}
            disabled={busy || spinning}
            aria-label="Category"
          >
            {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
            <button
              type="button"
              className="ui-icon-btn"
              onClick={toggleSound}
              aria-pressed={soundOn}
              aria-label={soundOn ? 'Mute sound effects' : 'Turn on sound effects'}
              title={soundOn ? 'Sound on' : 'Sound off'}
            >
              {soundOn ? <VolumeIcon /> : <VolumeOffIcon />}
            </button>
          </div>
        </div>
        <p className="spin-mode-hint">{modeInfo.hint}</p>

        {phase !== 'speaking' && phase !== 'analyzing' && (
          <div className="spin-stage">
            <span className="spin-label">{phase === 'prep' ? 'Research time' : spinning ? 'Drawing…' : 'Your word'}</span>
            <div
              key={spinning ? `f${flipKey}` : `l${landKey}`}
              className={`spin-word ${spinning ? 'is-spinning' : landKey > 0 ? 'is-landed' : ''}`}
              aria-live="polite"
            >
              {(spinning && reelWord) || word || '…'}
            </div>

            {phase === 'idle' && (
              <div className="spin-actions">
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-lg" onClick={spin} disabled={spinning}>
                  <RefreshIcon className={spinning ? 'spin-icon-turn' : ''} /> {spinning ? 'Spinning…' : word ? 'Spin again' : 'Spin'}
                </button>
                {mode === 'deep_research' ? (
                  <button type="button" className="ui-btn ui-btn-primary ui-btn-lg" onClick={startPrep} disabled={!word || spinning}>
                    <SearchIcon /> Start research (3 min)
                  </button>
                ) : (
                  <button type="button" className="ui-btn ui-btn-primary ui-btn-lg" onClick={startSpeaking} disabled={!word || spinning}>
                    <MicIcon /> Start 1 min timer
                  </button>
                )}
              </div>
            )}

            {phase === 'prep' && (
              <div className="spin-prep">
                <div className="spin-prep-top">
                  <span className="spin-timer-chip"><ClockIcon /> {mmss(prepLeft)}</span>
                  <a className="ui-btn ui-btn-secondary ui-btn-sm" href={searchUrl} target="_blank" rel="noopener noreferrer">
                    <SearchIcon /> Search the web
                  </a>
                </div>
                <textarea
                  className="ui-textarea spin-notes"
                  rows={5}
                  placeholder="Jot down key facts, an example or two, and how you will open. Notes are for you only and are not saved."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <div className="spin-actions">
                  <button type="button" className="ui-btn ui-btn-ghost" onClick={() => setPhase('idle')}>Back</button>
                  <button type="button" className="ui-btn ui-btn-primary ui-btn-lg" onClick={startSpeaking}>
                    <MicIcon /> {prepLeft === 0 ? 'Time is up. Start speaking' : 'Start 1 min timer'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {phase === 'speaking' && (
          <div className="spin-stage">
            <span className="spin-label">Speak about</span>
            <div className="spin-word spin-word-sm">{word}</div>
            <div className="spin-clock" role="timer" aria-label={`${Math.ceil(speakLeft)} seconds left`}>
              <svg viewBox="0 0 160 160" width="200" height="200" aria-hidden>
                <circle cx="80" cy="80" r={ring.r} className="spin-ring-track" />
                <circle cx="80" cy="80" r={ring.r} className="spin-ring-fill" strokeDasharray={ring.c} strokeDashoffset={ring.offset} transform="rotate(-90 80 80)" />
              </svg>
              <div className="spin-clock-num">{Math.ceil(speakLeft)}<small>sec</small></div>
            </div>
            <div className="spin-meter" aria-hidden><span style={{ width: `${Math.round(level * 100)}%` }} /></div>
            <p className="spin-hint">Keep talking until the timer ends. Recording stops by itself.</p>
            <div className="spin-actions">
              <button type="button" className="ui-btn ui-btn-ghost" onClick={cancelSpeaking}>Cancel</button>
              <button type="button" className="ui-btn ui-btn-danger" onClick={finish}>
                <StopIcon /> Finish early
              </button>
            </div>
          </div>
        )}

        {phase === 'analyzing' && (
          <div className="spin-stage">
            <span className="spin-label">Analysing</span>
            <div className="spin-word spin-word-sm">{word}</div>
            <div className="spin-loader" aria-hidden><SparkIcon /></div>
            <p className="spin-hint">Transcribing your answer and measuring pace and filler words. This takes a few seconds.</p>
          </div>
        )}

        {error && <div className="ui-alert ui-alert-error spin-error" role="alert">{error}</div>}
      </section>

      <p className="spin-note">Uses your microphone. Your minute counts toward your monthly practice time.</p>
    </div>
  );
}
