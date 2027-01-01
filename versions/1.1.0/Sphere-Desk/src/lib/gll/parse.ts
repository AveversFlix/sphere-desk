import type { BalloonGrid, SpeakerModel, ValidationReport } from "@/lib/acoustics/types";
import { FREQS } from "@/lib/acoustics/types";
import { decompressBitArray } from "@/lib/gll/bitcompression";

const LEVEL_SCALE = 0.01;

export class BinReader {
  private view: DataView;
  private bytes: Uint8Array;
  offset = 0;

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
  }

  get length(): number {
    return this.bytes.length;
  }

  seek(offset: number) {
    if (offset < 0 || offset > this.bytes.length) throw new Error("GLL seek out of range");
    this.offset = offset;
  }

  private need(n: number) {
    if (this.offset + n > this.bytes.length) throw new Error("Unexpected end of GLL");
  }

  i16(): number {
    this.need(2);
    const n = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return n;
  }

  i32(): number {
    this.need(4);
    const n = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return n;
  }

  f64(): number {
    this.need(8);
    const n = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return n;
  }

  bytesOf(n: number): Uint8Array {
    this.need(n);
    const slice = this.bytes.slice(this.offset, this.offset + n);
    this.offset += n;
    return slice;
  }

  str(): string {
    const n = this.i16();
    if (n < 0 || n > 200_000) throw new Error(`Bad string length ${n}`);
    return new TextDecoder().decode(this.bytesOf(n));
  }
}

export class BinWriter {
  private bytes = new Uint8Array(256);
  offset = 0;

  private grow(n: number) {
    while (this.offset + n > this.bytes.length) {
      const next = new Uint8Array(this.bytes.length * 2);
      next.set(this.bytes);
      this.bytes = next;
    }
  }

  private view(): DataView {
    return new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }

  i16(n: number) {
    this.grow(2);
    this.view().setInt16(this.offset, n, true);
    this.offset += 2;
  }

  i32(n: number) {
    this.grow(4);
    this.view().setInt32(this.offset, n, true);
    this.offset += 4;
  }

  f64(n: number) {
    this.grow(8);
    this.view().setFloat64(this.offset, n, true);
    this.offset += 8;
  }

  u8(n: number) {
    this.grow(1);
    this.bytes[this.offset++] = n & 255;
  }

  raw(text: string) {
    const encoded = new TextEncoder().encode(text);
    this.grow(encoded.length);
    this.bytes.set(encoded, this.offset);
    this.offset += encoded.length;
  }

  str(text: string) {
    const encoded = new TextEncoder().encode(text);
    if (encoded.length > 32767) throw new Error("String too long");
    this.i16(encoded.length);
    this.grow(encoded.length);
    this.bytes.set(encoded, this.offset);
    this.offset += encoded.length;
  }

  patchI32(at: number, n: number) {
    this.view().setInt32(at, n, true);
  }

  toArrayBuffer(): ArrayBuffer {
    return this.bytes.slice(0, this.offset).buffer;
  }
}

export function writeBlock(w: BinWriter, body: () => void) {
  const at = w.offset;
  w.i32(0);
  body();
  w.patchI32(at, w.offset - at);
}

interface Spectrum {
  bpo: number;
  start: number;
  levels: number[];
}

interface ParsedSource {
  key: string;
  label: string;
  company: string;
  description: string;
  bandwidth: [number, number];
  balloon: BalloonGrid | null;
  rearMeasured: boolean;
  horizontal: [number[], number[], number[], number[]] | null;
  vertical: [number[], number[], number[], number[]] | null;
  onAxis: [number | null, number | null, number | null, number | null];
  /** Absolute dB at parallel 0 before the balloon is stored as a relative pattern. */
  balloonOnAxis: [number, number, number, number];
  impedance: number;
  voltage: number;
  distance: number;
  gain: number;
  referenceParsed: boolean;
}

interface ParsedTap {
  label: string;
  watts: number;
  voltage: number;
}

export interface GllImport {
  ok: boolean;
  error: string;
  warnings: string[];
  manufacturer: string;
  label: string;
  formatVersion: number;
  models: SpeakerModel[];
}

function mapSymmetry(code: number): number {
  switch (code) {
    case 0:
      return 4;
    case 1:
      return 3;
    case 2:
      return 1;
    case 3:
      return 2;
    case 4:
      return 0;
    default:
      return code;
  }
}

