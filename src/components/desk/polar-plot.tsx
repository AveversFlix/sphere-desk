import { useState } from "react";
import { FREQ_LABELS } from "@/lib/acoustics/types";
import type { SpeakerModel } from "@/lib/acoustics/types";

type Plane = "h" | "v" | "both";

function point(angle: number, db: number, cx: number, cy: number, radius: number): [number, number] {
  const mag = Math.max(0, Math.min(1, (db + 30) / 30));
  const rad = (angle * Math.PI) / 180;
  return [cx + Math.sin(rad) * radius * mag, cy - Math.cos(rad) * radius * mag];
}

function pathOf(polar: number[], cx: number, cy: number, radius: number): string {
  const parts: string[] = [];
  for (let a = 0; a < 360; a++) {
    const [x, y] = point(a, polar[a] ?? -30, cx, cy, radius);
    parts.push(`${a === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${parts.join(" ")} Z`;
}

export function PolarPlot({ model }: { model: SpeakerModel }) {
  const [plane, setPlane] = useState<Plane>("both");
  const cx = 100;
  const cy = 100;
  const radius = 72;
  return (
    <div className="stack">
      <div className="seg" role="group" aria-label="Polar plane">
        {(
          [
            ["h", "Horizontal"],
            ["v", "Vertical"],
            ["both", "Both"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={plane === id} onClick={() => setPlane(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="polar-wrap">
        <svg viewBox="0 0 200 200" role="img" aria-label="Directivity at 1, 2, 4 and 8 kilohertz">
          {[0, -6, -12, -18, -24].map((db) => (
            <circle key={db} className="polar-ring" cx={cx} cy={cy} r={(radius * (db + 30)) / 30} />
          ))}
          <line className="polar-axis" x1={cx} y1={18} x2={cx} y2={182} />
          <line className="polar-axis" x1={18} y1={cy} x2={182} y2={cy} />
          <text className="polar-label" x={cx + 4} y={16}>0°</text>
          <text className="polar-label" x={184} y={cy + 3}>90°</text>
          <text className="polar-label" x={cx + 4} y={196}>180°</text>
          <text className="polar-label" x={4} y={cy + 3}>270°</text>
          {FREQ_LABELS.map((_, fi) =>
            plane !== "v" ? (
              <path key={`h${fi}`} className={`band band-${fi}`} d={pathOf(model.horizontal[fi], cx, cy, radius)} />
            ) : null,
          )}
          {FREQ_LABELS.map((_, fi) =>
            plane !== "h" ? (
              <path key={`v${fi}`} className={`band band-${fi} v`} d={pathOf(model.vertical[fi], cx, cy, radius)} />
            ) : null,
          )}
        </svg>
      </div>
      <p className="note">
        Outer ring is on axis (0 dB). Center is −30 dB. Solid is horizontal, dashed is vertical. 0° is the aim, 180° is the rear.
      </p>
      <div className="actions" aria-hidden="true">
        {FREQ_LABELS.map((label, fi) => (
          <span key={label} className="chip">
            <i className={`swatch swatch-${fi}`} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
