export type MachineKind = 'bike' | 'treadmill' | 'elliptical' | 'rower';
export const MACHINE_KINDS: MachineKind[] = ['bike', 'treadmill', 'elliptical', 'rower'];

/**
 * One reading from a machine. Every source (Bluetooth plugin, watch, simulator) speaks this format,
 * and everything downstream (3D world, coach, statistics) reads only this.
 * Fields a source does not provide are left undefined.
 */
export interface Sample {
  speedKmh?: number;
  /** Bike: rpm. Treadmill and elliptical: steps per minute. Rower: strokes per minute. */
  cadence?: number;
  power?: number;
  /** Cumulative metres since the machine started. */
  distanceM?: number;
  /** Cumulative steps, strides ×2, or strokes, as counted by the machine. */
  steps?: number;
  heartRate?: number;
  incline?: number;
  resistance?: number;
  /** Cumulative kcal as estimated by the machine. */
  kcal?: number;
}

export interface Targets {
  power?: number;
  speedKmh?: number;
  cadence?: number;
  incline?: number;
  /** 0..1, mapped by each machine to its own range. */
  resistance?: number;
}

export interface Profile {
  name: string;
  weightKg: number;
  heightCm: number;
  birthYear: number;
  sex: 'm' | 'f';
  /** Personal intensity, 1 to 10: scales every target. */
  intensity: number;
  coach: 'giulia' | 'marco';
  avatar: 'atleta_f' | 'atleta_m';
  voice: boolean;
  sound: boolean;
  quality: 'auto' | 'alta' | 'media' | 'bassa' | 'filmata' | 'ferma';
}

export const DEFAULT_PROFILE: Profile = {
  name: '', weightKg: 72, heightCm: 174, birthYear: 1980, sex: 'm', intensity: 4,
  coach: 'giulia', avatar: 'atleta_m', voice: true, sound: true, quality: 'auto',
};

export const KIND_LABEL: Record<MachineKind, string> = {
  bike: 'Cyclette', treadmill: 'Tapis roulant', elliptical: 'Ellittica', rower: 'Vogatore',
};
export const CADENCE_UNIT: Record<MachineKind, string> = {
  bike: 'pedalate/min', treadmill: 'passi/min', elliptical: 'passi/min', rower: 'colpi/min',
};
/** What the machine counts, for the statistics. */
export const COUNT_LABEL: Record<MachineKind, string> = {
  bike: 'Pedalate', treadmill: 'Passi', elliptical: 'Passi', rower: 'Colpi',
};