function meridianCount(step: number, symmetry: number): number {
  if (step <= 0) return 1;
  switch (symmetry) {
    case 4:
      return 1;
    case 3:
      return Math.floor(90 / step) + 1;
    case 1:
    case 2:
      return Math.floor(180 / step) + 1;
    default:
      return Math.max(1, Math.floor(360 / step));
  }
}

function parallelCount(step: number, frontHalf: boolean): number {
  if (step <= 0) return 1;
  if (frontHalf) return Math.floor(90 / step) + 1;
  return Math.floor(180 / step) + 1;
}

function responseIndex(merIdx: number, parIdx: number, parCount: number, frontHalf: boolean): number {
  const last = parCount - 1;
  if (parIdx === 0 || (parIdx === last && !frontHalf)) return parIdx;
  if (merIdx === 0) return parIdx;
  const skipped = frontHalf ? 1 : 2;
  return parCount + (merIdx - 1) * (parCount - skipped) + (parIdx - 1);
}

function skipBlock(r: BinReader, max: number) {
  const size = r.i32();
  if (size <= 0) return;
  let end = r.offset + size - 4;
  if (end > max) end = max;
  if (end < r.offset) throw new Error("Bad block size");
  r.seek(end);
}

function parseLogDef(r: BinReader) {
  const bpo = r.i32();
  const start = r.f64();
  const count = r.i32();
  if (bpo <= 0 || bpo > 96 || count < 0 || count > 20000 || !(start > 0)) {
    throw new Error("Bad spectrum definition");
  }
  return { bpo, start, count };
}

function parseRecord(r: BinReader, end: number): Int16Array {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad record");
  const recEnd = Math.min(r.offset + size - 4, end);
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) {
    r.seek(recEnd);
    throw new Error("Unsupported record");
  }
  const compression = r.i32();
  const count = r.i32();
  if (count < 0 || count > 20000) throw new Error("Bad record length");
  let data: Int16Array;
  if (compression === 0) {
    data = new Int16Array(count);
    for (let i = 0; i < count; i++) data[i] = r.i16();
  } else if (compression === 1) {
    const compressedLen = r.i32();
    if (compressedLen < 0 || compressedLen > 2_000_000) throw new Error("Bad compressed length");
    data = decompressBitArray(r.bytesOf(compressedLen * 2), count, true, 8);
  } else {
    r.seek(recEnd);
    throw new Error("Unknown compression");
  }
  r.seek(recEnd);
  return data;
}

function parseLegacySpectrum(r: BinReader): Spectrum {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad spectrum");
  const end = r.offset + size - 4;
  const vcheck = r.i16();
  r.i16();
  if (vcheck < 0 || vcheck > 1) {
    r.seek(end);
    throw new Error("Unsupported spectrum");
  }
  const def = parseLogDef(r);
  const compression = r.i32();
  let levels: number[] = [];
  if (compression === 0) {
    const levelCount = r.i32();
    if (levelCount < 0 || levelCount > 20000) throw new Error("Bad level count");
    levels = new Array(levelCount);
    for (let i = 0; i < levelCount; i++) levels[i] = r.i16() * LEVEL_SCALE;
    const phaseCount = r.i32();
    /* Phase is skipped. Coverage sums power, not coherent delay. */
    for (let i = 0; i < phaseCount; i++) r.i16();
    r.f64();
  } else if (compression === 1) {
    const levelCount = r.i32();
    const levelLen = r.i32();
    const levelData = decompressBitArray(r.bytesOf(levelLen * 2), levelCount, true, 8);
    levels = Array.from(levelData, (v) => v * LEVEL_SCALE);
    const phaseCount = r.i32();
    const phaseLen = r.i32();
    /* Phase is skipped. Coverage sums power, not coherent delay. */
    r.bytesOf(phaseLen * 2);
    r.f64();
  } else {
    r.seek(end);
    throw new Error("Unknown compression");
  }
  r.seek(end);
  return { bpo: def.bpo, start: def.start, levels };
}

function parseLsPs(r: BinReader): Spectrum {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad transfer function");
  const end = r.offset + size - 4;
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) {
    r.seek(end);
    throw new Error("Unsupported transfer function");
  }
  const def = parseLogDef(r);
  const cSize = r.i32();
  const cEnd = r.offset + cSize - 4;
  const cCheck = r.i16();
  r.i16();
  if (cCheck !== 0) throw new Error("Bad complex sequence");
  const level = parseRecord(r, cEnd);
  parseRecord(r, cEnd);
  r.seek(cEnd);
  r.f64();
  r.seek(end);
  return { bpo: def.bpo, start: def.start, levels: Array.from(level, (v) => v * LEVEL_SCALE) };
}

