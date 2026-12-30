import type { DeviceFilter, Gatt, Uuid } from '../ble/transport';
import type { MachineKind, Sample, Targets } from '../core/types';

export interface Capabilities { speed: boolean; incline: boolean; resistance: boolean; power: boolean; simulation: boolean }
export const NO_CONTROL: Capabilities = { speed: false, incline: false, resistance: false, power: false, simulation: false };

export interface MachineLink {
  kind: MachineKind;
  capabilities: Capabilities;
  /** How many resistance levels the machine has, when they are counted from one. */
  levels?: number;
  /** Asks the machine for new targets. Only what it supports is sent. */
  apply(t: Targets): Promise<void>;
  /** Called when a workout begins or resumes, before the machine sends any movement. */
  start(): Promise<void>;
  /** Called on pause and at the end: brings the machine back to neutral. The link stays usable. */
  release(): Promise<void>;
  /** Called once, when the connection is gone or about to go: stops any background work. */
  close(): void;
}

/** A machine driver. Built-in ones are code; installable ones are JSON descriptors turned into this shape. */
export interface MachinePlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  kinds: MachineKind[];
  builtin: boolean;
  filters: DeviceFilter[];
  services: Uuid[];
  /** True when this plugin can drive the connected device. */
  matches(gatt: Gatt, kind: MachineKind): Promise<boolean>;
  open(gatt: Gatt, kind: MachineKind, emit: (s: Sample) => void): Promise<MachineLink>;
}
