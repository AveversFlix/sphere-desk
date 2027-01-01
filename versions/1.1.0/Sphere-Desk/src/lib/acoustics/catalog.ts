import type { BandMaterial, SpeakerModel, ValidationReport } from "@/lib/acoustics/types";

export interface MaterialPreset {
  id: string;
  name: string;
  note: string;
  bands: [BandMaterial, BandMaterial, BandMaterial, BandMaterial];
}

/** Force α + ρ + τ = 1 while keeping the edited coefficient. The other two keep their ratio. */
export function lockEnergy(current: BandMaterial, edited: keyof BandMaterial, value: number): BandMaterial {
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const keys = ["alpha", "rho", "tau"] as const;
  const others = keys.filter((key) => key !== edited);
  const rest = 1 - v;
  const sumOthers = others.reduce((sum, key) => sum + Math.max(0, current[key]), 0);
  const next: BandMaterial = { alpha: 0, rho: 0, tau: 0 };
  next[edited] = v;
  if (sumOthers <= 1e-9) {
    next[others[0]] = rest;
    next[others[1]] = 0;
  } else {
    for (const key of others) next[key] = (Math.max(0, current[key]) / sumOthers) * rest;
  }
  return next;
}

function band(alpha: number, rho: number, tau: number): BandMaterial {
  return lockEnergy({ alpha, rho, tau }, "alpha", alpha);
}

export const MATERIALS: MaterialPreset[] = [
  {
    id: "metal",
    name: "Metal",
    note: "Sheet metal. Nearly all energy reflects. Absorption and transmission stay small, and the three coefficients always sum to 1.",
    bands: [band(0.02, 0.97, 0.01), band(0.015, 0.975, 0.01), band(0.012, 0.98, 0.008), band(0.01, 0.984, 0.006)],
  },
  {
    id: "gypsum",
    name: "Gypsum board",
    note: "Light partition. Reflects strongly, transmits a little.",
    bands: [band(0.05, 0.91, 0.04), band(0.07, 0.9, 0.03), band(0.09, 0.88, 0.03), band(0.1, 0.88, 0.02)],
  },
  {
    id: "concrete",
    name: "Concrete / masonry",
    note: "Heavy wall. Almost no transmission.",
    bands: [band(0.02, 0.975, 0.005), band(0.02, 0.976, 0.004), band(0.03, 0.967, 0.003), band(0.04, 0.958, 0.002)],
  },
  {
    id: "glass",
    name: "Glass",
    note: "Hard reflection, modest transmission.",
    bands: [band(0.04, 0.91, 0.05), band(0.03, 0.91, 0.06), band(0.02, 0.9, 0.08), band(0.02, 0.88, 0.1)],
  },
  {
    id: "curtain",
    name: "Curtain / fabric",
    note: "Absorption rises with frequency. Weak mirror.",
    bands: [band(0.15, 0.6, 0.25), band(0.35, 0.45, 0.2), band(0.55, 0.3, 0.15), band(0.7, 0.18, 0.12)],
  },
  {
    id: "panel",
    name: "Acoustic panel",
    note: "Porous absorber on a hard backing.",
    bands: [band(0.45, 0.5, 0.05), band(0.7, 0.26, 0.04), band(0.85, 0.12, 0.03), band(0.9, 0.08, 0.02)],
  },
  {
    id: "grille",
    name: "Open grille",
    note: "Mostly transparent. Small reflection.",
    bands: [band(0.05, 0.1, 0.85), band(0.05, 0.08, 0.87), band(0.06, 0.07, 0.87), band(0.08, 0.06, 0.86)],
  },
];

export const DEFAULT_MATERIAL_ID = "metal";

export function materialById(id: string): MaterialPreset {
  return MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
}

/** Symmetric lobe. total6 is the included −6 dB angle. Rear is a floor, so 180° is never a hole. */
export function lobe(total6: number, rearDb: number): number[] {
  const half = Math.max(8, total6 / 2);
  const out = new Array<number>(360);
  for (let a = 0; a < 360; a++) {
    const d = a <= 180 ? a : 360 - a;
    let level = -6 * (d / half) ** 2;
    if (level < rearDb) level = rearDb;
    out[a] = level;
  }
  out[0] = 0;
  return out;
}

function estimatedReport(notes: string): ValidationReport {
  return {
    passed: false,
    checks: [
      {
        id: "estimated",
        label: "Estimated catalog polar",
        pass: true,
        detail: notes,
      },
    ],
  };
}

function model(partial: Omit<SpeakerModel, "validation" | "rearMeasured" | "balloon">): SpeakerModel {
  return {
    ...partial,
    reference: { ...partial.reference, basis: partial.reference.basis ?? "balloon" },
    balloon: null,
    rearMeasured: true,
    validation: estimatedReport(partial.notes),
  };
}

const emptyOnAxis: [number, number, number, number] = [0, 0, 0, 0];

