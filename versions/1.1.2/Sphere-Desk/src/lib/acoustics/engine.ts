import { AIR_DB_PER_M, FREQS } from "@/lib/acoustics/types";
import type {
  BalloonGrid,
  Barrier,
  FreqMode,
  PlacedSpeaker,
  RoomSettings,
  SpeakerModel,
} from "@/lib/acoustics/types";

const SOUND_M_S = 343;
const SPEECH_W = [0.35, 0.35, 0.2, 0.1] as const;

export interface CoverageResult {
  nx: number;
  ny: number;
  step: number;
  xs: Float32Array;
  ys: Float32Array;
  /** Displayed level, dB. SPL, SNR, or 1/0 for pass. */
  show: Float32Array;
  spl: Float32Array;
  snr: Float32Array;
  pass: Uint8Array;
  /** Per-band SPL, packed [fi * n + cell]. */
  bands: Float32Array;
  min: number;
  max: number;
  mean: number;
  passPct: number;
  minSnr: number;
}

interface Seg {
  a: { x: number; y: number };
  b: { x: number; y: number };
  base: number;
  top: number;
  rho: number[];
  tau: number[];
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Frame {
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

export function canCalculate(model: SpeakerModel | undefined): boolean {
  if (!model) return false;
  if (model.origin === "estimated") return true;
  return model.validation.passed;
}

function polarAt(rel: number[], deg: number): number {
  const a = ((deg % 360) + 360) % 360;
  const i = Math.floor(a) % rel.length;
  const f = a - Math.floor(a);
  const j = (i + 1) % rel.length;
  return rel[i] * (1 - f) + rel[j] * f;
}

function sample1(row: number[], step: number, deg: number, wrap: boolean): number {
  const n = row.length;
  if (n === 1) return row[0];
  let x = deg / step;
  if (wrap) {
    x = ((x % n) + n) % n;
    const i = Math.floor(x);
    const f = x - i;
    return row[i] * (1 - f) + row[(i + 1) % n] * f;
  }
  if (x <= 0) return row[0];
  if (x >= n - 1) return row[n - 1];
  const i = Math.floor(x);
  const f = x - i;
  return row[i] * (1 - f) + row[i + 1] * f;
}

export function sampleBalloon(balloon: BalloonGrid, fi: number, merDeg: number, parDeg: number): number {
  const grid = balloon.levels[fi];
  if (!grid || grid.length === 0) return -40;
  const mer = ((merDeg % 360) + 360) % 360;
  const par = Math.max(0, Math.min(180, parDeg));
  if (grid.length === 1) return sample1(grid[0], balloon.parallelStep, par, false);
  const mf = mer / balloon.meridianStep;
  const mers = grid.length;
  const m0 = ((Math.floor(mf) % mers) + mers) % mers;
  const m1 = (m0 + 1) % mers;
  const fm = mf - Math.floor(mf);
  const a = sample1(grid[m0], balloon.parallelStep, par, false);
  const b = sample1(grid[m1], balloon.parallelStep, par, false);
  return a * (1 - fm) + b * fm;
}

function frameOf(azimuth: number, tilt: number): Frame {
  const az = (azimuth * Math.PI) / 180;
  const tr = (tilt * Math.PI) / 180;
  const forward = {
    x: Math.sin(az) * Math.cos(tr),
    y: Math.cos(az) * Math.cos(tr),
    z: Math.sin(tr),
  };
  const right = { x: Math.cos(az), y: -Math.sin(az), z: 0 };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  return { forward, right, up };
}

function directivityDb(model: SpeakerModel, fi: number, dir: Vec3, frame: Frame): number {
  const f = dir.x * frame.forward.x + dir.y * frame.forward.y + dir.z * frame.forward.z;
  const r = dir.x * frame.right.x + dir.y * frame.right.y + dir.z * frame.right.z;
  const u = dir.x * frame.up.x + dir.y * frame.up.y + dir.z * frame.up.z;
  if (model.balloon) {
    const par = (Math.acos(Math.max(-1, Math.min(1, f))) * 180) / Math.PI;
    let mer = (Math.atan2(r, u) * 180) / Math.PI;
    if (mer < 0) mer += 360;
    return sampleBalloon(model.balloon, fi, mer, par);
  }
  const thetaH = (Math.atan2(r, f) * 180) / Math.PI;
  const thetaV = (Math.atan2(u, f) * 180) / Math.PI;
  return polarAt(model.horizontal[fi], thetaH) + polarAt(model.vertical[fi], thetaV);
}

function dist3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.hypot(dx, dy, dz);
}

function norm(v: Vec3): Vec3 {
  const m = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / m, y: v.y / m, z: v.z / m };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function fieldDb(
  model: SpeakerModel,
  tapW: number,
  frame: Frame,
  from: Vec3,
  toward: Vec3,
  pathM: number,
  loss: number[],
  air: boolean,
): [number, number, number, number] {
  const dir = norm(sub(toward, from));
  const safe = Math.max(pathM, 0.25);
  const spread = 20 * Math.log10(1 / safe);
  const power = 10 * Math.log10(Math.max(tapW, 1e-6));
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let fi = 0; fi < 4; fi++) {
    const att = directivityDb(model, fi, dir, frame);
    const atm = air ? AIR_DB_PER_M[fi] * safe : 0;
    out[fi] = model.sensitivity[fi] + power + att + spread - atm + (loss[fi] ?? 0);
  }
  return out;
}

