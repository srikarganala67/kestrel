import { useEffect, useRef, useState } from 'react';
import type { ConjunctionEvent, ManeuverCandidate, OrbitalObject } from '../types/orbital';
import { GROUND_STATIONS } from '../data/groundStations';
import { DEG2RAD } from '../engine/constants';
import { getWorldAtlas } from '../engine/earthAtlas';
import {
  eciToGeodeticPoint,
  getSunDirection,
  propagateSgp4,
  sampleOrbitTrack,
  samplePostBurnTrack,
} from '../engine/propagator';
import { riskColorHex } from './ui/format';

interface GroundTrack2DProps {
  catalog: OrbitalObject[];
  simTimeMs: number;
  selectedConjunction: ConjunctionEvent | null;
  selectedObjectId: string | null;
  stagedManeuver: ManeuverCandidate | null;
  showTerminator: boolean;
  showGroundStations: boolean;
  leftPanelOpen?: boolean;
  rightPanelOpen?: boolean;
  onSelectObject: (id: string) => void;
}

/**
 * Photographically blends NASA Blue Marble day map + Black Marble night city lights
 * using exact spherical solar dot product for a realistic 2D mission ground-track map.
 */
function buildTerminatorCanvas(sunLatDeg: number, sunLonDeg: number): HTMLCanvasElement {
  const tw = 360;
  const th = 180;
  const off = document.createElement('canvas');
  off.width = tw;
  off.height = th;
  const octx = off.getContext('2d');
  if (!octx) return off;
  const img = octx.createImageData(tw, th);
  const data = img.data;
  const sLat = sunLatDeg * DEG2RAD;
  const sinSLat = Math.sin(sLat);
  const cosSLat = Math.cos(sLat);

  for (let py = 0; py < th; py++) {
    const lat = (90 - (py + 0.5)) * DEG2RAD;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    for (let px = 0; px < tw; px++) {
      const lon = (px + 0.5 - 180) * DEG2RAD;
      const dot = sinLat * sinSLat + cosLat * cosSLat * Math.cos(lon - sunLonDeg * DEG2RAD);
      const idx = (py * tw + px) * 4;
      if (Math.abs(dot) < 0.016) {
        data[idx] = 238;
        data[idx + 1] = 178;
        data[idx + 2] = 92;
        data[idx + 3] = Math.round((1 - Math.abs(dot) / 0.016) * 120);
      } else if (dot < 0) {
        const d = Math.min(1, -dot / 0.28);
        data[idx] = 4;
        data[idx + 1] = 6;
        data[idx + 2] = 11;
        data[idx + 3] = Math.round(d * 172);
      } else {
        data[idx + 3] = 0;
      }
    }
  }
  octx.putImageData(img, 0, 0);
  return off;
}

