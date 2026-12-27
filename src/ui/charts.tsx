import { useId, useState } from 'react';
import { ZONES } from '../core/body';
import type { SessionRecord } from '../core/session';
import { clock, minutes, num } from './format';

export interface Bar { key: string; label: string; full: string; value: number }
const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v)!; };

/** One series, one colour. Hover, touch or arrow keys reveal each value. */
export function Bars({ data, unit, title }: { data: Bar[]; unit: string; title: string }) {
  const [on, setOn] = useState<number>(), W = 640, H = 200, L = 40, B = 24, max = nice(Math.max(10, ...data.map((d) => d.value))), w = (W - L) / data.length, y = (v: number) => (H - B) * (1 - v / max) + 6 * (v / max), every = Math.ceil(data.length / 8), d = on === undefined ? undefined : data[on];
  return (
    <figure className="chart">
      <figcaption><b>{title}</b><span aria-live="polite">{d ? `${d.full}: ${num(d.value)} ${unit}` : ''}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={title} onPointerLeave={() => setOn(undefined)}>
        {[0, max / 2, max].map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{num(v)}</text></g>)}
        {data.map((b, i) => { const bw = Math.min(24, w - 2), x = L + i * w + (w - bw) / 2, top = y(b.value), h = y(0) - top, r = Math.min(4, h); return (
          <g key={b.key}>{b.value > 0 && <path className="bar" data-off={on !== undefined && on !== i ? '' : undefined} d={`M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z`} />}
            {(data.length - 1 - i) % every === 0 && <text x={x + bw / 2} y={H - 6} textAnchor="middle">{b.label}</text>}
            <rect x={L + i * w} y={0} width={w} height={H - B} fill="transparent" tabIndex={0} role="img" aria-label={`${b.full}: ${num(b.value)} ${unit}`} onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(undefined)} /></g>); })}
      </svg>
    </figure>
  );
}

/** A measure over the workout, with a crosshair. */
export function Trace({ s, get, unit, title, digits = 0 }: { s: SessionRecord; get(p: SessionRecord['points'][number]): number; unit: string; title: string; digits?: number }) {
  const [i, setI] = useState<number>(), id = useId(), P = s.points; if (P.length < 3) return null;
  const W = 640, H = 130, L = 40, v = P.map(get), lo0 = Math.min(...v), hi0 = Math.max(...v), pad = Math.max(1, (hi0 - lo0) * 0.12), lo = Math.max(0, lo0 - pad), hi = hi0 + pad, end = P.at(-1)!.t || 1;
  const x = (t: number) => L + ((W - L - 6) * t) / end, y = (q: number) => 8 + (H - 30) * (1 - (q - lo) / (hi - lo || 1)), line = P.map((p, k) => `${k ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(v[k]).toFixed(1)}`).join('');
  const pick = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), t = (((e.clientX - r.left) / r.width) * W - L) / (W - L - 6) * end; let b = 0; P.forEach((p, k) => { if (Math.abs(p.t - t) < Math.abs(P[b].t - t)) b = k; }); setI(b); };
  return (
    <figure className="chart">
      <figcaption><b>{title}</b><span>{i !== undefined ? `${clock(P[i].t)}: ${num(v[i], digits)} ${unit}` : `massimo ${num(hi0, digits)} ${unit}`}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, da ${num(lo0, digits)} a ${num(hi0, digits)} ${unit}`} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setI(undefined)}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".16" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        {[lo, hi].map((q) => <g key={q}><line x1={L} x2={W} y1={y(q)} y2={y(q)} className="grid" /><text x={L - 8} y={y(q) + 4} textAnchor="end">{num(q, digits)}</text></g>)}
        {[0, 0.5, 1].map((k) => <text key={k} x={x(end * k)} y={H - 4} textAnchor={k === 0 ? 'start' : k === 1 ? 'end' : 'middle'}>{clock(end * k)}</text>)}
        <path d={`${line}L${x(end)} ${y(lo)}L${L} ${y(lo)}Z`} fill={`url(#${id})`} /><path d={line} className="line" />
        {i !== undefined && <g><line x1={x(P[i].t)} x2={x(P[i].t)} y1={4} y2={y(lo)} className="cross" /><circle cx={x(P[i].t)} cy={y(v[i])} r="5" className="dot" /></g>}
      </svg>
    </figure>
  );
}

/** Heart-rate zones are ordered, so they share one hue from light to dark. */
export function ZoneBars({ zones }: { zones: number[] }) {
  const total = zones.slice(1).reduce((a, b) => a + b, 0); if (!total) return <p className="quiet">Nessun dato sul battito in questo periodo. Collega il Pixel Watch o una fascia dalla pagina Attrezzi.</p>;
  const top = Math.max(...zones.slice(1));
  return <div className="zones"><b>Tempo nelle zone di battito</b><table aria-label="Tempo nelle zone di battito"><tbody>{ZONES.map((z) => <tr key={z.n}><th scope="row">{z.n} {z.name}</th><td><i style={{ width: `${(zones[z.n] / top) * 100}%`, background: `var(--z${z.n})` }} /></td><td>{minutes(zones[z.n])}</td></tr>)}</tbody></table></div>;
}