function segmentsOf(barriers: Barrier[]): Seg[] {
  const segs: Seg[] = [];
  for (const b of barriers) {
    for (let i = 1; i < b.points.length; i++) {
      const rho: number[] = [];
      const tau: number[] = [];
      for (let fi = 0; fi < 4; fi++) {
        const band = b.bands[fi];
        let r = Math.max(0, band.rho);
        let t = Math.max(0, band.tau);
        const a = Math.max(0, band.alpha);
        const sum = a + r + t;
        if (sum > 1) {
          r /= sum;
          t /= sum;
        }
        rho.push(Math.min(1, r));
        tau.push(Math.min(1, t));
      }
      segs.push({
        a: b.points[i - 1],
        b: b.points[i],
        base: b.base,
        top: b.base + b.height,
        rho,
        tau,
      });
    }
  }
  return segs;
}

interface Hit {
  t: number;
  x: number;
  y: number;
  z: number;
  seg: Seg;
  index: number;
}

function rayHit(p: Vec3, q: Vec3, seg: Seg, index: number): Hit | null {
  const rx = q.x - p.x;
  const ry = q.y - p.y;
  const sx = seg.b.x - seg.a.x;
  const sy = seg.b.y - seg.a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qpx = seg.a.x - p.x;
  const qpy = seg.a.y - p.y;
  const t = (qpx * sy - qpy * sx) / den;
  const u = (qpx * ry - qpy * rx) / den;
  if (t < 0.02 || t > 0.98 || u < -0.002 || u > 1.002) return null;
  const z = p.z + t * (q.z - p.z);
  if (z < seg.base - 0.02 || z > seg.top + 0.02) return null;
  return { t, x: p.x + t * rx, y: p.y + t * ry, z, seg, index };
}

function hitsOf(p: Vec3, q: Vec3, segs: Seg[], skip: number): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; i < segs.length; i++) {
    if (i === skip) continue;
    const h = rayHit(p, q, segs[i], i);
    if (h) hits.push(h);
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

function tlOf(hits: Hit[]): number[] {
  const loss = [0, 0, 0, 0];
  for (const h of hits) {
    for (let fi = 0; fi < 4; fi++) {
      const tau = Math.max(h.seg.tau[fi], 1e-6);
      loss[fi] -= 10 * Math.log10(tau);
    }
  }
  return loss;
}

function maekawa(delta: number, freq: number): number {
  if (delta <= 1e-4) return 0;
  const n = (2 * delta) / (SOUND_M_S / freq);
  if (n <= 0) return 0;
  return Math.min(24, 10 * Math.log10(3 + 20 * n));
}

function addEnergy(acc: number[], levels: number[]) {
  for (let fi = 0; fi < 4; fi++) acc[fi] += 10 ** (levels[fi] / 10);
}

function mirror2(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-8) return { x: p.x, y: p.y };
  const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  const qx = a.x + t * abx;
  const qy = a.y + t * aby;
  return { x: 2 * qx - p.x, y: 2 * qy - p.y };
}

function onSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-8) return false;
  const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  if (t < -0.01 || t > 1.01) return false;
  const dx = p.x - (a.x + t * abx);
  const dy = p.y - (a.y + t * aby);
  return dx * dx + dy * dy < 0.02 * 0.02;
}

function linePoint(p: Vec3, q: Vec3, a: { x: number; y: number }, b: { x: number; y: number }): Vec3 | null {
  const rx = q.x - p.x;
  const ry = q.y - p.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den;
  if (t < 0.02 || t > 0.98) return null;
  const x = p.x + t * rx;
  const y = p.y + t * ry;
  const z = p.z + t * (q.z - p.z);
  if (!onSegment({ x, y }, a, b)) return null;
  return { x, y, z };
}

