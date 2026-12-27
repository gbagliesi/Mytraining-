/** Television mode: larger type, lighter graphics, everything reachable with the arrows of a remote. */
const q = new URLSearchParams(location.search).get('tv');
/** Fire TV models identify themselves as AFT…; `?tv=1` and `?tv=0` override the guess. */
export const isTv = q ? q !== '0' : /\bAFT\w+|MytrainingTV|SMART-TV|GoogleTV|BRAVIA|Android TV/i.test(navigator.userAgent);

const FOCUS = 'button:not(:disabled), a[href], input:not(:disabled), select, [tabindex="0"]';
/** Moves the focus to the nearest control in the pressed direction, the way a television interface does. */
export function installRemote() {
  document.documentElement.classList.toggle('tv', isTv);
  if (!isTv) return;
  document.addEventListener('keydown', (e) => {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!dir) return;
    const now = document.activeElement as HTMLElement | null, type = now instanceof HTMLInputElement ? now.type : '';
    if ((type === 'range' && dir[0]) || (type && !['range', 'checkbox'].includes(type) && dir[0])) return;
    const scope = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document, all = [...scope.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x !== now && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
    e.preventDefault();
    if (!now || now === document.body || !scope.contains(now)) { (scope.querySelector<HTMLElement>('[data-first]') ?? all[0])?.focus(); return; }
    const a = now.getBoundingClientRect(), cx = a.left + a.width / 2, cy = a.top + a.height / 2; let best: HTMLElement | undefined, score = Infinity;
    for (const x of all) {
      const b = x.getBoundingClientRect(), dx = Math.max(b.left - cx, cx - b.right, 0) * Math.sign(b.left + b.width / 2 - cx), dy = Math.max(b.top - cy, cy - b.bottom, 0) * Math.sign(b.top + b.height / 2 - cy);
      const along = dir[0] ? (b.left + b.width / 2 - cx) * dir[0] : (b.top + b.height / 2 - cy) * dir[1], off = dir[0] ? Math.abs(dy) : Math.abs(dx); if (along < 4) continue;
      const v = along + off * 3; if (v < score) { score = v; best = x; }
    }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } // the ring shows where you are
  });
}
