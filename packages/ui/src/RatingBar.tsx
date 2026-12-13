import { GRADES, type Grade } from '@naklearn/core';

const LABELS: Record<Grade, string> = { 1: 'Nochmal', 2: 'Schwer', 3: 'Gut', 4: 'Einfach', 5: 'Morgen' };

export function RatingBar({ intervals, onRate, disabled }: { intervals: Record<Grade, string>; onRate: (g: Grade) => void; disabled?: boolean }) {
  return (
    <div className="rating-bar">
      {GRADES.map((g) => (
        <button key={g} className={`rate rate-${g}`} disabled={disabled} onClick={() => onRate(g)} title={g === 5 ? 'Wie Gut, aber morgen wieder fällig' : undefined}>
          <span className="rate-interval">{intervals[g]}</span>
          <span className="rate-label">{LABELS[g]}</span>
        </button>
      ))}
    </div>
  );
}