/**
 * Sample library.
 * Sensitivities, powers and the 1 kHz / 4 kHz dispersion figures for B-560(T)
 * and PROB-560(T) follow published DNH datasheets. The polar *shape*, the
 * 2 kHz and 8 kHz beamwidths, and the rear shelf are estimates so every
 * direction has a value. They are not manufacturer GLL balloons.
 */
export const BUILTIN_MODELS: SpeakerModel[] = [
  model({
    id: "builtin:b560",
    manufacturer: "DNH",
    name: "B-560(T)",
    kind: "ceiling",
    origin: "estimated",
    notes: "5″ ceiling, catalog 90 dB @ 1 W/1 m, 6 W, dispersion 160°/55° at 1/4 kHz. Full-sphere polar is estimated, including rear radiation off the baffle.",
    sensitivity: [90, 91, 90, 86],
    reference: { voltage: 2.828, distanceM: 1, impedance: 8, gainDb: 0, parsed: false, onAxisDb: emptyOnAxis },
    horizontal: [lobe(160, -16), lobe(100, -18), lobe(55, -20), lobe(40, -22)],
    vertical: [lobe(160, -16), lobe(100, -18), lobe(55, -20), lobe(40, -22)],
    taps: [
      { label: "6 W", watts: 6, voltage: 100 },
      { label: "3 W", watts: 3, voltage: 100 },
      { label: "1.5 W", watts: 1.5, voltage: 100 },
      { label: "0.75 W", watts: 0.75, voltage: 100 },
    ],
    bandwidth: [150, 20000],
  }),
  model({
    id: "builtin:prob560",
    manufacturer: "DNH",
    name: "PROB-560(T)",
    kind: "ceiling",
    origin: "estimated",
    notes: "High-power ceiling. Catalog 88 dB @ 1 W/1 m, 30 W, dispersion 170°/60° at 1/4 kHz. Taps match the published 100 V secondary. Polar shape and rear shelf are estimated.",
    sensitivity: [88, 89, 88, 84],
    reference: { voltage: 2.828, distanceM: 1, impedance: 8, gainDb: 0, parsed: false, onAxisDb: emptyOnAxis },
    horizontal: [lobe(170, -15), lobe(110, -17), lobe(60, -20), lobe(42, -22)],
    vertical: [lobe(170, -15), lobe(110, -17), lobe(60, -20), lobe(42, -22)],
    taps: [
      { label: "30 W", watts: 30, voltage: 100 },
      { label: "20 W", watts: 20, voltage: 100 },
      { label: "15 W", watts: 15, voltage: 100 },
      { label: "7.5 W", watts: 7.5, voltage: 100 },
      { label: "3.5 W", watts: 3.5, voltage: 100 },
      { label: "2 W", watts: 2, voltage: 100 },
    ],
    bandwidth: [60, 20000],
  }),
  model({
    id: "builtin:hep10",
    manufacturer: "DNH",
    name: "HEP-10(T)",
    kind: "horn",
    origin: "estimated",
    notes: "Re-entrant horn. Catalog lists 10 W and about 106 dB. Beamwidths below are estimates (the sheet used here does not publish a full polar). Rear radiation is a low shelf, not a hole.",
    sensitivity: [106, 105, 103, 99],
    reference: { voltage: 2.828, distanceM: 1, impedance: 8, gainDb: 0, parsed: false, onAxisDb: emptyOnAxis },
    horizontal: [lobe(110, -24), lobe(85, -26), lobe(60, -28), lobe(45, -30)],
    vertical: [lobe(90, -24), lobe(65, -26), lobe(42, -28), lobe(32, -30)],
    taps: [
      { label: "10 W", watts: 10, voltage: 100 },
      { label: "5 W", watts: 5, voltage: 100 },
      { label: "2.5 W", watts: 2.5, voltage: 100 },
      { label: "1.25 W", watts: 1.25, voltage: 100 },
    ],
    bandwidth: [400, 7000],
  }),
  model({
    id: "builtin:cabinet",
    manufacturer: "Estimate",
    name: "Wall cabinet 10 W",
    kind: "cabinet",
    origin: "estimated",
    notes: "Generic voice-alarm cabinet so the sample plan has a wall box with front and rear radiation. Not a specific measured model — replace it with a GLL.",
    sensitivity: [93, 94, 94, 90],
    reference: { voltage: 2.828, distanceM: 1, impedance: 8, gainDb: 0, parsed: false, onAxisDb: emptyOnAxis },
    horizontal: [lobe(140, -12), lobe(110, -14), lobe(80, -16), lobe(55, -18)],
    vertical: [lobe(110, -12), lobe(85, -14), lobe(60, -16), lobe(45, -18)],
    taps: [
      { label: "10 W", watts: 10, voltage: 100 },
      { label: "5 W", watts: 5, voltage: 100 },
      { label: "2.5 W", watts: 2.5, voltage: 100 },
      { label: "1.25 W", watts: 1.25, voltage: 100 },
    ],
    bandwidth: [120, 18000],
  }),
];

export function builtinById(id: string): SpeakerModel | undefined {
  return BUILTIN_MODELS.find((m) => m.id === id);
}
