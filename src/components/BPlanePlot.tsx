import type { ReactNode } from 'react';
import type { BPlaneGeometry, MonteCarloTrial } from '../types/orbital';

interface BPlanePlotProps {
  bPlane: BPlaneGeometry;
  postBurnMiss?: { xiKm: number; zetaKm: number } | null;
  monteCarloCloud?: MonteCarloTrial[];
  height?: number;
  title?: string;
  headerTip?: ReactNode;
}

export function BPlanePlot({
  bPlane,
  postBurnMiss = null,
  monteCarloCloud,
  height = 200,
  title = 'Encounter B-plane (ξ, ζ)',
  headerTip,
}: BPlanePlotProps) {
  const width = 320;
  const pad = 26;
  const cx = width / 2;
  const cy = height / 2 + 2;

  let maxAbs = Math.max(
    0.8,
    bPlane.sigmaMajorKm * 2.4,
    Math.abs(bPlane.missXiKm) * 1.45,
    Math.abs(bPlane.missZetaKm) * 1.45
  );
  if (postBurnMiss) {
    maxAbs = Math.max(maxAbs, Math.abs(postBurnMiss.xiKm) * 1.25, Math.abs(postBurnMiss.zetaKm) * 1.25);
  }
  if (monteCarloCloud && monteCarloCloud.length > 0) {
    const sampleMax = monteCarloCloud.slice(0, 120).reduce(
      (m, t) => Math.max(m, Math.abs(t.missXiKm), Math.abs(t.missZetaKm)),
      0
    );
    maxAbs = Math.max(maxAbs, Math.min(sampleMax * 1.1, maxAbs * 2.6));
  }
  const rangeKm = Math.max(0.5, maxAbs);
  const scale = Math.min(cx - pad, cy - pad) / rangeKm;
  const toX = (xi: number) => cx + xi * scale;
  const toY = (zeta: number) => cy - zeta * scale;

  const deg = -(bPlane.ellipseAngleRad * 180) / Math.PI;
  const rx = bPlane.sigmaMajorKm * scale;
  const ry = bPlane.sigmaMinorKm * scale;
  const hbrPx = Math.max(3.5, bPlane.hbrKm * scale);
  const nomX = toX(bPlane.missXiKm);
  const nomY = toY(bPlane.missZetaKm);
  const postX = postBurnMiss ? toX(postBurnMiss.xiKm) : null;
  const postY = postBurnMiss ? toY(postBurnMiss.zetaKm) : null;

  return (
    <div className="rounded-[10px] border border-[rgba(238,240,244,0.08)] bg-[#0c0d10] p-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="inline-flex items-center text-[12px] font-medium text-[#d2d6df]">
          {title}
          {headerTip}
        </span>
        <span className="font-mono text-[11px] text-[#7d828e] tabular-nums">
          ±{rangeKm.toFixed(rangeKm < 2 ? 2 : 1)} km
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full select-none" role="img" aria-label="Encounter B-plane covariance ellipse plot">
        <line x1={pad} y1={cy} x2={width - pad} y2={cy} stroke="rgba(238,240,244,0.07)" strokeWidth="1" />
        <line x1={cx} y1={14} x2={cx} y2={height - 16} stroke="rgba(238,240,244,0.07)" strokeWidth="1" />

        <g transform={`translate(${nomX}, ${nomY}) rotate(${deg})`}>
          <ellipse cx={0} cy={0} rx={rx * 3} ry={ry * 3} fill="rgba(229,83,88,0.05)" stroke="rgba(229,83,88,0.28)" strokeWidth="1" strokeDasharray="3 3" />
          <ellipse cx={0} cy={0} rx={rx * 2} ry={ry * 2} fill="rgba(223,161,61,0.06)" stroke="rgba(223,161,61,0.36)" strokeWidth="1" />
          <ellipse cx={0} cy={0} rx={rx} ry={ry} fill="rgba(229,83,88,0.14)" stroke="rgba(229,83,88,0.78)" strokeWidth="1.2" />
        </g>

        {monteCarloCloud &&
          monteCarloCloud.slice(0, 220).map((t) => {
            const tx = toX(t.missXiKm);
            const ty = toY(t.missZetaKm);
            if (tx < pad - 6 || tx > width - pad + 6 || ty < 10 || ty > height - 10) return null;
            return (
              <circle
                key={t.trial}
                cx={tx}
                cy={ty}
                r={1.7}
                fill={t.classification === 'FN' ? '#e55358' : t.classification === 'FP' ? '#dfa13d' : '#a0a5b1'}
                opacity={0.55}
              />
            );
          })}

        <circle cx={cx} cy={cy} r={hbrPx} fill="#eef0f4" fillOpacity={0.22} stroke="#eef0f4" strokeWidth={1.1} />
        <circle cx={cx} cy={cy} r={1.8} fill="#eef0f4" />

        <line x1={cx} y1={cy} x2={nomX} y2={nomY} stroke="#e55358" strokeWidth={1.2} strokeDasharray={postBurnMiss ? '3 2' : undefined} />
        <circle cx={nomX} cy={nomY} r={3.2} fill="#e55358" stroke="#0c0d10" strokeWidth={1} />

        {postX !== null && postY !== null && (
          <g>
            <line x1={nomX} y1={nomY} x2={postX} y2={postY} stroke="#42c5b1" strokeWidth={1.2} strokeDasharray="4 2" />
            <circle cx={postX} cy={postY} r={3.8} fill="#42c5b1" stroke="#0c0d10" strokeWidth={1} />
            <g transform={`translate(${postX}, ${postY}) rotate(${deg})`}>
              <ellipse cx={0} cy={0} rx={rx} ry={ry} fill="rgba(66,197,177,0.08)" stroke="rgba(66,197,177,0.6)" strokeWidth="1" />
            </g>
          </g>
        )}

        <text x={width - pad + 4} y={cy + 3.5} fill="#a0a5b1" fontSize="10" fontFamily="IBM Plex Mono, monospace">+ξ</text>
        <text x={cx + 5} y={13} fill="#a0a5b1" fontSize="10" fontFamily="IBM Plex Mono, monospace">+ζ</text>
        <text x={cx} y={height - 3} textAnchor="middle" fill="#7d828e" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
          dM {bPlane.mahalanobis2D.toFixed(2)}σ · 1σ ({bPlane.sigmaMajorKm.toFixed(2)} × {bPlane.sigmaMinorKm.toFixed(2)} km)
        </text>
      </svg>
      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#7d828e]">
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#eef0f4]" aria-hidden="true" /> Primary</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#e55358]" aria-hidden="true" /> Nominal (1–3σ)</span>
        {postBurnMiss && (
          <span className="inline-flex items-center gap-1.5 text-[#72d8c8]"><span className="h-1.5 w-1.5 rounded-full bg-[#42c5b1]" aria-hidden="true" /> Post-burn</span>
        )}
      </div>
    </div>
  );
}
