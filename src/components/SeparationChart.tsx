import { useId, useState } from 'react';

interface SeparationSample {
  offsetSec: number;
  distKm: number;
}

interface SeparationChartProps {
  nominalSamples: SeparationSample[];
  postBurnSamples?: SeparationSample[] | null;
  safetyThresholdKm?: number;
  height?: number;
}

function niceCeil(val: number): { max: number; step: number } {
  const safe = Math.max(2, val);
  const rawStep = safe / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 2.5 ? 2.5 * mag : norm <= 5 ? 5 * mag : 10 * mag;
  return { max: Math.ceil(safe / step) * step, step };
}

export function SeparationChart({
  nominalSamples,
  postBurnSamples,
  safetyThresholdKm = 1.0,
  height = 155,
}: SeparationChartProps) {
  const [hoverT, setHoverT] = useState<number | null>(null);
  const clipId = useId();

  const width = 420;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxSec = nominalSamples.length > 0 ? Math.max(...nominalSamples.map((s) => s.offsetSec)) : 8;
  const peakNom = Math.max(...nominalSamples.map((s) => s.distKm), safetyThresholdKm * 1.5);
  const peakPost = postBurnSamples ? Math.max(...postBurnSamples.map((s) => s.distKm)) : 0;
  const minNom = Math.min(...nominalSamples.map((s) => s.distKm));
  const minPost = postBurnSamples ? Math.min(...postBurnSamples.map((s) => s.distKm)) : minNom;

  const focusedY = Math.max(safetyThresholdKm * 2.4, minPost * 3.2, 3.0);
  const { max: yMax, step: yStep } = niceCeil(Math.min(Math.max(peakNom, peakPost) * 1.05, Math.max(focusedY, 4.0)));
  const xSpanEst = Math.max(0.4, Math.min(Math.abs(maxSec), (yMax / Math.max(1, Math.abs(peakNom / Math.max(0.5, maxSec)))) * 1.05));
  const xMin = -xSpanEst;
  const xMax = xSpanEst;

  const xOf = (sec: number) => padL + ((sec - xMin) / Math.max(0.2, xMax - xMin)) * plotW;
  const yOf = (km: number) => padT + plotH - (Math.min(yMax, Math.max(0, km)) / yMax) * plotH;

  const vEff = peakNom > minNom ? Math.sqrt(Math.max(0.1, peakNom * peakNom - minNom * minNom)) / Math.max(0.5, Math.abs(maxSec)) : 10;
  const buildSmooth = (missKm: number) => {
    const out: SeparationSample[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = xMin + (i / 48) * (xMax - xMin);
      out.push({ offsetSec: t, distKm: Math.hypot(missKm, vEff * t) });
    }
    return out;
  };
  const nomCurve = buildSmooth(minNom);
  const postCurve = postBurnSamples && postBurnSamples.length > 0 ? buildSmooth(minPost) : null;

  const toPath = (pts: SeparationSample[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.offsetSec).toFixed(1)} ${yOf(p.distKm).toFixed(1)}`).join(' ');

  const yTicks: number[] = [];
  for (let v = 0; v <= yMax + yStep * 0.01; v += yStep) yTicks.push(Number(v.toFixed(2)));
  const fmtSpan = xMax < 1 ? xMax.toFixed(1) : xMax.toFixed(0);

  const hoverNom = hoverT !== null ? Math.hypot(minNom, vEff * hoverT) : null;
  const hoverPost = hoverT !== null && postCurve ? Math.hypot(minPost, vEff * hoverT) : null;

  return (
    <div className="rounded-[10px] border border-[rgba(238,240,244,0.08)] bg-[#0c0d10] p-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[12px] font-medium text-[#d2d6df]">Separation range (km)</span>
        <span className="font-mono text-[10.5px] text-[#a0a5b1] tabular-nums">
          {hoverT !== null && hoverNom !== null
            ? `${hoverT >= 0 ? '+' : ''}${hoverT.toFixed(2)}s · ${hoverNom.toFixed(2)}${hoverPost !== null ? ` → ${hoverPost.toFixed(2)}` : ''} km`
            : `±${fmtSpan} s · Hover curve`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full cursor-crosshair select-none"
        role="img"
        aria-label="Separation range curve around TCA"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const vx = ((e.clientX - rect.left) / rect.width) * width;
          const clamped = Math.max(padL, Math.min(width - padR, vx));
          setHoverT(xMin + ((clamped - padL) / plotW) * (xMax - xMin));
        }}
        onMouseLeave={() => setHoverT(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
        </defs>
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={padL} y1={yOf(t)} x2={width - padR} y2={yOf(t)} stroke="rgba(238,240,244,0.06)" strokeWidth={1} />
            <text x={padL - 6} y={yOf(t) + 3.5} textAnchor="end" fill="#a0a5b1" fontSize="10" fontFamily="IBM Plex Mono, monospace">
              {t % 1 === 0 ? t.toFixed(0) : t.toFixed(1)}
            </text>
          </g>
        ))}

        <line x1={xOf(0)} y1={padT} x2={xOf(0)} y2={padT + plotH} stroke="rgba(238,240,244,0.16)" strokeWidth={1} strokeDasharray="3 3" />
        <text x={xOf(0)} y={padT + plotH + 16} textAnchor="middle" fill="#eef0f4" fontSize="10" fontFamily="IBM Plex Mono, monospace">TCA</text>
        <text x={padL} y={padT + plotH + 16} textAnchor="start" fill="#a0a5b1" fontSize="10" fontFamily="IBM Plex Mono, monospace">-{fmtSpan}s</text>
        <text x={width - padR} y={padT + plotH + 16} textAnchor="end" fill="#a0a5b1" fontSize="10" fontFamily="IBM Plex Mono, monospace">+{fmtSpan}s</text>

        <line x1={padL} y1={yOf(safetyThresholdKm)} x2={width - padR} y2={yOf(safetyThresholdKm)} stroke="#dfa13d" strokeWidth={1} strokeDasharray="4 3" opacity={0.75} />
        <g clipPath={`url(#${clipId})`}>
          <path d={toPath(nomCurve)} fill="none" stroke="#e55358" strokeWidth={1.9} />
          {postCurve && <path d={toPath(postCurve)} fill="none" stroke="#42c5b1" strokeWidth={2.1} />}
        </g>

        {hoverT !== null && hoverNom !== null && (
          <g>
            <line x1={xOf(hoverT)} y1={padT} x2={xOf(hoverT)} y2={padT + plotH} stroke="rgba(238,240,244,0.35)" strokeWidth={1} />
            <circle cx={xOf(hoverT)} cy={yOf(hoverNom)} r={3.2} fill="#e55358" />
            {hoverPost !== null && <circle cx={xOf(hoverT)} cy={yOf(hoverPost)} r={3.2} fill="#42c5b1" />}
          </g>
        )}
      </svg>
      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#7d828e]">
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 bg-[#e55358]" aria-hidden="true" /> Nominal</span>
        {postBurnSamples && (
          <span className="inline-flex items-center gap-1.5 text-[#72d8c8]"><span className="h-0.5 w-3 bg-[#42c5b1]" aria-hidden="true" /> Post-burn</span>
        )}
        <span className="inline-flex items-center gap-1.5 text-[#e9c47e]"><span className="h-0.5 w-3 border-t border-dashed border-[#dfa13d]" aria-hidden="true" /> {safetyThresholdKm.toFixed(1)} km gate</span>
      </div>
    </div>
  );
}
