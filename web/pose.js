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
    this.limits = {yaw:30, pitch:25, roll:25, poseMs:4000, absentMs:5000, multiMs:3000, ...options};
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
      if (Object.keys(relative).some(key => Math.abs(relative[key]) > this.limits[key])) {
        kind = 'head_pose';
        minimum = this.limits.poseMs;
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
