import { ProtocolError } from './errors.js';

/**
 * Versioned BLE GATT layout. One notify characteristic carries a 16-byte
 * little-endian sensor frame. Orientation is centidegrees. Acceleration and
 * rotation rate are centi-units of m/s^2 and deg/s.
 */
export const BLE_LAYOUT = Object.freeze({
  version: 1,
  frameBytes: 16,
  serviceUuid: '8a1f0001-9c2d-4b7e-a1f0-6d5e4c3b2a10',
  sensorCharacteristicUuid: '8a1f0002-9c2d-4b7e-a1f0-6d5e4c3b2a10',
  sources: Object.freeze({
    ring: 1,
    cane: 2,
    watch: 3,
    phone: 4,
  }),
});

const SOURCE_BY_CODE = Object.freeze({
  1: 'ring',
  2: 'cane',
  3: 'watch',
  4: 'phone',
});

/**
 * @typedef {Object} Vec3
 * @property {number} x
 * @property {number} y
 * @property {number} z
 */

/**
 * @typedef {Object} Orientation
 * @property {number} [alpha]
 * @property {number} beta
 * @property {number} gamma
 */

/**
 * @typedef {Object} SensorSample
 * @property {'ring' | 'cane' | 'watch' | 'phone' | 'touch'} source
 * @property {number} [t]
 * @property {string} [gesture]
 * @property {Orientation} [orientation]
 * @property {Vec3} [acceleration]
 * @property {{ alpha?: number, beta?: number, gamma?: number }} [rotationRate]
 */

/**
 * @param {ArrayBufferView | ArrayBuffer} bytes
 * @returns {Uint8Array}
 */
function asBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  if (ArrayBuffer.isView(bytes)) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  throw new ProtocolError('sensor frame must be bytes');
}

/**
 * @param {SensorSample} sample
 * @returns {Uint8Array}
 */
export function encodeSensorFrame(sample) {
  const code = BLE_LAYOUT.sources[/** @type {'ring' | 'cane' | 'watch' | 'phone'} */ (sample.source)];
  if (!code) {
    throw new ProtocolError(`cannot encode source "${sample.source}" as a BLE sensor frame`);
  }
  const beta = sample.orientation?.beta ?? 0;
  const gamma = sample.orientation?.gamma ?? 0;
  const ax = sample.acceleration?.x ?? 0;
  const ay = sample.acceleration?.y ?? 0;
  const az = sample.acceleration?.z ?? 0;
  const rotGamma = sample.rotationRate?.gamma ?? 0;
  const buffer = new ArrayBuffer(BLE_LAYOUT.frameBytes);
  const view = new DataView(buffer);
  view.setUint8(0, BLE_LAYOUT.version);
  view.setUint8(1, code);
  view.setInt16(2, Math.round(beta * 100), true);
  view.setInt16(4, Math.round(gamma * 100), true);
  view.setInt16(6, Math.round(ax * 100), true);
  view.setInt16(8, Math.round(ay * 100), true);
  view.setInt16(10, Math.round(az * 100), true);
  view.setInt16(12, Math.round(rotGamma * 100), true);
  view.setUint16(14, 0, true);
  return new Uint8Array(buffer);
}

/**
 * @param {ArrayBufferView | ArrayBuffer} bytes
 * @returns {SensorSample}
 */
export function decodeSensorFrame(bytes) {
  const raw = asBytes(bytes);
  if (raw.byteLength < BLE_LAYOUT.frameBytes) {
    throw new ProtocolError(
      `sensor frame is ${raw.byteLength} bytes; version ${BLE_LAYOUT.version} requires ${BLE_LAYOUT.frameBytes}`,
    );
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const version = view.getUint8(0);
  if (version !== BLE_LAYOUT.version) {
    throw new ProtocolError(`unsupported sensor frame version ${version}`);
  }
  const code = view.getUint8(1);
  const source = SOURCE_BY_CODE[/** @type {1 | 2 | 3 | 4} */ (code)];
  if (!source) throw new ProtocolError(`unknown BLE source code ${code}`);
  return {
    source,
    t: 0,
    orientation: {
      beta: view.getInt16(2, true) / 100,
      gamma: view.getInt16(4, true) / 100,
    },
    acceleration: {
      x: view.getInt16(6, true) / 100,
      y: view.getInt16(8, true) / 100,
      z: view.getInt16(10, true) / 100,
    },
    rotationRate: {
      gamma: view.getInt16(12, true) / 100,
    },
  };
}