function speakerLevels(
  sp: PlacedSpeaker,
  model: SpeakerModel,
  rx: number,
  ry: number,
  rz: number,
  segs: Seg[],
  room: RoomSettings,
): [number, number, number, number] {
  const src: Vec3 = { x: sp.x, y: sp.y, z: sp.z };
  const dst: Vec3 = { x: rx, y: ry, z: rz };
  const frame = frameOf(sp.azimuth, sp.tilt);
  const energy = [0, 0, 0, 0];
  const straight = dist3(src, dst);
  const faceHits = hitsOf(src, dst, segs, -1);

  if (faceHits.length === 0) {
    addEnergy(energy, fieldDb(model, sp.tapWatts, frame, src, dst, straight, [0, 0, 0, 0], room.air));
  } else {
    const tl = tlOf(faceHits);
    const transmitted = tl.map((v) => -v);
    addEnergy(energy, fieldDb(model, sp.tapWatts, frame, src, dst, straight, transmitted, room.air));
    if (room.diffraction) {
      let best = faceHits[0];
      let bestDz = -1;
      for (const h of faceHits) {
        const edge: Vec3 = { x: h.x, y: h.y, z: h.seg.top };
        const delta = dist3(src, edge) + dist3(edge, dst) - straight;
        const dz = maekawa(delta, 1000);
        if (dz > bestDz) {
          bestDz = dz;
          best = h;
        }
      }
      const edge: Vec3 = { x: best.x, y: best.y, z: best.seg.top };
      const delta = dist3(src, edge) + dist3(edge, dst) - straight;
      const loss = [0, 0, 0, 0];
      for (let fi = 0; fi < 4; fi++) loss[fi] = -maekawa(delta, FREQS[fi]);
      const leg1 = hitsOf(src, edge, segs, best.index);
      const leg2 = hitsOf(edge, dst, segs, best.index);
      const extra = tlOf([...leg1, ...leg2]);
      for (let fi = 0; fi < 4; fi++) loss[fi] -= extra[fi];
      addEnergy(energy, fieldDb(model, sp.tapWatts, frame, src, edge, straight, loss, room.air));
    }
  }

  if (room.reflectionOrder >= 1) {
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const img2 = mirror2(src, seg.a, seg.b);
      const image: Vec3 = { x: img2.x, y: img2.y, z: src.z };
      const bounce = linePoint(image, dst, seg.a, seg.b);
      if (!bounce) continue;
      if (bounce.z < seg.base || bounce.z > seg.top) continue;
      if (hitsOf(src, bounce, segs, i).length) continue;
      if (hitsOf(bounce, dst, segs, i).length) continue;
      const path = dist3(image, dst);
      const loss = seg.rho.map((r) => 10 * Math.log10(Math.max(r, 1e-6)));
      addEnergy(energy, fieldDb(model, sp.tapWatts, frame, src, bounce, path, loss, room.air));
    }
  }

  if (room.reflectionOrder >= 2) {
    for (let i = 0; i < segs.length; i++) {
      for (let j = 0; j < segs.length; j++) {
        if (i === j) continue;
        const s1 = segs[i];
        const s2 = segs[j];
        const i1 = mirror2(src, s1.a, s1.b);
        const i2 = mirror2(i1, s2.a, s2.b);
        const image2: Vec3 = { x: i2.x, y: i2.y, z: src.z };
        const image1: Vec3 = { x: i1.x, y: i1.y, z: src.z };
        const p2 = linePoint(image2, dst, s2.a, s2.b);
        if (!p2 || p2.z < s2.base || p2.z > s2.top) continue;
        const p1 = linePoint(image1, p2, s1.a, s1.b);
        if (!p1 || p1.z < s1.base || p1.z > s1.top) continue;
        if (hitsOf(src, p1, segs, i).length) continue;
        if (hitsOf(p1, p2, segs, -1).some((h) => h.index !== i && h.index !== j)) continue;
        if (hitsOf(p2, dst, segs, j).length) continue;
        const path = dist3(image2, dst);
        const loss = [0, 0, 0, 0];
        for (let fi = 0; fi < 4; fi++) {
          loss[fi] =
            10 * Math.log10(Math.max(s1.rho[fi], 1e-6)) + 10 * Math.log10(Math.max(s2.rho[fi], 1e-6));
        }
        addEnergy(energy, fieldDb(model, sp.tapWatts, frame, src, p1, path, loss, room.air));
      }
    }
  }

  const out: [number, number, number, number] = [-99, -99, -99, -99];
  for (let fi = 0; fi < 4; fi++) {
    if (energy[fi] > 0) out[fi] = 10 * Math.log10(energy[fi]);
  }
  return out;
}

