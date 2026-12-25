import type { ObjectClass, RiskTier } from '../../types/orbital';

export function riskDotColor(tier: RiskTier): string {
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

export function riskTextLabel(tier: RiskTier): string {
  switch (tier) {
    case 'EMERGENCY':
      return 'Emergency';
    case 'ACTION':
      return 'Action';
    case 'WATCH':
      return 'Watch';
    case 'NOMINAL':
      return 'Nominal';
  }
}

export function RiskBadge({ tier, mitigated = false }: { tier: RiskTier; mitigated?: boolean }) {
  const color = mitigated ? '#42c5b1' : riskDotColor(tier);
  const label = mitigated ? 'Mitigated' : riskTextLabel(tier);
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-normal text-[#a0a5b1] whitespace-nowrap">
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span style={{ color: tier === 'EMERGENCY' && !mitigated ? '#f08689' : mitigated ? '#72d8c8' : '#d2d6df' }}>
        {label}
      </span>
    </span>
  );
}

export function ClassTag({ objectClass }: { objectClass: ObjectClass }) {
  const map: Record<ObjectClass, { label: string; dot: string }> = {
    station: { label: 'Station', dot: '#6cb4e8' },
    active: { label: 'Active', dot: '#d8dbe2' },
    'rocket-body': { label: 'Rocket body', dot: '#dfa13d' },
    debris: { label: 'Debris', dot: '#e55358' },
  };
  const entry = map[objectClass];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-[#a0a5b1] whitespace-nowrap">
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: entry.dot }} aria-hidden="true" />
      <span>{entry.label}</span>
    </span>
  );
}