function levelNear(tf: Spectrum, freq: number): number | null {
  if (!tf.levels.length || tf.bpo <= 0 || !(tf.start > 0)) return null;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < tf.levels.length; i++) {
    const f = tf.start * 2 ** (i / tf.bpo);
    const d = Math.abs(Math.log(f / freq));
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (bestD > Math.log(Math.SQRT2)) return null;
  return tf.levels[best];
}

function sampleGrid(grid: number[][], merStep: number, parStep: number, merDeg: number, parDeg: number): number {
  if (!grid.length || !grid[0]?.length) return -80;
  const par = Math.max(0, Math.min((grid[0].length - 1) * parStep, parDeg));
  if (grid.length === 1) return sampleAxis(grid[0], parStep, par, false);
  const mer = ((merDeg % 360) + 360) % 360;
  const mf = mer / merStep;
  const mers = grid.length;
  const m0 = ((Math.floor(mf) % mers) + mers) % mers;
  const m1 = (m0 + 1) % mers;
  const fm = mf - Math.floor(mf);
  const a = sampleAxis(grid[m0], parStep, par, false);
  const b = sampleAxis(grid[m1], parStep, par, false);
  return a * (1 - fm) + b * fm;
}

function sampleAxis(row: number[], step: number, deg: number, wrap: boolean): number {
  const n = row.length;
  if (n === 1) return row[0];
  const x = deg / step;
  if (wrap) {
    const wrapped = ((x % n) + n) % n;
    const i = Math.floor(wrapped);
    const f = wrapped - i;
    return row[i] * (1 - f) + row[(i + 1) % n] * f;
  }
  if (x <= 0) return row[0];
  if (x >= n - 1) return row[n - 1];
  const i = Math.floor(x);
  const f = x - i;
  return row[i] * (1 - f) + row[Math.min(n - 1, i + 1)] * f;
}

function polarsFrom(
  grid: number[][][],
  merStep: number,
  parStep: number,
): { horizontal: [number[], number[], number[], number[]]; vertical: [number[], number[], number[], number[]] } {
  const horizontal = [0, 1, 2, 3].map(() => new Array<number>(360)) as [
    number[],
    number[],
    number[],
    number[],
  ];
  const vertical = [0, 1, 2, 3].map(() => new Array<number>(360)) as [
    number[],
    number[],
    number[],
    number[],
  ];
  for (let fi = 0; fi < 4; fi++) {
    for (let a = 0; a < 360; a++) {
      const h = angleToMerPar(a, "h");
      const v = angleToMerPar(a, "v");
      horizontal[fi][a] = sampleGrid(grid[fi], merStep, parStep, h.mer, h.par);
      vertical[fi][a] = sampleGrid(grid[fi], merStep, parStep, v.mer, v.par);
    }
    const hf = horizontal[fi][0];
    const vf = vertical[fi][0];
    for (let a = 0; a < 360; a++) {
      horizontal[fi][a] -= hf;
      vertical[fi][a] -= vf;
    }
  }
  return { horizontal, vertical };
}

function angleToMerPar(angle: number, plane: "h" | "v"): { mer: number; par: number } {
  if (angle === 0) return { mer: 0, par: 0 };
  if (angle === 180) return { mer: 0, par: 180 };
  if (angle < 180) return { mer: plane === "h" ? 90 : 0, par: angle };
  return { mer: plane === "h" ? 270 : 180, par: 360 - angle };
}

