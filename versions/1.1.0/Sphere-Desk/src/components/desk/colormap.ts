import type { CoverageResult } from "@/lib/acoustics/engine";
import type { ColorScale, ColorSchemeId, ColorStop, MapMode } from "@/lib/acoustics/types";

const GLACIER_SPL: ColorStop[] = [
  { value: 60, color: "#b9cfe6" },
  { value: 70, color: "#9bb6d6" },
  { value: 78, color: "#7c9bc4" },
  { value: 86, color: "#5d82b4" },
  { value: 94, color: "#4663ac" },
  { value: 102, color: "#35508f" },
  { value: 110, color: "#243e72" },
  { value: 120, color: "#1a2b4a" },
];

const GLACIER_SNR: ColorStop[] = [
  { value: -6, color: "#b9cfe6" },
  { value: 0, color: "#9bb6d6" },
  { value: 6, color: "#7c9bc4" },
  { value: 10, color: "#5d82b4" },
  { value: 15, color: "#4663ac" },
  { value: 20, color: "#35508f" },
  { value: 28, color: "#1a2b4a" },
];

const EMBER_SPL: ColorStop[] = [
  { value: 60, color: "#1c3d4a" },
  { value: 70, color: "#0e7490" },
  { value: 78, color: "#0f766e" },
  { value: 86, color: "#4d7c0f" },
  { value: 94, color: "#ca8a04" },
  { value: 102, color: "#c2410c" },
  { value: 112, color: "#7f1d1d" },
];

const EMBER_SNR: ColorStop[] = [
  { value: -6, color: "#4a1d1d" },
  { value: 0, color: "#9a3412" },
  { value: 6, color: "#c2410c" },
  { value: 10, color: "#ca8a04" },
  { value: 15, color: "#4d7c0f" },
  { value: 20, color: "#0f766e" },
  { value: 28, color: "#155e75" },
];

const THERMAL_SPL: ColorStop[] = [
  { value: 60, color: "#0f2942" },
  { value: 70, color: "#1d4e89" },
  { value: 78, color: "#0369a1" },
  { value: 86, color: "#0f766e" },
  { value: 94, color: "#65a30d" },
  { value: 102, color: "#d97706" },
  { value: 112, color: "#b91c1c" },
];

const THERMAL_SNR: ColorStop[] = [
  { value: -6, color: "#0f2942" },
  { value: 0, color: "#1d4e89" },
  { value: 6, color: "#0369a1" },
  { value: 12, color: "#0f766e" },
  { value: 16, color: "#65a30d" },
  { value: 22, color: "#d97706" },
  { value: 28, color: "#b91c1c" },
];

const SIGNAL_SPL: ColorStop[] = [
  { value: 62, color: "#7f1d1d" },
  { value: 70, color: "#c2410c" },
  { value: 78, color: "#ca8a04" },
  { value: 85, color: "#65a30d" },
  { value: 92, color: "#3f6212" },
  { value: 100, color: "#14532d" },
  { value: 108, color: "#052e16" },
];

const SIGNAL_SNR: ColorStop[] = [
  { value: -3, color: "#7f1d1d" },
  { value: 3, color: "#c2410c" },
  { value: 8, color: "#ca8a04" },
  { value: 12, color: "#65a30d" },
  { value: 16, color: "#3f6212" },
  { value: 22, color: "#14532d" },
  { value: 28, color: "#052e16" },
];

const OCEAN_SPL: ColorStop[] = [
  { value: 60, color: "#082f49" },
  { value: 70, color: "#0c4a6e" },
  { value: 78, color: "#0369a1" },
  { value: 86, color: "#0284c7" },
  { value: 94, color: "#0d9488" },
  { value: 102, color: "#0f766e" },
  { value: 112, color: "#134e4a" },
];

const OCEAN_SNR: ColorStop[] = [
  { value: -6, color: "#082f49" },
  { value: 0, color: "#0c4a6e" },
  { value: 6, color: "#0369a1" },
  { value: 10, color: "#0284c7" },
  { value: 15, color: "#0d9488" },
  { value: 20, color: "#0f766e" },
  { value: 28, color: "#134e4a" },
];

