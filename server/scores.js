// Map areas and score helpers shared by the API modules.
import fs from 'node:fs';

export const AREAS = JSON.parse(fs.readFileSync(new URL('../public/data/areas.json', import.meta.url), 'utf8'));
export const DISTRICT = new Map(AREAS.districts.map((d) => [d.id, d]));
export const REGION = new Map(AREAS.regions.map((r) => [r.id, r]));
export const RANKED = ['IELTS', 'CEFR', 'TOEIC', 'TOPIK'];
const CEFR_RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };

// One comparable number per certificate, used for rankings (higher is better).
export function metric(c) {
  if (c.kind === 'CEFR') return CEFR_RANK[c.level] ? CEFR_RANK[c.level] * 1000 + (c.overall || 0) : c.overall;
  if (c.kind === 'TOPIK') return /^[1-6]$/.test(c.level || '') ? Number(c.level) * 1000 + (c.overall || 0) : c.overall;
  return c.overall;
}

// The number averaged on district/centre boards: band, score, or TOPIK level.
export function plainScore(kind, c) {
  if (kind === 'TOPIK') return /^[1-6]$/.test(c.level || '') ? Number(c.level) : null;
  return c.overall ?? null;
}

// "IELTS 7.5", "CEFR C1 (68)", "TOPIK 5-daraja", "TOEIC 850"
export function certText(c) {
  if (!c) return '';
  if (c.kind === 'CEFR') return `CEFR ${c.level || ''}${c.overall != null ? (c.level ? ` (${c.overall})` : c.overall) : ''}`.trim();
  if (c.kind === 'TOPIK') return `TOPIK ${c.level ? c.level + '-daraja' : c.overall ?? ''}`.trim();
  if (c.kind === 'IELTS' && c.overall != null) return `IELTS ${Number(c.overall).toFixed(1)}`;
  return `${c.kind === 'OTHER' ? 'Sertifikat' : c.kind} ${c.overall ?? c.level ?? ''}`.trim();
}

// Best result per kind among real (non-goal) certificates.
export function bestByKind(certs) {
  const best = new Map();
  for (const c of certs) {
    if (c.goal) continue;
    const m = metric(c);
    if (m == null) continue;
    const cur = best.get(c.kind);
    if (!cur || m > cur.m) best.set(c.kind, { ...c, m });
  }
  return best;
}
export const bestOverall = (certs) => [...bestByKind(certs).values()].sort((a, b) => RANKED.indexOf(a.kind) - RANKED.indexOf(b.kind))[0] || null;
export const placeText = (districtId) => {
  const d = DISTRICT.get(districtId);
  return d ? `${d.name}, ${REGION.get(d.r).name}` : '';
};
