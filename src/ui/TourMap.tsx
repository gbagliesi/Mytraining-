import { useMemo, useState } from 'react';
import { drawPlan, drawProfile, lapAt, type Tour } from '../core/tour';
import { km } from './format';

const BOX = 120, WIDE = 240, LOW = 40;
/** The whole route with the point reached. Tapping it switches between small and large. */
export function TourMap({ tour, metres }: { tour: Tour; metres: number }) {
  const [big, setBig] = useState(false), plan = useMemo(() => tour.plan && drawPlan(tour.plan, BOX, 9), [tour]), side = useMemo(() => (tour.profile.length > 1 ? drawProfile(tour.profile, tour.metres, WIDE, LOW) : undefined), [tour]);
  const { lap, into, share } = lapAt(tour, metres), here = plan?.at(share), start = plan?.at(0), left = `${km(into)} di ${km(tour.metres)} km`, what = lap > 1 ? `Giro ${lap}` : tour.loop ? 'Primo giro' : 'Percorso';
  return (
    <button type="button" className={`tour ${plan ? '' : 'tour-side'} ${big ? 'tour-big' : ''}`} aria-expanded={big} aria-label={`Mappa: ${what.toLowerCase()}, ${left}`} onClick={() => setBig(!big)}>
      {plan && <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true"><path className="way" d={plan.whole} /><path className="done" d={plan.done(share)} /><circle className="start" cx={start!.x} cy={start!.y} r="3.4" /><circle className="here" cx={here!.x} cy={here!.y} r="5.5" /></svg>}
      {side && (big || !plan) && <svg className="side" viewBox={`0 0 ${WIDE} ${LOW}`} preserveAspectRatio="none" aria-hidden="true"><clipPath id="tour-done"><rect width={share * WIDE} height={LOW} /></clipPath><path className="hill" d={side} /><path className="hill climbed" d={side} clipPath="url(#tour-done)" /><path className="post" d={`M${share * WIDE} 0V${LOW}`} /></svg>}
      <span><b>{what}</b>{left}</span>
    </button>
  );
}
