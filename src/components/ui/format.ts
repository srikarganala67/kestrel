import type { RiskTier } from '../../types/orbital';

export function formatUtcShort(ms: number): string {
  return new Date(ms).toISOString().slice(11, 19) + ' UTC';
}

export function formatUtcFull(ms: number): string {
  const d = new Date(ms);
  return `${d.toISOString().slice(0, 10)} · ${d.toISOString().slice(11, 19)} UTC`;
}

export function formatCountdown(deltaMs: number): string {
  const sign = deltaMs >= 0 ? 'T-' : 'T+';
  const absSec = Math.floor(Math.abs(deltaMs) / 1000);
  const h = Math.floor(absSec / 3600);
  const m = Math.floor((absSec % 3600) / 60);
  const s = absSec % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatSignedKm(km: number): string {
  return `${km >= 0 ? '+' : ''}${km.toFixed(3)}`;
}

export function riskColorHex(tier: RiskTier): string {
  switch (tier) {
    case 'EMERGENCY':
      return '#e55358';
    case 'ACTION':
      return '#e28044';
    case 'WATCH':
      return '#dfa13d';
    case 'NOMINAL':
      return '#4cc38a';
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
