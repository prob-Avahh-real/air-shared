import { WEARABLE_DEFAULTS } from './defaults.js';
import { ProtocolError } from './errors.js';
import { validateDeviceMap } from './validate.js';

export const GESTURE_PHASES = Object.freeze([
  'idle',
  'calibrating',
  'tilting',
  'shaking',
  'aiming',
  'breathing',
  'swinging',
  'tapping',
]);

/** Legal phase edges. The machine throws if a sample would leave this table. */
export const GESTURE_TRANSITIONS = Object.freeze({
  idle: ['calibrating', 'tilting', 'shaking', 'aiming', 'breathing', 'swinging', 'tapping'],
  calibrating: ['idle', 'tilting', 'shaking', 'aiming', 'breathing'],
  tilting: ['idle', 'tilting', 'shaking', 'aiming', 'breathing'],
  shaking: ['idle', 'shaking', 'aiming', 'breathing', 'tilting'],
  aiming: ['idle', 'aiming', 'shaking', 'tilting', 'breathing'],
  breathing: ['idle', 'breathing', 'shaking', 'tilting', 'aiming'],
  swinging: ['idle', 'swinging', 'tapping'],
  tapping: ['idle'],
});

const CHANNEL_CANDIDATES = Object.freeze({
  ring: ['ring', 'ring_or_phone'],
  phone: ['phone', 'ring_or_phone'],
  cane: ['cane'],
  watch: ['watch'],
  touch: ['touch'],
});

/**
 * @typedef {import('./codec.js').SensorSample} SensorSample
 * @typedef {import('./validate.js').DeviceMap} DeviceMap
 * @typedef {import('./validate.js').GestureSpec} GestureSpec
 */

/**
 * @typedef {Object} GestureEvent
 * @property {'gesture' | 'release'} type
 * @property {string} source
 * @property {string} channel
 * @property {string} gesture
 * @property {string | null} action
 * @property {string | null} [previousAction]
 * @property {string} phase
 * @property {Record<string, number | string | null>} detail
 */

/**
 * @typedef {Object} PhaseTransition
 * @property {string} from
 * @property {string} to
 * @property {string} reason
 */

/**
 * @typedef {Object} ChannelState
 * @property {number} frame
 * @property {string} phase
 * @property {boolean} primed
 * @property {number} neutralBeta
 * @property {number} prevBeta
 * @property {number} prevGamma
 * @property {{ x: number, y: number, z: number }} lastAccel
 * @property {number | null} prevRotGamma
 * @property {string | null} breathAction
 * @property {PhaseTransition[]} history
 */

/**
 * @param {DeviceMap} deviceMap
 */
