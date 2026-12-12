import { useEffect, useState } from 'react';

/** Session progress bar: 1 min speaking = 10%, 10 min = 100% (mic-on time only). */
const SESSION_PROGRESS_FULL_SECONDS = 10 * 60;

const mmss = (total) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

/**
 * Seconds of mic-on time: the saved total plus the segment currently being recorded.
 * The 500 ms tick lives here, so only these small components re-render, not the whole practice page.
 */
function useLiveSeconds(accumulated, listening, startRef) {
  const [segment, setSegment] = useState(0);
  useEffect(() => {
    if (!listening) return undefined;
    const tick = () => {
      if (startRef.current) setSegment((Date.now() - startRef.current) / 1000);
    };
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 500);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      setSegment(0);
    };
  }, [listening, startRef]);
  return Math.floor(accumulated + (listening ? segment : 0));
}

/** "mm:ss" speaking time (for the small chip in the stage header). */
export function PracticeClock({ accumulated, listening, startRef }) {
  return <>{mmss(useLiveSeconds(accumulated, listening, startRef))}</>;
}

/** Big timer + progress bar + caption for the side card. */
export function PracticeSummary({ accumulated, listening, startRef, captionSuffix = '' }) {
  const seconds = useLiveSeconds(accumulated, listening, startRef);
  const progress = Math.min(100, Math.round((seconds / SESSION_PROGRESS_FULL_SECONDS) * 100));
  return (
    <>
      <div className="agent-timer">{mmss(seconds)}</div>
      <div className="ui-progress" style={{ margin: '12px 0 8px' }}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <p className="ui-card-sub">
        {progress >= 100 ? 'You reached the 10-minute goal. Great session.' : `${progress}% of a 10-minute session${captionSuffix}`}
      </p>
    </>
  );
}