export function GroundTrack2D({
  catalog,
  simTimeMs,
  selectedConjunction,
  selectedObjectId,
  stagedManeuver,
  showTerminator,
  showGroundStations,
  leftPanelOpen = true,
  rightPanelOpen = true,
  onSelectObject,
}: GroundTrack2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [images, setImages] = useState<{ day: HTMLImageElement | null; night: HTMLImageElement | null }>({
    day: null,
    night: null,
  });
  const projectedDotsRef = useRef<{ x: number; y: number; id: string }[]>([]);

  useEffect(() => {
    const dayImg = new Image();
    const nightImg = new Image();
    dayImg.src = '/textures/earth_day_2k.jpg';
    nightImg.src = '/textures/sss_night_2k.jpg';
    let alive = true;
    dayImg.onload = () => alive && setImages((p) => ({ ...p, day: dayImg }));
    nightImg.onload = () => alive && setImages((p) => ({ ...p, night: nightImg }));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const draw = () => {
      const w = Math.max(360, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Leave crisp clearance only for open floating side panels plus exterior axis ticks
      const isWide = w >= 1024;
      const padLeft = isWide && leftPanelOpen ? 344 : 52;
      const padRight = isWide && rightPanelOpen ? 360 : 32;
      const padTop = 74;
      const padBottom = 86;
      const availW = Math.max(260, w - padLeft - padRight);
      const availH = Math.max(150, h - padTop - padBottom);
      let mw = availW;
      let mh = mw / 2.0;
      if (mh > availH) {
        mh = availH;
        mw = mh * 2.0;
      }
      const ox = padLeft + (availW - mw) / 2;
      const oy = padTop + (availH - mh) / 2;

      const lonX = (lon: number) => ox + ((lon + 180) / 360) * mw;
      const latY = (lat: number) => oy + ((90 - lat) / 180) * mh;

      ctx.fillStyle = '#07080a';
      ctx.fillRect(0, 0, w, h);

      // Rounded map clipping frame
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(ox, oy, mw, mh, 12);
      ctx.clip();

      if (images.day) {
        ctx.filter = 'brightness(0.76) saturate(0.86) contrast(1.06)';
        ctx.drawImage(images.day, ox, oy, mw, mh);
        ctx.filter = 'none';
      } else {
        ctx.fillStyle = '#0d1522';
        ctx.fillRect(ox, oy, mw, mh);
      }

      // Subtle hairline country borders from Natural Earth
      const { borders } = getWorldAtlas();
      ctx.strokeStyle = 'rgba(238,240,244,0.12)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (const line of borders.coordinates) {
        for (let i = 0; i < line.length; i++) {
          const [lon, lat] = line[i];
          if (i === 0 || Math.abs(lon - line[i - 1][0]) > 180) ctx.moveTo(lonX(lon), latY(lat));
          else ctx.lineTo(lonX(lon), latY(lat));
        }
      }
      ctx.stroke();

      // Subtle graticule
      ctx.lineWidth = 0.7;
      for (let lon = -150; lon <= 150; lon += 30) {
        ctx.strokeStyle = lon === 0 ? 'rgba(238,240,244,0.14)' : 'rgba(238,240,244,0.06)';
        ctx.beginPath();
        ctx.moveTo(lonX(lon), oy);
        ctx.lineTo(lonX(lon), oy + mh);
        ctx.stroke();
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.strokeStyle = lat === 0 ? 'rgba(238,240,244,0.16)' : 'rgba(238,240,244,0.06)';
        ctx.beginPath();
        ctx.moveTo(ox, latY(lat));
        ctx.lineTo(ox + mw, latY(lat));
        ctx.stroke();
      }

      // Solar night terminator + city lights masked strictly onto the night hemisphere
      if (showTerminator) {
        const sun = getSunDirection(simTimeMs);
        const mask = buildTerminatorCanvas(sun.latDeg, sun.lonDeg);
        ctx.drawImage(mask, ox, oy, mw, mh);

        if (images.night) {
          const nightOff = document.createElement('canvas');
          nightOff.width = 512;
          nightOff.height = 256;
          const nctx = nightOff.getContext('2d');
          if (nctx) {
            // Draw night alpha mask derived from spherical dot product (zero bleed onto daylight!)
            nctx.drawImage(mask, 0, 0, 512, 256);
            nctx.globalCompositeOperation = 'source-in';
            nctx.drawImage(images.night, 0, 0, 512, 256);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.72;
            ctx.drawImage(nightOff, ox, oy, mw, mh);
            ctx.restore();
          }
        }
      }

      // Ground stations
      if (showGroundStations) {
        for (const gs of GROUND_STATIONS) {
          const gx = lonX(gs.lonDeg);
          const gy = latY(gs.latDeg);
          const rx = (gs.footprintDeg / 360) * mw;
          const ry = (gs.footprintDeg / 180) * mh;
          const col = gs.sensorType === 'Radar' ? '#6cb4e8' : gs.sensorType === 'Optical' ? '#42c5b1' : '#dfa13d';
          ctx.strokeStyle = `${col}55`;
          ctx.fillStyle = `${col}0E`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(gx, gy, 2.6, 0, Math.PI * 2);
          ctx.fill();

          const name = gs.name.includes('Kwajalein')
            ? 'Kwajalein'
            : gs.name.includes('Robledo')
              ? 'Robledo'
              : gs.name.split(' ')[0];
          const nearRight = gx > ox + mw - 86;
          ctx.font = '500 10px "IBM Plex Sans", sans-serif';
          ctx.textAlign = nearRight ? 'right' : 'left';
          ctx.fillStyle = 'rgba(238,240,244,0.88)';
          ctx.fillText(name, nearRight ? gx - 6 : gx + 6, gy + 3);
        }
      }

      const drawTrack = (pts: { latDeg: number; lonDeg: number }[], color: string, width: number, dashed = false) => {
        if (pts.length < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        if (dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = lonX(pts[i].lonDeg);
          const y = latY(pts[i].latDeg);
          if (i === 0 || Math.abs(pts[i].lonDeg - pts[i - 1].lonDeg) > 180) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      const priObj = selectedConjunction ? catalog.find((o) => o.id === selectedConjunction.primaryId) : undefined;
      const secObj = selectedConjunction ? catalog.find((o) => o.id === selectedConjunction.secondaryId) : undefined;
      if (selectedConjunction && priObj) {
        drawTrack(
          sampleOrbitTrack(priObj, selectedConjunction.tcaMs, 160, 1.35).map((pt) => eciToGeodeticPoint(pt.position, pt.timeMs)),
          '#78bce6',
          2
        );
      }
      if (selectedConjunction && secObj) {
        drawTrack(
          sampleOrbitTrack(secObj, selectedConjunction.tcaMs, 160, 1.35).map((pt) => eciToGeodeticPoint(pt.position, pt.timeMs)),
          stagedManeuver ? '#7d828e' : riskColorHex(selectedConjunction.riskTier),
          stagedManeuver ? 1.2 : 1.7
        );
      }
      if (stagedManeuver && priObj) {
        const durMs = Math.max(priObj.elements.periodMin * 60_000 * 1.25, stagedManeuver.leadTimeMin * 60_000 + 40 * 60_000);
        drawTrack(
          samplePostBurnTrack(stagedManeuver.burnPosEci, stagedManeuver.postBurnVelEci, stagedManeuver.burnTimeMs, durMs, 120).map((pt) =>
            eciToGeodeticPoint(pt.position, pt.timeMs)
          ),
          '#42c5b1',
          2,
          true
        );
      }

      // Catalog objects
      const dots: { x: number; y: number; id: string }[] = [];
      for (const obj of catalog) {
        const sv = propagateSgp4(obj, simTimeMs);
        if (!sv) continue;
        const gd = eciToGeodeticPoint(sv.position, simTimeMs);
        const x = lonX(gd.lonDeg);
        const y = latY(gd.latDeg);
        dots.push({ x, y, id: obj.id });
        const isPri = selectedConjunction?.primaryId === obj.id;
        const isSec = selectedConjunction?.secondaryId === obj.id;
        const isSel = selectedObjectId === obj.id;
        ctx.beginPath();
        if (isPri) {
          ctx.fillStyle = '#78bce6';
          ctx.arc(x, y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#eef0f4';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        } else if (isSec) {
          ctx.fillStyle = stagedManeuver ? '#a0a5b1' : riskColorHex(selectedConjunction.riskTier);
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
        } else if (isSel) {
          ctx.fillStyle = '#78bce6';
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle =
            obj.objectClass === 'station'
              ? '#78bce6'
              : obj.objectClass === 'active'
                ? '#eef0f4'
                : obj.objectClass === 'rocket-body'
                  ? '#dfa13d'
                  : '#949aa8';
          ctx.arc(x, y, obj.objectClass === 'debris' ? 1.8 : 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      projectedDotsRef.current = dots;

      // Clean pill TCA marker
      if (selectedConjunction) {
        const tcaGd = eciToGeodeticPoint(selectedConjunction.primaryPosEci, selectedConjunction.tcaMs);
        const tx = lonX(tcaGd.lonDeg);
        const ty = latY(tcaGd.latDeg);
        const col = stagedManeuver ? '#42c5b1' : riskColorHex(selectedConjunction.riskTier);
        const miss = stagedManeuver ? stagedManeuver.newMissKm : selectedConjunction.missDistanceKm;
        const label = stagedManeuver ? `TCA mitigated · ${miss.toFixed(2)} km` : `TCA · ${miss.toFixed(2)} km`;

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '500 10.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(label).width;
        const nearRight = tx + tw + 22 > ox + mw;
        const lx = nearRight ? tx - tw - 20 : tx + 11;
        const ly = ty < oy + 28 ? ty + 16 : ty - 16;
        ctx.fillStyle = 'rgba(13, 14, 17, 0.92)';
        ctx.beginPath();
        ctx.roundRect(lx, ly - 11, tw + 12, 18, 5);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#eef0f4';
        ctx.textAlign = 'left';
        ctx.fillText(label, lx + 6, ly + 1.5);
      }

      ctx.restore();

      // Subtle hairline border around map frame
      ctx.strokeStyle = 'rgba(238,240,244,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(ox, oy, mw, mh, 12);
      ctx.stroke();

      // Exterior tick labels
      ctx.fillStyle = '#7d828e';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      for (let lon = -150; lon <= 150; lon += 30) {
        ctx.fillText(`${lon}°`, lonX(lon), oy + mh + 16);
      }
      ctx.textAlign = 'right';
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.fillText(`${lat}°`, ox - 8, latY(lat) + 3);
      }

      canvas.dataset.ox = String(ox);
      canvas.dataset.oy = String(oy);
      canvas.dataset.mw = String(mw);
      canvas.dataset.mh = String(mh);
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [catalog, simTimeMs, selectedConjunction, selectedObjectId, stagedManeuver, showTerminator, showGroundStations, leftPanelOpen, rightPanelOpen, images]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const ox = Number(c.dataset.ox || 0);
    const oy = Number(c.dataset.oy || 0);
    const mw = Number(c.dataset.mw || 1);
    const mh = Number(c.dataset.mh || 1);
    if (mx >= ox && mx <= ox + mw && my >= oy && my <= oy + mh) {
      setCursorCoords({
        lon: ((mx - ox) / mw) * 360 - 180,
        lat: 90 - ((my - oy) / mh) * 180,
      });
    } else setCursorCoords(null);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: { id: string; d: number } | null = null;
    for (const d of projectedDotsRef.current) {
      const dist = Math.hypot(d.x - mx, d.y - my);
      if (dist < 10 && (!best || dist < best.d)) best = { id: d.id, d: dist };
    }
    if (best) onSelectObject(best.id);
  };

  return (
    <div ref={containerRef} className="relative h-full w-full bg-[#07080a]">
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setCursorCoords(null)}
        onClick={handleClick}
        className="block h-full w-full cursor-crosshair"
        aria-label="2D photographic orbital ground track map"
      />
      {cursorCoords && (
        <div className="pointer-events-none absolute top-[102px] left-1/2 -translate-x-1/2 rounded-[8px] floating-panel px-2.5 py-1 font-mono text-[11px] text-[#d2d6df] tabular-nums lg:top-[102px]">
          {cursorCoords.lat.toFixed(1)}°, {cursorCoords.lon.toFixed(1)}°
        </div>
      )}
      <div className="pointer-events-none absolute top-[64px] left-1/2 hidden -translate-x-1/2 items-center gap-3 rounded-full liquid-pill px-3.5 py-1 text-[11px] text-[#a0a5b1] sm:flex">
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#78bce6]" aria-hidden="true" /> Station</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#eef0f4]" aria-hidden="true" /> Active</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#dfa13d]" aria-hidden="true" /> Rocket body</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#949aa8]" aria-hidden="true" /> Debris</span>
        {stagedManeuver && (
          <span className="inline-flex items-center gap-1.5 text-[#72d8c8]"><span className="h-0.5 w-3 border-t border-dashed border-[#42c5b1]" aria-hidden="true" /> Post-burn</span>
        )}
      </div>
    </div>
  );
}
