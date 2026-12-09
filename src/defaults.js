/** Canonical thresholds shared by the air-* device maps and the legacy generic classifier. */
export const WEARABLE_DEFAULTS = Object.freeze({
  RING_TILT: 5,
  RING_SHAKE: 20,
  CANE_TAP: 8,
  CANE_SWING: 3,
  RING_THROTTLE: 8,
  CANE_THROTTLE: 6,
});

/** @typedef {'ring' | 'cane' | 'watch' | 'phone' | 'touch'} InputSource */

export const INPUT_SOURCES = Object.freeze(
  /** @type {readonly InputSource[]} */ (['ring', 'cane', 'watch', 'phone', 'touch']),
);
