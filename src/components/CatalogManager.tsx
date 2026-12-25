import { useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, Plus, RefreshCw, Search, Upload, X, XCircle } from 'lucide-react';
import type { ObjectClass, OrbitalObject, ValidationCheck } from '../types/orbital';
import { parseOrbitalInput } from '../engine/tle';
import { ClassTag } from './ui/Badge';

interface CatalogManagerProps {
  catalog: OrbitalObject[];
  selectedObjectId: string | null;
  onSelectObject: (id: string) => void;
  onTrackOnGlobe: (id: string) => void;
  onAddObjects: (objects: OrbitalObject[]) => void;
  onRefreshLive: () => Promise<void>;
  refreshStatus: { loading: boolean; message: string | null; ok: boolean | null };
  validationChecks: ValidationCheck[];
  refEpochMs: number;
}

export function CatalogManager({
  catalog,
  selectedObjectId,
  onSelectObject,
  onTrackOnGlobe,
  onAddObjects,
  onRefreshLive,
  refreshStatus,
  validationChecks,
  refEpochMs,
}: CatalogManagerProps) {
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState<'all' | ObjectClass>('all');
  const [sortKey, setSortKey] = useState<'noradId' | 'alt' | 'inc' | 'age'>('noradId');
  const [showAddModal, setShowAddModal] = useState(false);
  const [tleText, setTleText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [parseFeedback, setParseFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const selectedObj = catalog.find((o) => o.id === selectedObjectId) ?? catalog[0] ?? null;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = catalog.filter((o) => {
      if (classFilter !== 'all' && o.objectClass !== classFilter) return false;
      if (q && !`${o.name} ${o.noradId} ${o.sourceGroup} ${o.regime}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortKey === 'alt') return a.elements.perigeeKm + a.elements.apogeeKm - (b.elements.perigeeKm + b.elements.apogeeKm);
      if (sortKey === 'inc') return b.elements.inclinationDeg - a.elements.inclinationDeg;
      if (sortKey === 'age') return a.epochMs - b.epochMs;
      return a.noradId - b.noradId;
    });
  }, [catalog, query, classFilter, sortKey]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = parseOrbitalInput(tleText, 'custom', 'active');
    if (res.objects.length === 0) {
      setParseFeedback({
        ok: false,
        msg: res.errors[0] ?? 'Paste valid 2-line/3-line TLE text or CelesTrak GP JSON (OMM).',
      });
      return;
    }
    onAddObjects(res.objects);
    const decayNote = res.skippedDecayed > 0 ? ` (${res.skippedDecayed} decayed skipped)` : '';
    setParseFeedback({
      ok: true,
      msg: `Added ${res.objects.length} object(s) via ${res.format}${decayNote}.`,
    });
    setTleText('');
    setTimeout(() => {
      setShowAddModal(false);
      setParseFeedback(null);
    }, 800);
  };

  const handleFileLoad = (file: File | undefined) => {
    if (!file) return;
    file
      .text()
      .then((content) => {
        setTleText(content);
        const res = parseOrbitalInput(content, file.name.replace(/\.[^.]+$/, ''), 'active');
        if (res.objects.length > 0) {
          setParseFeedback({
            ok: true,
            msg: `Preview ready: ${res.objects.length} object(s) (${res.format}). Click Parse and screen.`,
          });
        } else {
          setParseFeedback({ ok: false, msg: res.errors[0] ?? 'No valid orbital records found in file.' });
        }
      })
      .catch(() => setParseFeedback({ ok: false, msg: 'Could not read selected file.' }));
  };

  const passCount = validationChecks.filter((v) => v.passed).length;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 overflow-y-auto bg-[#090a0d] lg:grid-cols-[1fr_456px] lg:overflow-hidden">
      <div className="animate-enter min-h-0 min-w-0 space-y-5 p-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-medium tracking-[-0.02em] text-[#eef0f4]">
              Catalog &amp; TLE
            </h1>
            <p className="mt-1 text-[13px] text-[#a0a5b1]">
              {catalog.length} tracked objects · Public CelesTrak GP orbital elements and live physics validation.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshLive}
              disabled={refreshStatus.loading}
              className="btn-secondary-quiet inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshStatus.loading ? 'animate-spin' : ''}`} strokeWidth={1.5} aria-hidden="true" />
              Refresh CelesTrak
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="btn-primary-light inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] font-medium"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              Add TLE / OMM
            </button>
          </div>
        </div>

        {refreshStatus.message && (
          <div
            className={`rounded-[10px] border px-3.5 py-2 font-mono text-[12px] ${
              refreshStatus.ok
                ? 'border-[#4cc38a]/30 bg-[#4cc38a]/10 text-[#7bd3a7]'
                : 'border-[#dfa13d]/30 bg-[#dfa13d]/10 text-[#f2cf8d]'
            }`}
          >
            {refreshStatus.message}
          </div>
        )}

        <div className="surface-card overflow-hidden rounded-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(238,240,244,0.08)] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7d828e]" strokeWidth={1.5} aria-hidden="true" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search"
                  aria-label="Search orbital catalog"
                  className="h-8 w-full rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#0d0e11] pr-2.5 pl-8 text-[12.5px] text-[#eef0f4] placeholder-[#7d828e] focus:border-[rgba(238,240,244,0.28)] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-[8px] bg-[#0d0e11] p-0.5 text-[12px]">
                {(['all', 'station', 'active', 'rocket-body', 'debris'] as const).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setClassFilter(cls)}
                    className={`cursor-pointer rounded-[6px] px-2.5 py-1 transition-colors ${
                      classFilter === cls ? 'bg-[#23262e] text-[#eef0f4]' : 'text-[#7d828e] hover:text-[#eef0f4]'
                    }`}
                  >
                    {cls === 'all' ? 'All' : cls === 'rocket-body' ? 'R/B' : cls[0].toUpperCase() + cls.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11.5px] text-[#7d828e] tabular-nums">{rows.length} shown</span>
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
                aria-label="Sort catalog"
                className="h-8 cursor-pointer rounded-[8px] border border-[rgba(238,240,244,0.08)] bg-[#0d0e11] px-2.5 text-[12px] text-[#d2d6df]"
              >
                <option value="noradId">NORAD ID</option>
                <option value="alt">Altitude</option>
                <option value="inc">Inclination</option>
                <option value="age">Oldest epoch</option>
              </select>
            </div>
          </div>

          <div className="max-h-[380px] overflow-auto">
            <table className="w-full min-w-[680px] text-left font-mono text-[12px] tabular-nums">
              <thead className="sticky top-0 border-b border-[rgba(238,240,244,0.08)] bg-[#101114] font-sans text-[12px] text-[#7d828e]">
                <tr>
                  <th className="px-4 py-2.5 font-normal">NORAD</th>
                  <th className="px-3 py-2.5 font-normal">Object</th>
                  <th className="px-3 py-2.5 font-normal">Class</th>
                  <th className="px-3 py-2.5 font-normal">Regime</th>
                  <th className="px-3 py-2.5 text-right font-normal">Perigee×Apogee (km)</th>
                  <th className="px-3 py-2.5 text-right font-normal">Inc (°)</th>
                  <th className="px-3 py-2.5 text-right font-normal">B*</th>
                  <th className="px-4 py-2.5 text-right font-normal">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(238,240,244,0.05)]">
                {rows.map((o) => {
                  const sel = selectedObj?.id === o.id;
                  const ageDays = Math.max(0, (refEpochMs - o.epochMs) / 86_400_000);
                  return (
                    <tr
                      key={o.id}
                      onClick={() => onSelectObject(o.id)}
                      className={`cursor-pointer transition-colors ${sel ? 'bg-[#1e212a]' : 'hover:bg-[#171920]'}`}
                    >
                      <td className="px-4 py-2 text-[#a0a5b1]">{o.noradId}</td>
                      <td className="px-3 py-2 font-sans font-medium text-[#eef0f4]">
                        {o.name}
                        {o.isSynthetic && <span className="ml-2 font-mono text-[10.5px] font-normal text-[#f08689]">sim</span>}
                      </td>
                      <td className="px-3 py-2 font-sans"><ClassTag objectClass={o.objectClass} /></td>
                      <td className="px-3 py-2 text-[#a0a5b1]">{o.regime}</td>
                      <td className="px-3 py-2 text-right text-[#d2d6df]">{o.elements.perigeeKm.toFixed(0)} × {o.elements.apogeeKm.toFixed(0)}</td>
                      <td className="px-3 py-2 text-right text-[#d2d6df]">{o.elements.inclinationDeg.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right text-[#a0a5b1]">{o.decoded.bstar.toExponential(2)}</td>
                      <td className={`px-4 py-2 text-right ${ageDays > 4 ? 'text-[#dfa13d]' : 'text-[#a0a5b1]'}`}>{ageDays.toFixed(1)}d</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Validation Suite */}
        <div className="surface-card overflow-hidden rounded-[12px]">
          <div className="flex items-center justify-between border-b border-[rgba(238,240,244,0.08)] px-5 py-3.5">
            <h2 className="text-[14px] font-medium text-[#eef0f4]">Astrodynamics validation</h2>
            <span className="font-mono text-[12px] text-[#7bd3a7] tabular-nums">{passCount} / {validationChecks.length} passed</span>
          </div>
          <div className="grid grid-cols-1 gap-px bg-[rgba(238,240,244,0.06)] md:grid-cols-2">
            {validationChecks.map((v) => (
              <div key={v.id} className="bg-[#131418] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-[13px] font-medium text-[#eef0f4]">{v.name}</div>
                  {v.passed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[#7bd3a7]">
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" /> Pass
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[#f08689]">
                      <XCircle className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" /> Fail
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-[12px] text-[#d2d6df] tabular-nums">{v.measured}</div>
                <div className="mt-1 text-[11.5px] text-[#7d828e]">{v.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right TLE Inspector */}
      <aside className="border-t border-[rgba(238,240,244,0.08)] bg-[#0d0e11] p-5 lg:overflow-y-auto lg:border-t-0 lg:border-l">
        {selectedObj ? (
          <>
            <ClassTag objectClass={selectedObj.objectClass} />
            <h3 className="mt-2 text-[18px] font-medium tracking-[-0.01em] text-[#eef0f4]">{selectedObj.name}</h3>
            <div className="mt-0.5 font-mono text-[12px] text-[#7d828e]">
              NORAD {selectedObj.noradId} · {selectedObj.regime}
            </div>

            {selectedObj.notes && (
              <p className="mt-3 rounded-[10px] border border-[rgba(238,240,244,0.07)] bg-[#131418] p-3 text-[12px] leading-relaxed text-[#a0a5b1]">
                {selectedObj.notes}
              </p>
            )}

            <div className="mt-4 rounded-[10px] border border-[rgba(238,240,244,0.08)] bg-[#0b0c0f] p-3">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[#a0a5b1]">Raw TLE (69 columns)</span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`${selectedObj.name}\n${selectedObj.line1}\n${selectedObj.line2}`).catch(() => {});
                      setCopiedId(selectedObj.id);
                      setTimeout(() => setCopiedId((prev) => (prev === selectedObj.id ? null : prev)), 1600);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[#a0a5b1] transition-colors hover:text-[#eef0f4]"
                  >
                    {copiedId === selectedObj.id ? (
                      <>
                        <Check className="h-3 w-3 text-[#4cc38a]" strokeWidth={2} aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                  <span className="font-mono text-[#7bd3a7]">
                    {selectedObj.decoded.line1ChecksumValid && selectedObj.decoded.line2ChecksumValid ? 'Checksum ok' : 'Error'}
                  </span>
                </div>
              </div>
              <pre className="overflow-x-auto whitespace-pre font-mono text-[8.8px] leading-relaxed tracking-[-0.01em] text-[#d2d6df]">
                {selectedObj.line1}
                {'\n'}
                {selectedObj.line2}
              </pre>
            </div>

            <div className="mt-4 rounded-[10px] border border-[rgba(238,240,244,0.08)] bg-[#131418] p-4">
              <div className="mb-3 text-[12.5px] font-medium text-[#eef0f4]">Orbital elements</div>
              <dl className="grid grid-cols-2 gap-y-2 font-mono text-[12px] tabular-nums">
                <dt className="font-sans text-[#7d828e]">Epoch (UTC)</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.decoded.epochIso.slice(0, 19)}Z</dd>
                <dt className="font-sans text-[#7d828e]">Semi-major axis</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.semiMajorAxisKm.toFixed(2)} km</dd>
                <dt className="font-sans text-[#7d828e]">Perigee / apogee</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.perigeeKm.toFixed(1)} / {selectedObj.elements.apogeeKm.toFixed(1)} km</dd>
                <dt className="font-sans text-[#7d828e]">Eccentricity</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.eccentricity.toFixed(6)}</dd>
                <dt className="font-sans text-[#7d828e]">Inclination</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.inclinationDeg.toFixed(4)}°</dd>
                <dt className="font-sans text-[#7d828e]">RAAN</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.raanDeg.toFixed(4)}°</dd>
                <dt className="font-sans text-[#7d828e]">Arg of perigee</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.argPerigeeDeg.toFixed(4)}°</dd>
                <dt className="font-sans text-[#7d828e]">Mean anomaly</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.meanAnomalyDeg.toFixed(4)}°</dd>
                <dt className="font-sans text-[#7d828e]">Mean motion</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.meanMotionRevPerDay.toFixed(6)} r/d</dd>
                <dt className="font-sans text-[#7d828e]">Period</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.elements.periodMin.toFixed(2)} min</dd>
                <dt className="font-sans text-[#7d828e]">B* drag</dt>
                <dd className="text-right text-[#eef0f4]">{selectedObj.decoded.bstar.toExponential(4)}</dd>
              </dl>
            </div>

            <button
              type="button"
              onClick={() => onTrackOnGlobe(selectedObj.id)}
              className="btn-secondary-quiet mt-4 inline-flex h-9 w-full cursor-pointer items-center justify-center rounded-[8px] text-[12.5px] font-medium"
            >
              Highlight on globe
            </button>
          </>
        ) : null}
      </aside>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="add-tle-title">
          <div className="floating-panel w-full max-w-xl rounded-[16px] p-6">
            <div className="flex items-center justify-between">
              <h3 id="add-tle-title" className="text-[16px] font-medium text-[#eef0f4]">Add TLE or OMM JSON data</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="cursor-pointer rounded-[6px] p-1.5 text-[#7d828e] hover:bg-[#1e212a] hover:text-[#eef0f4]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddSubmit} className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] text-[#a0a5b1]">
                  Paste 2LE/3LE text (incl. Alpha-5 IDs) or CelesTrak GP JSON (CCSDS OMM).
                </p>
                <label className="btn-secondary-quiet inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[12px]">
                  <Upload className="h-3.5 w-3.5 text-[#a0a5b1]" strokeWidth={1.6} aria-hidden="true" />
                  Upload file
                  <input
                    type="file"
                    accept=".tle,.txt,.json"
                    className="hidden"
                    onChange={(e) => handleFileLoad(e.target.files?.[0])}
                  />
                </label>
              </div>
              <textarea
                rows={6}
                value={tleText}
                onChange={(e) => setTleText(e.target.value)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileLoad(e.dataTransfer.files?.[0]);
                }}
                placeholder={`Paste TLE/3LE lines or drop a .tle / .txt / .json file here...\n\nISS (ZARYA)\n1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927\n2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537`}
                className="w-full rounded-[10px] border border-[rgba(238,240,244,0.12)] bg-[#0b0c0f] p-3 font-mono text-[11px] text-[#eef0f4] placeholder-[#525866] focus:border-[rgba(238,240,244,0.3)] focus:outline-none"
              />
              {parseFeedback && (
                <div className={`rounded-[8px] px-3 py-2 font-mono text-[12px] ${parseFeedback.ok ? 'bg-[#4cc38a]/12 text-[#7bd3a7]' : 'bg-[#e55358]/12 text-[#f08689]'}`}>
                  {parseFeedback.msg}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddModal(false)} className="btn-secondary-quiet h-9 cursor-pointer rounded-[8px] px-4 text-[12.5px]">
                  Cancel
                </button>
                <button type="submit" className="btn-primary-light h-9 cursor-pointer rounded-[8px] px-4 text-[12.5px] font-medium">
                  Parse and screen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
