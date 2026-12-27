/** The whole route seen from above and from the side, to show where the person is on it. */
export interface Tour { metres: number; loop: boolean; /** Seen from above, evenly spaced. Missing for footage without a drawn route. */ plan?: { x: number; z: number }[]; /** Heights along the way. */ profile: { d: number; e: number }[] }

export interface Lap { lap: number; into: number; share: number }
/** Which lap, how far into it, and the share already done. Riding on past the end starts another lap. */
export function lapAt(tour: Pick<Tour, 'metres'>, metres: number): Lap {
  const lap = Math.floor(metres / tour.metres), into = metres - lap * tour.metres;
  return { lap: lap + 1, into, share: into / tour.metres };
}

/** Draws points as an SVG path inside a box, keeping the proportions, and says where each share of the way falls. */
export function drawPlan(plan: NonNullable<Tour['plan']>, size: number, margin: number) {
  const xs = plan.map((p) => p.x), zs = plan.map((p) => p.z), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0, k = (size - 2 * margin) / Math.max(w, h, 1);
  const put = (p: { x: number; z: number }) => ({ x: (p.x - x0 - w / 2) * k + size / 2, y: (p.z - z0 - h / 2) * k + size / 2 }), dots = plan.map(put);
  const at = (share: number) => { const f = Math.max(0, Math.min(1, share)) * (dots.length - 1), i = Math.min(dots.length - 2, Math.floor(f)), a = dots[i], b = dots[i + 1]; return { x: a.x + (b.x - a.x) * (f - i), y: a.y + (b.y - a.y) * (f - i) }; };
  const path = (list: { x: number; y: number }[]) => list.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  return { at, whole: path(dots), done: (share: number) => path([...dots.slice(0, Math.floor(share * (dots.length - 1)) + 1), at(share)]) };
}
/** The side view as a path `width` by `height`. Gentle routes keep a gentle look: the scale never exaggerates less than 20 m. */
export function drawProfile(profile: Tour['profile'], metres: number, width: number, height: number) {
  const es = profile.map((p) => p.e), low = Math.min(...es), span = Math.max(20, Math.max(...es) - low);
  const y = (e: number) => height - 3 - ((e - low) / span) * (height - 8);
  return `M0 ${height}${profile.map((p) => `L${((p.d / metres) * width).toFixed(1)} ${y(p.e).toFixed(1)}`).join('')}L${width} ${height}Z`;
}