function parseBalloon(r: BinReader, max: number): {
  balloon: BalloonGrid;
  rearMeasured: boolean;
  horizontal: [number[], number[], number[], number[]];
  vertical: [number[], number[], number[], number[]];
  balloonOnAxis: [number, number, number, number];
} {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad balloon");
  const end = Math.min(r.offset + size - 4, max);
  const vcheck = r.i16();
  r.i16();
  if (vcheck < 0 || vcheck > 1) {
    r.seek(end);
    throw new Error("Unsupported balloon");
  }
  r.i32();
  const resSize = r.i32();
  if (resSize !== 32) throw new Error(`Unexpected resolution block (${resSize})`);
  const resCheck = r.i16();
  r.i16();
  if (resCheck !== 0) throw new Error("Bad resolution");
  const symmetry = mapSymmetry(r.i32());
  const frontHalf = r.i32() !== 0;
  const merStep = r.f64();
  const parStep = r.f64();
  if (!(merStep > 0) || !(parStep > 0) || merStep > 180 || parStep > 180) {
    throw new Error("Bad angular step");
  }
  const responseCount = r.i32();
  const mers = meridianCount(merStep, symmetry);
  const pars = parallelCount(parStep, frontHalf);
  const expected =
    pars + Math.max(0, mers - 1) * (pars - (frontHalf ? 1 : 2));
  if (responseCount !== expected || responseCount <= 0 || responseCount > 200_000) {
    throw new Error(`Balloon point count ${responseCount} does not match ${mers}×${pars}`);
  }
  const reduced: number[][] = Array.from({ length: responseCount }, () => [0, 0, 0, 0]);
  for (let i = 0; i < responseCount; i++) {
    const tf = vcheck === 0 ? parseLegacySpectrum(r) : parseLsPs(r);
    for (let fi = 0; fi < 4; fi++) {
      const level = levelNear(tf, FREQS[fi]);
      if (level === null) throw new Error(`No acoustic sample near ${FREQS[fi]} Hz`);
      reduced[i][fi] = level;
    }
  }
  const levels: number[][][] = [[], [], [], []];
  const balloonOnAxis: [number, number, number, number] = [0, 0, 0, 0];
  for (let fi = 0; fi < 4; fi++) {
    levels[fi] = Array.from({ length: mers }, () => new Array<number>(pars).fill(0));
    for (let m = 0; m < mers; m++) {
      for (let p = 0; p < pars; p++) {
        const idx = responseIndex(m, p, pars, frontHalf);
        levels[fi][m][p] = reduced[idx][fi];
      }
    }
    const front = levels[fi][0][0];
    balloonOnAxis[fi] = front;
    for (let m = 0; m < mers; m++) {
      for (let p = 0; p < pars; p++) levels[fi][m][p] -= front;
    }
  }
  r.seek(end);
  const rearAngle = (pars - 1) * parStep;
  const curves = polarsFrom(levels, merStep, parStep);
  return {
    balloon: { meridianStep: merStep, parallelStep: parStep, levels },
    rearMeasured: !frontHalf && rearAngle >= 150,
    horizontal: curves.horizontal,
    vertical: curves.vertical,
    balloonOnAxis,
  };
}

function parseSourceDef(r: BinReader, max: number): ParsedSource {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad source");
  const end = Math.min(r.offset + size - 4, max);
  const versionCheck = r.i16();
  const subVersion = r.i16();
  if (versionCheck < 0 || versionCheck > 5) throw new Error("Unsupported source");
  const label = r.str();
  const company = r.str();
  const description = r.str();
  const from = r.f64();
  const to = r.f64();
  r.i32();
  const balloon = parseBalloon(r, end);
  let onAxis: Spectrum | null = null;
  try {
    const flags = r.i32();
    r.f64();
    if (flags & 1) skipBlock(r, end);
    onAxis = versionCheck < 4 ? parseLegacySpectrum(r) : parseLsPs(r);
  } catch {
    onAxis = null;
  }
  let impedance = 8;
  let voltage = 2.828;
  let distance = 1;
  let gain = 0;
  let referenceParsed = false;
  try {
    const zFlags = r.i32();
    const rated = r.f64();
    if (rated > 0.5 && rated < 500) impedance = rated;
    if (zFlags & 1) skipBlock(r, end);
    skipBlock(r, end);
    skipBlock(r, end);
    if (subVersion >= 2 && r.offset + 24 <= end) {
      const vv = r.f64();
      const dd = r.f64();
      const gg = r.f64();
      if (vv > 0.05 && vv < 400 && dd >= 0.2 && dd <= 50 && Math.abs(gg) < 40) {
        voltage = vv;
        distance = dd;
        gain = gg;
        referenceParsed = true;
      }
    }
  } catch {
    referenceParsed = false;
  }
  r.seek(end);
  const onAxisDb: [number | null, number | null, number | null, number | null] = [null, null, null, null];
  if (onAxis) {
    for (let fi = 0; fi < 4; fi++) onAxisDb[fi] = levelNear(onAxis, FREQS[fi]);
  }
  return {
    key: "",
    label,
    company,
    description,
    bandwidth: [from, to],
    balloon: balloon.balloon,
    rearMeasured: balloon.rearMeasured,
    horizontal: balloon.horizontal,
    vertical: balloon.vertical,
    onAxis: onAxisDb,
    balloonOnAxis: balloon.balloonOnAxis,
    impedance,
    voltage,
    distance,
    gain,
    referenceParsed,
  };
}

