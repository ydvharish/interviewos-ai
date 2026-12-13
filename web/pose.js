// MediaPipe supplies a column-major transform. Extract Z-Y-X Euler angles
// after normalizing the basis vectors to remove uniform model scale.
export function orientation(data) {
  if (data?.length !== 16 || !Array.from(data).every(Number.isFinite)) return null;
  const scale = [0, 4, 8].map(i => Math.hypot(data[i], data[i+1], data[i+2]));
  if (scale.some(value => value < 0.0001)) return null;
  const degrees = 180 / Math.PI;
  const yaw = Math.asin(Math.max(-1, Math.min(1, -data[2] / scale[0])));
  return {
    yaw: yaw * degrees,
    pitch: Math.atan2(data[6] / scale[1], data[10] / scale[2]) * degrees,
    roll: Math.atan2(data[1] / scale[0], data[0] / scale[0]) * degrees
  };
}

export const delta = (a, b) => ((a - b + 540) % 360) - 180;

export class PoseMonitor {
  constructor(options = {}) {
    this.limits = {yaw:30, pitch:25, roll:25, poseMs:4000, sideMs:options.poseMs ?? 2200, absentMs:5000, multiMs:3000, ...options};
    this.neutral = null;
    this.reset();
  }
  reset() {
    this.previous = null;
    this.condition = null;
    this.fired = false;
    this.lastAt = null;
  }
  update(count, pose, now) {
    // Hidden tabs, dropped frames and suspended laptops cannot establish
    // continuous observation across a gap.
    if (this.lastAt !== null && now - this.lastAt > 800) this.reset();
    this.lastAt = now;
    let kind = null;
    let minimum = 0;
    if (count === 0) {
      kind = 'face_absent';
      minimum = this.limits.absentMs;
    } else if (count > 1) {
      kind = 'multiple_faces';
      minimum = this.limits.multiMs;
    } else if (this.neutral && pose) {
      const relative = {};
      for (const key of ['yaw','pitch','roll']) {
        const value = delta(pose[key], this.neutral[key]);
        relative[key] = this.previous ? this.previous[key] + 0.35 * delta(value, this.previous[key]) : value;
      }
      this.previous = relative;
      if (Math.abs(relative.yaw)>this.limits.yaw || Math.abs(relative.pitch)>this.limits.pitch ||
          Math.abs(relative.roll)>this.limits.roll) {
        // Canonical face looks along +Z, with +Y up. Positive rotation
        // about X tilts its forward vector down toward -Y.
        if (relative.pitch>this.limits.pitch) kind='head_down';
        else if (Math.abs(relative.yaw)>this.limits.yaw) kind='head_side';
        else kind='head_pose';
        minimum = kind === 'head_side' ? this.limits.sideMs : this.limits.poseMs;
      }
    }
    if (count !== 1 || !pose) this.previous = null;
    if (this.condition !== kind) {
      this.condition = kind;
      this.since = now;
      this.fired = false;
    }
    if (!kind || this.fired || now - this.since < minimum) return null;
    this.fired = true;
    return {kind, duration_ms:Math.round(now - this.since)};
  }
}

export class PhoneMonitor {
  constructor(minimumMs=350) {this.minimumMs=minimumMs;this.reset();}
  reset() {this.since=null;this.last=null;this.fired=false;this.missed=false;}
  update(visible,now) {
    // Undefined is an interleaved face-only frame, not a negative object result.
    if (typeof visible!=='boolean') return null;
    if (this.last !== null && now-this.last > 1000) this.reset();
    if (!visible) {
      if (this.missed) this.reset();
      this.missed = true;
      return null;
    }
    this.missed = false;
    this.last=now;
    if (this.since===null) this.since=now;
    if (this.fired || now-this.since<this.minimumMs) return null;
    this.fired=true;
    return {kind:'phone_detected',duration_ms:Math.round(now-this.since)};
  }
}
