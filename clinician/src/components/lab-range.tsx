import "./lab-range.css";

const format = (value: number) => String(value).replace(".", ",");

export function LabRange({ value, low, high, result, note }: {
  value: number | null;
  low?: number | null;
  high?: number | null;
  result: string;
  note?: string;
}) {
  const lower = low != null && Number.isFinite(low) ? low : null;
  const upper = high != null && Number.isFinite(high) ? high : null;
  const reference = lower !== null && upper !== null ? `${format(lower)}–${format(upper)}`
    : lower !== null ? `≥ ${format(lower)}`
    : upper !== null ? `≤ ${format(upper)}` : null;
  let track: { start: number; width: number; point: number; direction: string } | null = null;
  if (value !== null && Number.isFinite(value) && reference && (lower === null || upper === null || lower < upper)) {
    const minimum = Math.min(value, lower ?? value, upper ?? value);
    const maximum = Math.max(value, lower ?? value, upper ?? value);
    const span = lower !== null && upper !== null ? upper - lower : Math.max(maximum - minimum, Math.abs(lower ?? upper ?? 0) * 0.3, 0.01);
    const padding = span * 0.35;
    const length = maximum - minimum + 2 * padding;
    if (Number.isFinite(length) && length > 0) {
      const position = (n: number) => (n - minimum + padding) / length * 100;
      const start = lower === null ? 0 : position(lower);
      const end = upper === null ? 100 : position(upper);
      const direction = lower !== null && value < lower ? "low" : upper !== null && value > upper ? "high" : "within";
      track = { start, width: end - start, point: position(value), direction };
    }
  }

  return (
    <div className="lab-range">
      {track && (
        <div className="lab-track" aria-hidden="true">
          <span className="lab-band" style={{ left: `${track.start}%`, width: `${track.width}%` }} />
          <span className={`lab-mark ${track.direction}`} style={{ left: `${track.point}%` }} />
        </div>
      )}
      <div className="lab-label">
        <b className={track?.direction}>{result}</b>
        {reference && <span>Ref. {reference}</span>}
      </div>
      {note && <span className="lab-reference-note">{note}</span>}
    </div>
  );
}