export function createGestureMachine(deviceMap) {
  const map = validateDeviceMap(deviceMap);
  /** @type {Record<string, ChannelState>} */
  const channels = {};

  /**
   * @param {string} source
   * @returns {ChannelState}
   */
  function channelState(source) {
    if (!channels[source]) {
      channels[source] = {
        frame: 0,
        phase: 'idle',
        primed: false,
        neutralBeta: 0,
        prevBeta: 0,
        prevGamma: 0,
        lastAccel: { x: 0, y: 0, z: 0 },
        prevRotGamma: null,
        breathAction: null,
        history: [],
      };
    }
    return channels[source];
  }

  /**
   * @param {ChannelState} state
   * @param {string} next
   * @param {string} reason
   */
  function commit(state, next, reason) {
    if (next === state.phase) return;
    const allowed = GESTURE_TRANSITIONS[/** @type {keyof typeof GESTURE_TRANSITIONS} */ (state.phase)];
    if (!allowed || !allowed.includes(next)) {
      throw new ProtocolError(`illegal gesture transition ${state.phase} → ${next} (${reason})`);
    }
    state.history.push({ from: state.phase, to: next, reason });
    if (state.history.length > 64) state.history.shift();
    state.phase = next;
  }

  /**
   * @param {SensorSample} sample
   * @returns {GestureEvent[]}
   */
  function push(sample) {
    const source = sample.source;
    const candidates = CHANNEL_CANDIDATES[/** @type {keyof typeof CHANNEL_CANDIDATES} */ (source)];
    if (!candidates) throw new ProtocolError(`unknown input source "${source}"`);
    const channel = candidates.find((name) => map.gestures[name]);
    if (!channel) return [];
    const group = map.gestures[channel];
    if (!group) return [];
    if (sample.gesture) return explicitGesture(source, channel, group, sample.gesture);

    if (source === 'cane') return pushCane(source, channel, group, sample);
    if (source === 'touch') return [];
    return pushOrientation(source, channel, group, sample);
  }

  /**
   * @param {string} source
   * @param {string} channel
   * @param {Record<string, GestureSpec>} group
   * @param {string} gesture
   * @returns {GestureEvent[]}
   */
  function explicitGesture(source, channel, group, gesture) {
    const spec = group[gesture];
    if (!spec) {
      throw new ProtocolError(`device map ${map.name} has no ${channel}.${gesture} gesture`);
    }
    const state = channelState(source);
    return [event(source, channel, gesture, spec, state.phase, {})];
  }

  /**
   * @param {string} source
   * @param {string} channel
   * @param {Record<string, GestureSpec>} group
   * @param {SensorSample} sample
   * @returns {GestureEvent[]}
   */
  function pushOrientation(source, channel, group, sample) {
    if (!sample.orientation) {
      throw new ProtocolError(`${source} sample is missing orientation`);
    }
    const state = channelState(source);
    const beta = sample.orientation.beta ?? 0;
    const gamma = sample.orientation.gamma ?? 0;
    const sampleEvery = minThrottle(group, WEARABLE_DEFAULTS.RING_THROTTLE);
    state.frame += 1;
    if (state.frame % sampleEvery !== 0) return [];

    const shake = group.shake;
    const shakeEvery = shake?.throttle_frames ?? sampleEvery;
    const shakeDue = Boolean(shake) && state.frame % shakeEvery === 0;
    const breathKeys = breathSpecs(group);
    const needsPrime = Boolean(shake) || breathKeys.length > 0;

    /** @type {GestureEvent[]} */
    const events = [];

    if (needsPrime && !state.primed && (shakeDue || breathKeys.length > 0)) {
      state.neutralBeta = beta;
      state.prevBeta = beta;
      state.prevGamma = gamma;
      state.primed = true;
      const aim = aimEvent(source, channel, group, state, beta, gamma);
      if (aim) {
        commit(state, 'aiming', 'aim');
        events.push(aim);
        return events;
      }
      commit(state, 'calibrating', 'baseline');
      return events;
    }

    let shook = false;
    if (shakeDue && shake && state.primed) {
      const dBeta = beta - state.prevBeta;
      const dGamma = gamma - state.prevGamma;
      state.prevBeta = beta;
      state.prevGamma = gamma;
      const threshold = shake.threshold_deg ?? WEARABLE_DEFAULTS.RING_SHAKE;
      if (Math.abs(dBeta) > threshold || Math.abs(dGamma) > threshold) {
        shook = true;
        events.push(
          event(source, channel, 'shake', shake, 'shaking', {
            dBeta,
            dGamma,
            beta,
            gamma,
          }),
        );
      }
    }

    const aim = aimEvent(source, channel, group, state, beta, gamma);
    if (aim) events.push(aim);

    const breath = breathEvents(source, channel, group, state, beta, gamma);
    events.push(...breath.events);

    const position = positionEvent(source, channel, group, gamma);
    if (position) events.push(position);

    const tiltDue = tiltThrottleDue(group, state.frame, sampleEvery);
    const tilt = tiltDue ? discreteTilt(group, beta, gamma) : null;
    if (tilt && !shook && !aim) {
      events.push(event(source, channel, tilt.key, tilt.spec, 'tilting', tilt.detail));
    }

    const desired = desiredOrientationPhase({
      shook,
      aim: Boolean(aim),
      breath: breath.active,
      tilt: Boolean(tilt && !shook && !aim) || Boolean(position),
    });
    commit(state, desired, desired === 'idle' ? 'settle' : desired);
    for (const item of events) item.phase = state.phase;
    return events;
  }

  /**
   * @param {string} source
   * @param {string} channel
   * @param {Record<string, GestureSpec>} group
   * @param {SensorSample} sample
   * @returns {GestureEvent[]}
   */
  function pushCane(source, channel, group, sample) {
    if (!sample.acceleration) throw new ProtocolError('cane sample is missing acceleration');
    const state = channelState(source);
    const sampleEvery = minThrottle(group, WEARABLE_DEFAULTS.CANE_THROTTLE);
    state.frame += 1;
    if (state.frame % sampleEvery !== 0) return [];

    const acceleration = sample.acceleration;
    if (!state.primed) {
      state.lastAccel = { ...acceleration };
      state.prevRotGamma = sample.rotationRate?.gamma ?? null;
      state.primed = true;
      commit(state, 'calibrating', 'baseline');
      commit(state, 'idle', 'baseline_done');
      return [];
    }

    const dax = Math.abs(acceleration.x - state.lastAccel.x);
    const day = Math.abs(acceleration.y - state.lastAccel.y);
    const daz = Math.abs(acceleration.z - state.lastAccel.z);
    state.lastAccel = { ...acceleration };
    const spike = Math.max(dax, day, daz);
    const tap = group.tap;
    /** @type {GestureEvent[]} */
    const events = [];

    if (tap && spike > (tap.accel_spike ?? WEARABLE_DEFAULTS.CANE_TAP)) {
      commit(state, 'tapping', 'tap');
      events.push(
        event(source, channel, 'tap', tap, state.phase, {
          spike,
          x: acceleration.x,
          y: acceleration.y,
          z: acceleration.z,
        }),
      );
      commit(state, 'idle', 'tap_done');
      for (const item of events) item.phase = 'idle';
      return events;
    }

    const swing = group.swing;
    const linear = Math.abs(acceleration.x);
    let rotDelta = 0;
    const rotGamma = sample.rotationRate?.gamma;
    if (typeof rotGamma === 'number' && state.prevRotGamma !== null) {
      rotDelta = Math.abs(rotGamma - state.prevRotGamma);
    }
    if (typeof rotGamma === 'number') state.prevRotGamma = rotGamma;

    const threshold = swing?.threshold ?? WEARABLE_DEFAULTS.CANE_SWING;
    const linearHit = Boolean(swing) && linear > threshold;
    const rotationHit = Boolean(swing) && !linearHit && rotDelta > threshold;
    if (swing && (linearHit || rotationHit)) {
      const dir = linearHit
        ? acceleration.x > 0
          ? 'right'
          : 'left'
        : (rotGamma ?? 0) >= 0
          ? 'right'
          : 'left';
      commit(state, 'swinging', 'swing');
      events.push(
        event(source, channel, 'swing', swing, state.phase, {
          dir,
          amount: linearHit ? linear : rotDelta,
          x: acceleration.x,
        }),
      );
      return events;
    }

    if (state.phase === 'swinging' || state.phase === 'calibrating') {
      commit(state, 'idle', 'settle');
    }
    return events;
  }

  return {
    map,
    push,
    /**
     * @param {string} source
     */
    phase(source) {
      return channelState(source).phase;
    },
    /**
     * @param {string} source
     * @returns {PhaseTransition[]}
     */
    transitions(source) {
      return channelState(source).history.map((item) => ({ ...item }));
    },
  };
}

