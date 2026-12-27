import type { MachineKind } from '../core/types';
const P = {
  bike: 'M5.5 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm13 0a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5.5 17l4-8.5h6l3 8.5M9.5 8.500l3 8.500h-7M12.500 17l3.200-8.500M8 6h3M15.500 8.500V5h2.500',
  treadmill: 'M3 20h14l2-2M5 17.500h12M17.500 17.500 20 5h-3.500M10 4.500a1.300 1.300 0 1 0 0-.1M10 7.500l-2 4 3 2-1 4M10 7.500l3 2.500h2M8 11.500 5.500 14',
  elliptical: 'M4 20h16M7 20v-3.500M17 20l1-13M18 12a4 4 0 0 1-4 4H4M9 4.500a1.300 1.300 0 1 0 0-.1M9 7.500 8.500 12l3 3.500M9 8l4 2.500 2.500-5M8.500 12 6 15.500',
  rower: 'M3 18h18M18 18v-7M18 11a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M7 5a1.300 1.300 0 1 0 0-.1M7 8l-.5 6h4l4 3M7 9l5 1.500 3.500-1.500',
  play: 'M7 4.500v15l12-7.500Z', pause: 'M8 5v14M16 5v14', stop: 'M6 6h12v12H6Z', camera: 'M4 8h3l1.500-2.500h7L17 8h3v11H4ZM12 10a3.300 3.300 0 1 0 0 6.600A3.300 3.300 0 0 0 12 10',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', heart: 'M12 20C5 15.500 3.500 12 3.500 9A4.300 4.300 0 0 1 12 7.500 4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11Z',
  ble: 'm7 8 10 8-5 4V4l5 4-10 8', chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-10', list: 'M4 6h16M4 12h16M4 18h10', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.500 20.500c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500',
  close: 'M6 6l12 12M18 6 6 18', next: 'M6 5v14l9-7ZM18 5v14', film: 'M4 5h16v14H4ZM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4', bin: 'M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13', share: 'M12 15V4M8 7.500 12 3.500l4 4M5 12v8h14v-8', check: 'm5 12.500 4.500 4.500L19 7.500', watch: 'M8.500 7 9.500 3h5l1 4M8.500 17l1 4h5l1-4M12 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11ZM12 9.500V12l1.800 1',
};
export type IconName = keyof typeof P;
export const Icon = ({ n, size = 24, solid }: { n: IconName; size?: number; solid?: boolean }) => <svg width={size} height={size} viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;
export const machineIcon = (k: MachineKind): IconName => k;
