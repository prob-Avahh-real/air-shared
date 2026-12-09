import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import { ProtocolError } from './errors.js';

const schemaPath = join(dirname(fileURLToPath(import.meta.url)), '../schema/device-map.schema.json');

/** @type {object} */
export const deviceMapSchema = JSON.parse(readFileSync(schemaPath, 'utf8'));

const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(deviceMapSchema);

/**
 * @typedef {Object} GestureSpec
 * @property {string} action
 * @property {string} [mode]
 * @property {string} [note]
 * @property {string} [maps_to]
 * @property {number} [threshold_deg]
 * @property {number} [threshold]
 * @property {number} [accel_spike]
 * @property {number} [deadzone_deg]
 * @property {number} [throttle_frames]
 * @property {[number, number]} [range_deg]
 * @property {[number, number]} [beta_range_deg]
 * @property {[number, number]} [gamma_range_deg]
 */

/**
 * @typedef {Object} DeviceMap
 * @property {string} name
 * @property {string} version
 * @property {string} description
 * @property {string} [instrument]
 * @property {Record<string, Record<string, GestureSpec>>} gestures
 */

/**
 * @param {unknown} map
 * @param {{ filename?: string }} [options]
 * @returns {DeviceMap}
 */
export function validateDeviceMap(map, options = {}) {
  if (!validate(map)) {
    const errors = (validate.errors ?? []).map((error) => ({
      path: error.instancePath || '/',
      message: error.message ?? 'invalid',
    }));
    const detail = errors.map((error) => `${error.path} ${error.message}`).join('; ');
    throw new ProtocolError(`invalid device map: ${detail || 'unknown schema error'}`, { errors });
  }
  const deviceMap = /** @type {DeviceMap} */ (map);
  if (options.filename) {
    const stem = options.filename.replace(/\.json$/i, '');
    if (deviceMap.name !== stem) {
      throw new ProtocolError(
        `device map name "${deviceMap.name}" does not match ${options.filename}`,
        { path: options.filename },
      );
    }
  }
  return deviceMap;
}