function parseSourceItem(r: BinReader, max: number): ParsedSource {
  const size = r.i32();
  if (size <= 8) throw new Error("Bad source item");
  const end = Math.min(r.offset + size - 4, max);
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) throw new Error("Bad source item version");
  const key = r.str();
  const def = parseSourceDef(r, end);
  def.key = key;
  r.seek(end);
  return def;
}

function parseSourceBuffer(r: BinReader, max: number): ParsedSource[] {
  if (r.offset >= max) return [];
  const size = r.i32();
  if (size <= 0) return [];
  const end = Math.min(r.offset + size - 4, max);
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) {
    r.seek(end);
    throw new Error("Bad source buffer");
  }
  const count = r.i32();
  if (count < 0 || count > 500) throw new Error("Bad source count");
  const items: ParsedSource[] = [];
  for (let i = 0; i < count; i++) {
    if (r.offset >= end) break;
    const at = r.offset;
    try {
      items.push(parseSourceItem(r, end));
    } catch {
      r.seek(at);
      skipBlock(r, end);
    }
  }
  r.seek(end);
  return items;
}

function parseTap(r: BinReader): { label: string; ratio: number } {
  const size = r.i32();
  const end = r.offset + size - 4;
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) throw new Error("Bad tap");
  const label = r.str();
  r.str();
  const ratio = r.f64();
  r.seek(end);
  return { label, ratio };
}

function parseTransformer(r: BinReader): ParsedTap[] {
  const size = r.i32();
  const end = r.offset + size - 4;
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) throw new Error("Bad transformer");
  const label = r.str();
  r.str();
  const maxPower = r.f64();
  const voltage = r.f64();
  r.f64();
  const taps: ParsedTap[] = [];
  if (r.offset < end) {
    const bSize = r.i32();
    if (bSize > 0) {
      const bEnd = Math.min(r.offset + bSize - 4, end);
      const bCheck = r.i16();
      r.i16();
      if (bCheck === 0) {
        const count = r.i32();
        for (let i = 0; i < count && r.offset < bEnd; i++) {
          try {
            const tap = parseTap(r);
            const watts = maxPower * tap.ratio;
            if (watts > 0.01 && watts < 100000) {
              taps.push({
                label: `${label} ${tap.label}`.trim(),
                watts,
                voltage,
              });
            }
          } catch {
            break;
          }
        }
      }
      r.seek(bEnd);
    }
  }
  r.seek(end);
  return taps;
}

function parseTransformerBuffer(r: BinReader, max: number): ParsedTap[] {
  if (r.offset >= max) return [];
  const size = r.i32();
  if (size <= 0) return [];
  const end = Math.min(r.offset + size - 4, max);
  const vcheck = r.i16();
  r.i16();
  if (vcheck !== 0) {
    r.seek(end);
    return [];
  }
  const count = r.i32();
  const taps: ParsedTap[] = [];
  for (let i = 0; i < count && r.offset < end; i++) {
    try {
      taps.push(...parseTransformer(r));
    } catch {
      break;
    }
  }
  r.seek(end);
  return taps;
}

function skipWrapped(r: BinReader, max: number) {
  if (r.offset >= max) return;
  const size = r.i32();
  if (size <= 0) return;
  const end = r.offset + size - 4;
  if (end > max || end < r.offset) throw new Error("Database block is out of range");
  r.seek(end);
}

function skipDataFiles(r: BinReader, max: number) {
  if (r.offset >= max) return;
  const count = r.i32();
  if (count <= 0) return;
  if (count > 100000) throw new Error("Implausible data-file count");
  for (let i = 0; i < count; i++) {
    const size = r.i32();
    const end = r.offset + size - 4;
    if (size <= 0 || end > max) throw new Error("Bad embedded file");
    r.seek(end);
  }
}

function rmsDiff(a: number[], b: number[]): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s / Math.max(1, n));
}

