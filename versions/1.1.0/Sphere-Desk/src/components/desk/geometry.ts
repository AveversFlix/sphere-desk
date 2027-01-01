/** Azimuth in degrees. 0 aims +Y (up the plan), clockwise. */
export function aimDegrees(from: { x: number; y: number }, to: { x: number; y: number }): number {
  return (Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI;
}

/** First angle, walking off axis, where the polar is at or below −6 dB. */
export function beamHalfDeg(polar: number[]): number {
  for (let a = 1; a <= 180 && a < polar.length; a++) {
    if (polar[a] <= -6) return a;
  }
  return 180;
}

/** Included angle around 0° that stays above −6 dB, wrapping through 359°. */
export function beamwidth6(polar: number[]): number {
  let cw = 0;
  for (let a = 1; a <= 180; a++) {
    if ((polar[a] ?? -99) < -6) break;
    cw = a;
  }
  let ccw = 0;
  for (let a = 1; a <= 180; a++) {
    if ((polar[(360 - a) % 360] ?? -99) < -6) break;
    ccw = a;
  }
  return cw + ccw;
}

export function onAxisSpl(sensitivity: number, watts: number): number {
  return sensitivity + 10 * Math.log10(Math.max(watts, 1e-6));
}
