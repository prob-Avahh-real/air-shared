import { BLE_LAYOUT, decodeSensorFrame } from './codec.js';
import { ProtocolError } from './errors.js';

/**
 * @typedef {Object} BleTransport
 * @property {(onFrame: (frame: Uint8Array) => void) => Promise<() => void> | (() => void)} subscribeSensor
 */

/**
 * @typedef {Object} InputAdapter
 * @property {'ble' | 'simulator'} kind
 * @property {boolean} listening
 * @property {(onSample: (sample: import('./codec.js').SensorSample) => void) => Promise<void>} start
 * @property {() => void} stop
 */

/**
 * @typedef {{ requestDevice: (options: object) => Promise<any> }} BluetoothHost
 */

/**
 * Web Bluetooth transport for {@link BLE_LAYOUT}. Returns null when the host
 * has no `navigator.bluetooth`, so callers fail explicitly instead of no-oping.
 * @param {BluetoothHost | null | undefined} [bluetooth]
 * @returns {BleTransport | null}
 */
export function createWebBluetoothTransport(bluetooth) {
  const resolved =
    bluetooth === undefined
      ? /** @type {BluetoothHost | undefined} */ (/** @type {any} */ (globalThis).navigator?.bluetooth)
      : bluetooth;
  if (!resolved || typeof resolved.requestDevice !== 'function') return null;
  const requestDevice = resolved.requestDevice.bind(resolved);
  return {
    async subscribeSensor(onFrame) {
      const device = await requestDevice({
        filters: [{ services: [BLE_LAYOUT.serviceUuid] }],
        optionalServices: [BLE_LAYOUT.serviceUuid],
      });
      const server = await device.gatt?.connect();
      if (!server) throw new ProtocolError('BLE GATT server did not connect');
      const service = await server.getPrimaryService(BLE_LAYOUT.serviceUuid);
      const characteristic = await service.getCharacteristic(BLE_LAYOUT.sensorCharacteristicUuid);
      /** @param {Event} event */
      const listener = (event) => {
        const target = /** @type {{ value?: DataView }} */ (event.target);
        if (!target?.value) throw new ProtocolError('BLE sensor notification is missing a value');
        const value = target.value;
        onFrame(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      };
      characteristic.addEventListener('characteristicvaluechanged', listener);
      await characteristic.startNotifications();
      return () => {
        characteristic.removeEventListener('characteristicvaluechanged', listener);
        device.gatt?.disconnect();
      };
    },
  };
}

/**
 * BLE input adapter. Pass `transport` in tests and non-browser hosts.
 * @param {{ transport?: BleTransport | null, bluetooth?: BluetoothHost | null }} [options]
 * @returns {InputAdapter}
 */
export function createBleAdapter(options = {}) {
  const transport =
    options.transport === undefined ? createWebBluetoothTransport(options.bluetooth) : options.transport;
  /** @type {(() => void) | null} */
  let unsubscribe = null;
  let listening = false;

  return {
    kind: 'ble',
    get listening() {
      return listening;
    },
    async start(onSample) {
      if (listening) return;
      if (typeof onSample !== 'function') throw new TypeError('BLE adapter start requires onSample');
      if (!transport) {
        throw new ProtocolError(
          'BLE transport unavailable. Pass { transport } or run in a browser that exposes navigator.bluetooth.',
        );
      }
      const stop = await transport.subscribeSensor((frame) => {
        onSample(decodeSensorFrame(frame));
      });
      unsubscribe = typeof stop === 'function' ? stop : null;
      listening = true;
    },
    stop() {
      if (!listening) return;
      unsubscribe?.();
      unsubscribe = null;
      listening = false;
    },
  };
}