export function validateMeasured(model: Pick<
  SpeakerModel,
  | "sensitivity"
  | "horizontal"
  | "vertical"
  | "rearMeasured"
  | "reference"
  | "taps"
  | "balloon"
>): ValidationReport {
  const finitePolar = (p: number[] | undefined) =>
    !!p && p.length === 360 && p.every((v) => Number.isFinite(v));
  const bandsOk = FREQS.every((_, i) => {
    const s = model.sensitivity[i];
    return Number.isFinite(s) && s >= 40 && s <= 140 && finitePolar(model.horizontal[i]) && finitePolar(model.vertical[i]);
  });
  const rear =
    model.rearMeasured &&
    model.horizontal.every((p) => Number.isFinite(p[180])) &&
    model.vertical.every((p) => Number.isFinite(p[180]));
  const hv = model.horizontal.every(finitePolar) && model.vertical.every(finitePolar);
  const axial = hv && rmsDiff(model.horizontal[0], model.vertical[0]) < 0.25;
  const explicit =
    model.reference.parsed && model.reference.distanceM > 0 && model.reference.voltage > 0 && model.reference.impedance > 0;
  const sensOk = FREQS.every((_, i) => {
    const s = model.sensitivity[i];
    return Number.isFinite(s) && s >= 40 && s <= 140;
  });
  const taps = model.taps.length > 0 && model.taps.every((t) => t.watts > 0);
  let freqDep = false;
  if (hv) {
    freqDep =
      rmsDiff(model.horizontal[0], model.horizontal[3]) > 0.25 ||
      rmsDiff(model.vertical[0], model.vertical[3]) > 0.25;
  }
  const checks = [
    {
      id: "front-rear",
      label: "Complete front and rear radiation",
      pass: rear,
      detail: rear
        ? "Both planes have a measured sample at 0° and at 180°."
        : "Rear hemisphere was missing (front-half balloon) or 180° is not a real sample.",
    },
    {
      id: "hv-polars",
      label: "Horizontal and vertical polar patterns",
      pass: hv,
      detail: hv
        ? axial
          ? "Both planes were extracted over 360°. They match, so the balloon is axially symmetric."
          : "Both planes were extracted over 360° and they differ, as a non-axial balloon should."
        : "Could not build both 360° planes from the balloon.",
    },
    {
      id: "bands",
      label: "Acoustic data at 1, 2, 4 and 8 kHz",
      pass: bandsOk,
      detail: bandsOk
        ? `On-axis levels ${model.sensitivity.map((v) => v.toFixed(1)).join(" / ")} dB at 1 W / 1 m.`
        : "One of the four bands is missing or outside 40–140 dB.",
    },
    {
      id: "reference",
      label: "Sensitivity and reference conditions",
      pass: explicit || sensOk,
      detail: explicit
        ? `${model.reference.voltage.toFixed(3)} V at ${model.reference.distanceM.toFixed(2)} m, ${model.reference.impedance.toFixed(2)} Ω, gain ${model.reference.gainDb.toFixed(2)} dB. Normalized to 1 W / 1 m.`
        : sensOk
          ? `GLL does not store sensitivity, voltage or impedance as separate fields. The calibrated 0° magnitude is the sensitivity: ${model.sensitivity.map((v) => v.toFixed(1)).join(" / ")} dB at 1, 2, 4 and 8 kHz, used as 1 W / 1 m.`
          : "On-axis magnitude was missing or outside 40–140 dB, so sensitivity could not be taken from the balloon.",
    },
    {
      id: "taps",
      label: "Power-tap configurations",
      pass: taps,
      detail: taps
        ? model.taps.map((t) => `${t.label} (${t.watts.toFixed(2)} W)`).join(", ")
        : "No transformer tap block was found.",
    },
    {
      id: "directivity",
      label: "Frequency-dependent directivity",
      pass: freqDep,
      detail: freqDep
        ? "The 1 kHz and 8 kHz polars are not the same curve."
        : "The four bands collapsed to one pattern, so frequency-dependent directivity was not demonstrated.",
    },
  ];
  return { passed: checks.every((c) => c.pass), checks };
}