const DUSK_SPL: ColorStop[] = [
  { value: 60, color: "#2e1065" },
  { value: 70, color: "#5b21b6" },
  { value: 78, color: "#7c3aed" },
  { value: 86, color: "#a21caf" },
  { value: 94, color: "#be185d" },
  { value: 102, color: "#c2410c" },
  { value: 112, color: "#7f1d1d" },
];

const DUSK_SNR: ColorStop[] = [
  { value: -6, color: "#2e1065" },
  { value: 0, color: "#5b21b6" },
  { value: 6, color: "#7c3aed" },
  { value: 10, color: "#a21caf" },
  { value: 15, color: "#be185d" },
  { value: 20, color: "#c2410c" },
  { value: 28, color: "#7f1d1d" },
];

const MAGMA_SPL: ColorStop[] = [
  { value: 60, color: "#3b0764" },
  { value: 70, color: "#6b21a8" },
  { value: 78, color: "#9d174d" },
  { value: 86, color: "#b91c1c" },
  { value: 94, color: "#c2410c" },
  { value: 102, color: "#d97706" },
  { value: 112, color: "#a16207" },
];

const MAGMA_SNR: ColorStop[] = [
  { value: -6, color: "#3b0764" },
  { value: 0, color: "#6b21a8" },
  { value: 6, color: "#9d174d" },
  { value: 10, color: "#b91c1c" },
  { value: 15, color: "#c2410c" },
  { value: 20, color: "#d97706" },
  { value: 28, color: "#a16207" },
];

const SCHEMES: Record<Exclude<ColorSchemeId, "custom">, { spl: ColorStop[]; snr: ColorStop[] }> = {
  glacier: { spl: GLACIER_SPL, snr: GLACIER_SNR },
  ember: { spl: EMBER_SPL, snr: EMBER_SNR },
  thermal: { spl: THERMAL_SPL, snr: THERMAL_SNR },
  signal: { spl: SIGNAL_SPL, snr: SIGNAL_SNR },
  ocean: { spl: OCEAN_SPL, snr: OCEAN_SNR },
  dusk: { spl: DUSK_SPL, snr: DUSK_SNR },
  magma: { spl: MAGMA_SPL, snr: MAGMA_SNR },
};

export const COLOR_SCHEMES: { id: Exclude<ColorSchemeId, "custom">; name: string }[] = [
  { id: "glacier", name: "Glacier" },
  { id: "ember", name: "Ember" },
  { id: "thermal", name: "Thermal" },
  { id: "signal", name: "Signal" },
  { id: "ocean", name: "Ocean" },
  { id: "dusk", name: "Dusk" },
  { id: "magma", name: "Magma" },
];

export const SCHEME_IDS = new Set<string>([...COLOR_SCHEMES.map((scheme) => scheme.id), "custom"]);

function cloneStops(stops: ColorStop[]): ColorStop[] {
  return stops.map((stop) => ({ ...stop }));
}

export function schemeScale(scheme: Exclude<ColorSchemeId, "custom">): ColorScale {
  const picked = SCHEMES[scheme] ?? SCHEMES.glacier;
  return { scheme, spl: cloneStops(picked.spl), snr: cloneStops(picked.snr) };
}

export function defaultColorScale(): ColorScale {
  return schemeScale("glacier");
}