/**
 * @param {Record<string, GestureSpec>} group
 * @param {number} fallback
 */
function minThrottle(group, fallback) {
  const values = Object.values(group)
    .map((spec) => spec.throttle_frames)
    .filter((value) => Number.isInteger(value) && /** @type {number} */ (value) > 0);
  if (values.length > 0) return Math.min(.../** @type {number[]} */ (values));
  if (hasContinuous(group)) return 1;
  return fallback;
}

/**
 * @param {Record<string, GestureSpec>} group
 */
function hasContinuous(group) {
  return Object.entries(group).some(
    ([key, spec]) =>
      spec.mode === 'absolute' ||
      key === 'aim' ||
      key === 'tilt_gamma' ||
      spec.range_deg != null ||
      spec.deadzone_deg != null,
  );
}

/**
 * @param {Record<string, GestureSpec>} group
 * @returns {[string, GestureSpec][]}
 */
function breathSpecs(group) {
  return Object.entries(group).filter(([, spec]) => spec.deadzone_deg != null);
}

/**
 * @param {Record<string, GestureSpec>} group
 * @param {number} frame
 * @param {number} sampleEvery
 */
function tiltThrottleDue(group, frame, sampleEvery) {
  const specs = [group.tilt_left, group.tilt_right, group.tilt_up, group.tilt_down, group.tilt_left_right, group.tilt];
  const present = specs.filter(Boolean);
  if (present.length === 0) return false;
  const every = present[0]?.throttle_frames ?? sampleEvery;
  return frame % every === 0;
}

