export const TIERS = ['Esordiente', 'Attivo', 'Allenato', 'Atleta', 'Agonista', 'Maestro'] as const;
/** Total experience needed to reach a level. Level 1 is 0; a regular half hour is worth roughly 350 points. */
export const xpFor = (level: number) => (level <= 1 ? 0 : Math.round((260 * Math.pow(level - 1, 1.55)) / 10) * 10);
export function athleteLevel(xp: number) {
  let level = 1;
  while (level < 60 && xp >= xpFor(level + 1)) level++;
  const from = xpFor(level), to = xpFor(level + 1);
  return { level, tier: TIERS[Math.min(TIERS.length - 1, Math.floor((level - 1) / 6))], progress: Math.min(1, (xp - from) / (to - from)), missing: Math.max(0, Math.round(to - xp)) };
}
