import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageJson = /** @type {{ version: string, name: string }} */ (require('../package.json'));

export const PACKAGE_NAME = packageJson.name;
export const PACKAGE_VERSION = packageJson.version;

export { WEARABLE_DEFAULTS, INPUT_SOURCES } from './defaults.js';
export { ProtocolError } from './errors.js';
export { BLE_LAYOUT, encodeSensorFrame, decodeSensorFrame } from './codec.js';
export { deviceMapSchema, validateDeviceMap } from './validate.js';
export { protocolDir, loadDeviceMaps } from './load-maps.js';
export { GESTURE_PHASES, GESTURE_TRANSITIONS, createGestureMachine } from './gesture-machine.js';
export { createBleAdapter, createWebBluetoothTransport } from './ble-adapter.js';
export { createSimulatorAdapter, normalizeSample } from './simulator-adapter.js';
export { createWearableSession } from './session.js';