/**
 * @param {string} source
 * @param {string} channel
 * @param {Record<string, GestureSpec>} group
 * @param {ChannelState} state
 * @param {number} beta
 * @param {number} gamma
 * @returns {GestureEvent | null}
 */
function aimEvent(source, channel, group, state, beta, gamma) {
  const spec = group.aim;
  if (!spec) return null;
  const every = spec.throttle_frames ?? 1;
  if (state.frame % every !== 0) return null;
  const gammaRange = spec.gamma_range_deg ?? [-45, 45];
  const betaRange = spec.beta_range_deg ?? [-45, 45];
  return event(source, channel, 'aim', spec, 'aiming', {
    x: normalizeAxis(gamma, gammaRange),
    y: normalizeAxis(beta, betaRange),
    beta,
    gamma,
  });
}

/**
 * @param {[number, number]} range
 * @param {number} value
 */
function normalizeAxis(value, range) {
  const half = Math.max(Math.abs(range[0]), Math.abs(range[1]));
  if (half === 0) return 0;
  return clamp(value / half, -1, 1);
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * @param {string} source
 * @param {string} channel
 * @param {Record<string, GestureSpec>} group
 * @param {ChannelState} state
 * @param {number} beta
 * @param {number} gamma
 */
function breathEvents(source, channel, group, state, beta, gamma) {
  const forward = group.tilt_forward_beta;
  const back = group.tilt_back_beta;
  if (!forward && !back) return { active: false, events: /** @type {GestureEvent[]} */ ([]) };
  const dead = forward?.deadzone_deg ?? back?.deadzone_deg ?? 0;
  const deviation = beta - state.neutralBeta;
  /** @type {GestureEvent[]} */
  const events = [];
  if (forward && deviation < -dead) {
    state.breathAction = forward.action;
    events.push(
      event(source, channel, 'tilt_forward_beta', forward, 'breathing', {
        deviation,
        beta,
        gamma,
        neutralBeta: state.neutralBeta,
      }),
    );
    return { active: true, events };
  }
  if (back && deviation > dead) {
    state.breathAction = back.action;
    events.push(
      event(source, channel, 'tilt_back_beta', back, 'breathing', {
        deviation,
        beta,
        gamma,
        neutralBeta: state.neutralBeta,
      }),
    );
    return { active: true, events };
  }
  if (state.breathAction) {
    const previousAction = state.breathAction;
    state.breathAction = null;
    events.push({
      type: 'release',
      source,
      channel,
      gesture: 'breath',
      action: null,
      previousAction,
      phase: 'idle',
      detail: { deviation, beta, gamma },
    });
  }
  return { active: false, events };
}

/**
 * @param {string} source
 * @param {string} channel
 * @param {Record<string, GestureSpec>} group
 * @param {number} gamma
 * @returns {GestureEvent | null}
 */
function positionEvent(source, channel, group, gamma) {
  const ranged = Object.entries(group).find(([, spec]) => spec.range_deg);
  if (!ranged) {
    const tiltGamma = group.tilt_gamma;
    if (!tiltGamma) return null;
    return event(source, channel, 'tilt_gamma', tiltGamma, 'tilting', { gamma });
  }
  const [key, spec] = ranged;
  const range = spec.range_deg;
  if (!range) return null;
  const [min, max] = range;
  const span = max - min;
  const clamped = clamp(gamma, Math.min(min, max), Math.max(min, max));
  const normalized = span === 0 ? 0 : (clamped - min) / span;
  /** @type {Record<string, number | string | null>} */
  const detail = { gamma, normalized };
  if (typeof spec.maps_to === 'string' && spec.maps_to.includes('hole')) {
    detail.hole = 1 + normalized * 9;
  }
  return event(source, channel, key, spec, 'tilting', detail);
}

/**
 * @param {Record<string, GestureSpec>} group
 * @param {number} beta
 * @param {number} gamma
 * @returns {{ key: string, spec: GestureSpec, detail: Record<string, number | string> } | null}
 */
function discreteTilt(group, beta, gamma) {
  if (group.tilt_right && gamma > (group.tilt_right.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT)) {
    return { key: 'tilt_right', spec: group.tilt_right, detail: { dir: 'right', gamma } };
  }
  if (group.tilt_left && gamma < -(group.tilt_left.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT)) {
    return { key: 'tilt_left', spec: group.tilt_left, detail: { dir: 'left', gamma } };
  }
  if (group.tilt_left_right) {
    const threshold = group.tilt_left_right.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT;
    if (gamma > threshold) {
      return { key: 'tilt_left_right', spec: group.tilt_left_right, detail: { dir: 'right', gamma } };
    }
    if (gamma < -threshold) {
      return { key: 'tilt_left_right', spec: group.tilt_left_right, detail: { dir: 'left', gamma } };
    }
  }
  if (group.tilt_up && beta > (group.tilt_up.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT)) {
    return { key: 'tilt_up', spec: group.tilt_up, detail: { dir: 'up', beta } };
  }
  if (group.tilt_down && beta < -(group.tilt_down.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT)) {
    return { key: 'tilt_down', spec: group.tilt_down, detail: { dir: 'down', beta } };
  }
  if (group.tilt) {
    const threshold = group.tilt.threshold_deg ?? WEARABLE_DEFAULTS.RING_TILT;
    if (Math.abs(gamma) > threshold || Math.abs(beta) > threshold) {
      const dir =
        Math.abs(gamma) >= Math.abs(beta) ? (gamma > 0 ? 'right' : 'left') : beta > 0 ? 'up' : 'down';
      return { key: 'tilt', spec: group.tilt, detail: { dir, beta, gamma } };
    }
  }
  return null;
}

/**
 * @param {{ shook: boolean, aim: boolean, breath: boolean, tilt: boolean }} flags
 */
function desiredOrientationPhase(flags) {
  if (flags.shook) return 'shaking';
  if (flags.breath) return 'breathing';
  if (flags.aim) return 'aiming';
  if (flags.tilt) return 'tilting';
  return 'idle';
}

/**
 * @param {string} source
 * @param {string} channel
 * @param {string} gesture
 * @param {GestureSpec} spec
 * @param {string} phase
 * @param {Record<string, number | string | null>} detail
 * @returns {GestureEvent}
 */
function event(source, channel, gesture, spec, phase, detail) {
  return {
    type: 'gesture',
    source,
    channel,
    gesture,
    action: spec.action,
    phase,
    detail,
  };
}