function combine(bands: number[], mode: FreqMode, noise: number[]): { spl: number; snr: number } {
  if (mode !== "speech") {
    const spl = bands[mode];
    return { spl, snr: spl - noise[mode] };
  }
  let es = 0;
  let en = 0;
  for (let fi = 0; fi < 4; fi++) {
    es += SPEECH_W[fi] * 10 ** (bands[fi] / 10);
    en += SPEECH_W[fi] * 10 ** (noise[fi] / 10);
  }
  const spl = 10 * Math.log10(Math.max(es, 1e-12));
  const n = 10 * Math.log10(Math.max(en, 1e-12));
  return { spl, snr: spl - n };
}

/** Step actually drawn. High stays finer than Medium, and Medium finer than Fast, even on a large room. */
export function resolveGridStep(width: number, depth: number, grid: number): number {
  const area = Math.max(1, width * depth);
  const stepFor = (cells: number) => Math.sqrt(area / cells);
  const round = (step: number) => Math.round(step * 100) / 100;
  const fast = round(Math.max(1, stepFor(200_000)));
  if (grid >= 0.99) return fast;
  let medium = round(Math.max(0.5, stepFor(250_000)));
  if (medium > fast * 0.85) medium = round(fast * 0.5);
  medium = Math.max(0.5, medium);
  if (grid >= 0.49) return medium;
  let high = round(Math.max(0.2, stepFor(400_000)));
  if (high > medium * 0.85) high = round(medium * 0.5);
  return Math.max(0.2, high);
}

export function computeCoverage(
  room: RoomSettings,
  speakers: PlacedSpeaker[],
  barriers: Barrier[],
  models: Map<string, SpeakerModel>,
  freqMode: FreqMode,
): CoverageResult {
  const step = resolveGridStep(room.width, room.depth, room.grid);
  const nx = Math.max(2, Math.floor(room.width / step));
  const ny = Math.max(2, Math.floor(room.depth / step));
  const n = nx * ny;
  const xs = new Float32Array(nx);
  const ys = new Float32Array(ny);
  for (let i = 0; i < nx; i++) xs[i] = (i + 0.5) * step;
  for (let j = 0; j < ny; j++) ys[j] = (j + 0.5) * step;

  const active = speakers.filter((s) => s.enabled && canCalculate(models.get(s.modelId)));
  const segs = segmentsOf(barriers);
  const bandStore = new Float32Array(4 * n);
  const spl = new Float32Array(n);
  const snr = new Float32Array(n);
  const pass = new Uint8Array(n);
  const show = new Float32Array(n);

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let minSnr = Infinity;
  let passCount = 0;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const cell = j * nx + i;
      const energy = [0, 0, 0, 0];
      for (const sp of active) {
        const model = models.get(sp.modelId);
        if (!model) continue;
        const levels = speakerLevels(sp, model, xs[i], ys[j], room.listenerZ, segs, room);
        for (let fi = 0; fi < 4; fi++) energy[fi] += 10 ** (levels[fi] / 10);
      }
      const bands = [0, 0, 0, 0];
      for (let fi = 0; fi < 4; fi++) {
        const db = energy[fi] > 0 ? 10 * Math.log10(energy[fi]) : -99;
        bands[fi] = db;
        bandStore[fi * n + cell] = db;
      }
      const mixed = combine(bands, freqMode, room.noise);
      spl[cell] = mixed.spl;
      snr[cell] = mixed.snr;
      const ok = mixed.spl >= room.targetSpl && mixed.snr >= room.minSnr ? 1 : 0;
      pass[cell] = ok;
      passCount += ok;
      if (mixed.spl < min) min = mixed.spl;
      if (mixed.spl > max) max = mixed.spl;
      if (mixed.snr < minSnr) minSnr = mixed.snr;
      sum += mixed.spl;
    }
  }

  for (let c = 0; c < n; c++) show[c] = spl[c];

  return {
    nx,
    ny,
    step,
    xs,
    ys,
    show,
    spl,
    snr,
    pass,
    bands: bandStore,
    min: Number.isFinite(min) ? min : -99,
    max: Number.isFinite(max) ? max : -99,
    mean: n ? sum / n : -99,
    passPct: n ? (100 * passCount) / n : 0,
    minSnr: Number.isFinite(minSnr) ? minSnr : -99,
  };
}

export function cellAt(result: CoverageResult, x: number, y: number): number | null {
  const i = Math.floor(x / result.step);
  const j = Math.floor(y / result.step);
  if (i < 0 || j < 0 || i >= result.nx || j >= result.ny) return null;
  return j * result.nx + i;
}
