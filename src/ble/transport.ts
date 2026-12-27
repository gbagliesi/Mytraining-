/**
 * The only file that touches a Bluetooth API. Plugins talk to `Gatt`, so a native shell (Capacitor on iPad)
 * can replace the browser's implementation without changing them.
 */
export type Uuid = number | string;
export const fullUuid = (u: Uuid) =>
  (typeof u === 'number' ? `0000${u.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb` : /^[0-9a-f]{4}$/i.test(u) ? `0000${u}-0000-1000-8000-00805f9b34fb` : u).toLowerCase();

export interface Gatt {
  name: string;
  has(service: Uuid, characteristic?: Uuid): Promise<boolean>;
  read(service: Uuid, characteristic: Uuid): Promise<DataView>;
  write(service: Uuid, characteristic: Uuid, data: Uint8Array): Promise<void>;
  /** Notifications or indications, whichever the characteristic offers. */
  subscribe(service: Uuid, characteristic: Uuid, cb: (dv: DataView) => void): Promise<void>;
}
export interface BleDevice {
  id: string;
  name: string;
  connect(): Promise<Gatt>;
  disconnect(): void;
  onDrop(cb: () => void): void;
}
export interface DeviceFilter { services?: Uuid[]; namePrefix?: string }
export interface BleTransport {
  available(): boolean;
  /** An empty filter list shows every device nearby. */
  request(filters: DeviceFilter[], optionalServices: Uuid[]): Promise<BleDevice>;
}

export const webBluetooth: BleTransport = {
  available: () => typeof navigator !== 'undefined' && !!navigator.bluetooth,
  async request(filters, optional) {
    const device = await navigator.bluetooth.requestDevice({
      ...(filters.length ? { filters: filters.map((f) => ({ ...(f.services ? { services: f.services.map(fullUuid) } : {}), ...(f.namePrefix ? { namePrefix: f.namePrefix } : {}) })) as BluetoothLEScanFilter[] } : { acceptAllDevices: true as const }),
      optionalServices: [...new Set(optional.map(fullUuid))],
    } as RequestDeviceOptions);
    return wrap(device);
  },
};

function wrap(device: BluetoothDevice): BleDevice {
  // Many machines reject overlapping GATT operations, so they run one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T,>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => undefined); return p; };
  return {
    id: device.id, name: device.name ?? 'Dispositivo',
    async connect() {
      const server = await device.gatt!.connect();
      const chars = new Map<string, BluetoothRemoteGATTCharacteristic>();
      const get = async (s: Uuid, c: Uuid) => {
        const k = fullUuid(s) + fullUuid(c);
        let ch = chars.get(k);
        if (!ch) { ch = await (await server.getPrimaryService(fullUuid(s))).getCharacteristic(fullUuid(c)); chars.set(k, ch); }
        return ch;
      };
      return {
        name: device.name ?? 'Dispositivo',
        has: (s, c) => serial(async () => { try { if (c === undefined) await server.getPrimaryService(fullUuid(s)); else await get(s, c); return true; } catch { return false; } }),
        read: (s, c) => serial(async () => (await get(s, c)).readValue()),
        write: (s, c, data) => serial(async () => {
          const ch = await get(s, c), buf = data as Uint8Array<ArrayBuffer>;
          if (ch.properties.write || !ch.writeValueWithoutResponse) await ch.writeValueWithResponse(buf); else await ch.writeValueWithoutResponse(buf);
        }),
        subscribe: (s, c, cb) => serial(async () => {
          const ch = await get(s, c);
          ch.addEventListener('characteristicvaluechanged', () => ch.value && cb(ch.value));
          await ch.startNotifications();
        }),
      };
    },
    disconnect: () => device.gatt?.disconnect(),
    onDrop: (cb) => device.addEventListener('gattserverdisconnected', cb),
  };
}