export function activeStops(mode: MapMode, scale: ColorScale): ColorStop[] {
  const raw = mode === "snr" ? scale.snr : scale.spl;
  return raw.filter((stop) => Number.isFinite(stop.value) && /^#[0-9a-fA-F]{6}$/.test(stop.color)).sort((a, b) => a.value - b.value);
}

function parseHex(hex: string): [number, number, number] {
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function legendGradient(mode: MapMode, scale: ColorScale): string {
  if (mode === "pass") return "linear-gradient(90deg, #b44730 0 50%, #1f7a6a 50% 100%)";
  const stops = activeStops(mode, scale);
  if (!stops.length) return "#4663ac";
  const n = stops.length;
  return `linear-gradient(90deg, ${stops
    .map((stop, index) => {
      const a = (index / n) * 100;
      const b = ((index + 1) / n) * 100;
      return `${stop.color} ${a}% ${b}%`;
    })
    .join(", ")})`;
}

export function paintBar(node: HTMLElement | null, background: string): void {
  if (node) node.style.background = background;
}

export function legendCaption(mode: MapMode, scale: ColorScale): { lo: string; hi: string } {
  if (mode === "pass") return { lo: "Fail", hi: "Pass" };
  const stops = activeStops(mode, scale);
  if (!stops.length) return { lo: "—", hi: "—" };
  const unit = mode === "snr" ? "dB SNR" : "dB";
  return {
    lo: `≤ ${stops[0].value} ${unit}`,
    hi: stops.length > 1 ? `> ${stops[stops.length - 2].value} ${unit}` : `${stops[0].value} ${unit}`,
  };
}

function colorIndex(mode: MapMode, value: number, stops: ColorStop[]): number {
  if (mode === "pass") return value ? 1 : 0;
  if (!Number.isFinite(value) || value < -80) return -1;
  for (let i = 0; i < stops.length; i++) {
    if (value <= stops[i].value + 1e-6) return i;
  }
  return Math.max(0, stops.length - 1);
}

function colorize(mode: MapMode, value: number, scale: ColorScale): [number, number, number, number] {
  if (mode === "pass") return value ? [31, 122, 106, 210] : [180, 71, 48, 190];
  if (!Number.isFinite(value) || value < -80) return [0, 0, 0, 0];
  const stops = activeStops(mode, scale);
  if (!stops.length) return [70, 99, 172, 180];
  const index = colorIndex(mode, value, stops);
  const [r, g, b] = parseHex(stops[Math.max(0, index)].color);
  return [r, g, b, mode === "snr" ? 200 : 210];
}

/** Palette navy, not black. Drawn only on the boundary between two colour steps. */
const CONTOUR: [number, number, number] = [30, 58, 110];

function stampContours(data: Uint8ClampedArray, nx: number, ny: number, indexes: Int16Array) {
  const mark = (p: number) => {
    data[p] = CONTOUR[0];
    data[p + 1] = CONTOUR[1];
    data[p + 2] = CONTOUR[2];
    data[p + 3] = 230;
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const here = indexes[j * nx + i];
      if (here < 0) continue;
      const right = i + 1 < nx ? indexes[j * nx + i + 1] : here;
      const down = j + 1 < ny ? indexes[(j + 1) * nx + i] : here;
      if (right !== here || down !== here) mark((j * nx + i) * 4);
    }
  }
}

/** Coverage grid as a canvas. Row 0 is the far edge of the room (world +Y). */
export function heatCanvas(result: CoverageResult, mode: MapMode, scale: ColorScale, contours = false): HTMLCanvasElement {
  const { nx, ny } = result;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, nx);
  canvas.height = Math.max(1, ny);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const img = ctx.createImageData(nx, ny);
  const data = img.data;
  const stops = activeStops(mode, scale);
  const indexes = new Int16Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const src = (ny - 1 - j) * nx;
    for (let i = 0; i < nx; i++) {
      const cell = src + i;
      const value = mode === "snr" ? result.snr[cell] : mode === "pass" ? result.pass[cell] : result.spl[cell];
      const [r, g, b, a] = colorize(mode, value, scale);
      const p = (j * nx + i) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
      indexes[j * nx + i] = colorIndex(mode, value, stops);
    }
  }
  if (contours) stampContours(data, nx, ny, indexes);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Tiny PNG of the coverage grid. Kept for callers that still need a data URL. */
export function heatmapDataUrl(result: CoverageResult, mode: MapMode, scale: ColorScale, contours = false): string {
  try {
    return heatCanvas(result, mode, scale, contours).toDataURL("image/png");
  } catch {
    return "";
  }
}
