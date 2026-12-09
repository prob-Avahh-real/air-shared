import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProtocolError } from './errors.js';
import { validateDeviceMap } from './validate.js';

export const protocolDir = join(dirname(fileURLToPath(import.meta.url)), '../protocol');

/**
 * @param {string} [dir]
 * @returns {{ filename: string, map: import('./validate.js').DeviceMap }[]}
 */
export function loadDeviceMaps(dir = protocolDir) {
  let filenames;
  try {
    filenames = readdirSync(dir)
      .filter((name) => /^air-.*\.json$/i.test(name))
      .sort();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ProtocolError(`cannot read device maps in ${dir}: ${message}`, { path: dir });
  }
  if (filenames.length === 0) {
    throw new ProtocolError(`no protocol/air-*.json device maps in ${dir}`, { path: dir });
  }
  return filenames.map((filename) => {
    const raw = readFileSync(join(dir, filename), 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ProtocolError(`device map ${filename} is not JSON: ${message}`, { path: filename });
    }
    return { filename, map: validateDeviceMap(parsed, { filename }) };
  });
}