function toModel(
  fileLabel: string,
  manufacturer: string,
  source: ParsedSource,
  taps: ParsedTap[],
  index: number,
): SpeakerModel {
  const spectrum = source.onAxis;
  const fromBalloon = source.balloonOnAxis;
  const absolute = [0, 1, 2, 3].map((i) => {
    const spec = spectrum[i];
    if (spec !== null && Number.isFinite(spec)) return spec;
    const front = fromBalloon[i];
    return Number.isFinite(front) ? front : NaN;
  }) as [number, number, number, number];
  let sensitivity: [number, number, number, number];
  let reference: SpeakerModel["reference"];
  if (source.referenceParsed) {
    const pref = (source.voltage ** 2) / Math.max(source.impedance, 0.1);
    const powerDb = 10 * Math.log10(Math.max(pref, 1e-9));
    const distDb = 20 * Math.log10(Math.max(source.distance, 1e-3));
    sensitivity = absolute.map((level) => level + distDb - powerDb - source.gain) as [number, number, number, number];
    reference = {
      voltage: source.voltage,
      distanceM: source.distance,
      impedance: source.impedance,
      gainDb: source.gain,
      parsed: true,
      basis: "file",
      onAxisDb: absolute.map((v) => (Number.isFinite(v) ? v : 0)) as [number, number, number, number],
    };
  } else {
    // A GLL balloon is calibrated. 0° magnitude is the sensitivity rating.
    // Do not invent a drive voltage or apply a guessed impedance correction.
    sensitivity = absolute;
    reference = {
      voltage: 0,
      distanceM: 1,
      impedance: 0,
      gainDb: 0,
      parsed: false,
      basis: "balloon",
      onAxisDb: absolute.map((v) => (Number.isFinite(v) ? v : 0)) as [number, number, number, number],
    };
  }
  const blank = () => new Array<number>(360).fill(0);
  const horizontal = source.horizontal ?? [blank(), blank(), blank(), blank()];
  const vertical = source.vertical ?? [blank(), blank(), blank(), blank()];
  const draft: SpeakerModel = {
    id: `gll:${fileLabel}:${source.key || index}:${Math.random().toString(36).slice(2, 8)}`,
    manufacturer: source.company || manufacturer || "Unknown",
    name: source.label && source.label !== fileLabel ? `${fileLabel} — ${source.label}` : fileLabel || source.label || "GLL source",
    kind: "other",
    origin: "gll",
    notes: source.description || "Imported from a GLL file. Only 1, 2, 4 and 8 kHz were kept. Sensitivity is the calibrated on-axis magnitude when the file has no separate voltage block.",
    sensitivity,
    reference,
    horizontal,
    vertical,
    balloon: source.balloon,
    rearMeasured: source.rearMeasured,
    taps: taps.map((t) => ({ ...t })),
    bandwidth: source.bandwidth,
    validation: { passed: false, checks: [] },
  };
  draft.validation = validateMeasured(draft);
  return draft;
}

export function parseGll(buffer: ArrayBuffer): GllImport {
  const warnings: string[] = [];
  const r = new BinReader(buffer);
  const magic = new TextDecoder().decode(r.bytesOf(4));
  if (magic !== "EGLL") {
    return {
      ok: false,
      error: `Not an EASE GLL file (expected EGLL, found ${JSON.stringify(magic)}).`,
      warnings,
      manufacturer: "",
      label: "",
      formatVersion: 0,
      models: [],
    };
  }
  r.i32();
  const formatId = r.str();
  if (formatId !== "EASE_GLL") {
    return {
      ok: false,
      error: `Unexpected format id ${formatId}.`,
      warnings,
      manufacturer: "",
      label: "",
      formatVersion: 0,
      models: [],
    };
  }
  const formatVersion = r.i16();
  r.i16();
  if (formatVersion < 3 || formatVersion > 6) {
    return {
      ok: false,
      error: `Unsupported GLL version ${formatVersion}. This reader accepts versions 3–6.`,
      warnings,
      manufacturer: "",
      label: "",
      formatVersion,
      models: [],
    };
  }
  if (formatVersion >= 4) {
    r.bytesOf(4);
  }
  if (formatVersion >= 6) {
    const hashLen = r.i32();
    if (hashLen < 0 || hashLen > 64) throw new Error("Bad hash length");
    r.bytesOf(hashLen);
  }
  const blockSize = r.i32();
  const genEnd = r.offset + blockSize - 4;
  const versionCheck = r.i16();
  if (versionCheck !== 0) {
    return {
      ok: false,
      error: "Unsupported GenSystem block.",
      warnings,
      manufacturer: "",
      label: "",
      formatVersion,
      models: [],
    };
  }
  r.i16();
  const label = r.str();
  r.f64();
  r.str();
  r.i32();
  const manufacturer = r.str();
  r.str();
  r.str();
  r.str();
  r.str();
  r.str();
  r.i32();

  let sources: ParsedSource[] = [];
  let taps: ParsedTap[] = [];
  try {
    const dbSize = r.i32();
    const dbEnd = Math.min(r.offset + dbSize - 4, genEnd);
    const dbCheck = r.i16();
    const dbSub = r.i16();
    if (dbCheck !== 0) throw new Error("Unsupported database");
    r.i32();
    r.i32();
    skipDataFiles(r, dbEnd);
    skipWrapped(r, dbEnd);
    skipWrapped(r, dbEnd);
    skipWrapped(r, dbEnd);
    skipWrapped(r, dbEnd);
    sources = parseSourceBuffer(r, dbEnd);
    skipWrapped(r, dbEnd);
    skipWrapped(r, dbEnd);
    skipWrapped(r, dbEnd);
    if (dbSub >= 1) skipWrapped(r, dbEnd);
    if (dbSub >= 2) {
      skipWrapped(r, dbEnd);
      skipWrapped(r, dbEnd);
    }
    if (dbSub >= 3) taps = parseTransformerBuffer(r, dbEnd);
    else warnings.push("This GLL database version has no transformer section, so power taps cannot be read.");
    r.seek(dbEnd);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : "Database parse stopped early.");
  }

  if (sources.length > 1) {
    warnings.push(
      "More than one acoustic source was found. Crossover filters are not applied. Each source is a separate library model; use the one that matches the cabinet you are aiming.",
    );
  }
  const models = sources.map((source, index) => toModel(label, manufacturer, source, taps, index));
  return {
    ok: models.length > 0,
    error: models.length ? "" : "No acoustic source with a directivity balloon was found.",
    warnings,
    manufacturer,
    label,
    formatVersion,
    models,
  };
}

