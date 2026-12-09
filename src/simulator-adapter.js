import { INPUT_SOURCES } from './defaults.js';
import { decodeSensorFrame } from './codec.js';
import { ProtocolError } from './errors.js';

/**
 * @param {import('./codec.js').SensorSample} sample
 * @returns {import('./codec.js').SensorSample}
 */
export function normalizeSample(sample) {
  if (!sample || typeof sample !== 'object') throw new ProtocolError('sample must be an object');
  if (!INPUT_SOURCES.includes(sample.source)) {
    throw new ProtocolError(`unknown input source "${String(sample.source)}"`);
  }
  return {
    source: sample.source,
    t: sample.t ?? 0,
    gesture: sample.gesture,
    orientation: sample.orientation ? { ...sample.orientation } : undefined,
    acceleration: sample.acceleration ? { ...sample.acceleration } : undefined,
    rotationRate: sample.rotationRate ? { ...sample.rotationRate } : undefined,
  };
}

/**
 * Headless scripted input. `push` delivers the same sample shape the BLE
 * adapter decodes from a sensor frame.
 * @returns {import('./ble-adapter.js').InputAdapter & {
 *   push: (sample: import('./codec.js').SensorSample) => void,
 *   pushFrame: (bytes: Uint8Array) => void,
 * }}
 */
export function createSimulatorAdapter() {
  /** @type {((sample: import('./codec.js').SensorSample) => void) | null} */
  let onSample = null;
  let listening = false;

  return {
    kind: 'simulator',
    get listening() {
      return listening;
    },
    async start(next) {
      if (listening) return;
      if (typeof next !== 'function') throw new TypeError('simulator adapter start requires onSample');
      onSample = next;
      listening = true;
    },
    stop() {
      listening = false;
      onSample = null;
    },
    push(sample) {
      if (!listening || !onSample) throw new ProtocolError('simulator adapter is not started');
      onSample(normalizeSample(sample));
    },
    pushFrame(bytes) {
      this.push(decodeSensorFrame(bytes));
    },
  };
}