export function importSpeakerBytes(buffer: ArrayBuffer, fileName: string): GllImport {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return {
      ok: false,
      error: "That is a zip archive. Unzip it locally and drop the .gll file. Nothing is unpacked or uploaded from here.",
      warnings: [],
      manufacturer: "",
      label: fileName,
      formatVersion: 0,
      models: [],
    };
  }
  const head = new TextDecoder().decode(bytes.slice(0, 4));
  if (head === "EGLL") return parseGll(buffer);
  const text = new TextDecoder().decode(bytes.slice(0, Math.min(bytes.length, 8000))).trimStart();
  if (text.startsWith("{")) {
    try {
      const data = JSON.parse(new TextDecoder().decode(bytes)) as SpeakerModel | { models?: SpeakerModel[] };
      const list = "models" in data && Array.isArray(data.models) ? data.models : [data as SpeakerModel];
      const models = list.filter((m) => m && m.name && m.sensitivity).map(reviveModel);
      return {
        ok: models.length > 0,
        error: models.length ? "" : "JSON did not contain a loudspeaker model.",
        warnings: ["JSON models are re-checked. Manufacturer-measured status is only kept when every gate passes."],
        manufacturer: models[0]?.manufacturer ?? "",
        label: fileName,
        formatVersion: 0,
        models,
      };
    } catch {
      return {
        ok: false,
        error: "Could not read that JSON.",
        warnings: [],
        manufacturer: "",
        label: fileName,
        formatVersion: 0,
        models: [],
      };
    }
  }
  if (text.includes('"GLL"') || text.startsWith("GLL")) {
    const company = /"Company"\s*,\s*"([^"]*)"/.exec(text)?.[1] ?? "";
    const system = /"System"\s*,\s*"([^"]*)"/.exec(text)?.[1] ?? "";
    return {
      ok: false,
      error:
        "This is an XGLL text project. The measured balloons live in the compiled .gll, not in the text project. Drop the .gll file.",
      warnings: [],
      manufacturer: company,
      label: system || fileName,
      formatVersion: 0,
      models: [],
    };
  }
  return {
    ok: false,
    error: "Unrecognized file. Drop a .gll, or a Sphere Desk loudspeaker JSON.",
    warnings: [],
    manufacturer: "",
    label: fileName,
    formatVersion: 0,
    models: [],
  };
}

function reviveModel(raw: SpeakerModel): SpeakerModel {
  const model: SpeakerModel = {
    ...raw,
    origin: raw.origin === "gll" ? "gll" : "estimated",
    id: raw.id || `import:${Math.random().toString(36).slice(2, 8)}`,
    validation: { passed: false, checks: [] },
  };
  if (model.origin === "gll") model.validation = validateMeasured(model);
  else {
    model.validation = {
      passed: false,
      checks: [
        {
          id: "estimated",
          label: "Estimated or hand-entered polar",
          pass: true,
          detail: "Not claimed as a measured GLL.",
        },
      ],
    };
  }
  return model;
}
