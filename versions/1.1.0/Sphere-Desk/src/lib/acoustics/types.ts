export const FREQS = [1000, 2000, 4000, 8000] as const;
export type FreqIndex = 0 | 1 | 2 | 3;
export const FREQ_LABELS = ["1 kHz", "2 kHz", "4 kHz", "8 kHz"] as const;

/** Approximate ISO 9613-1 absorption, dB/m, 20 °C, 50 % RH, 101.325 kPa. */
export const AIR_DB_PER_M: readonly [number, number, number, number] = [
  0.0046, 0.0096, 0.029, 0.104,
];

export interface BandMaterial {
  alpha: number;
  rho: number;
  tau: number;
}

export interface CheckResult {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface ValidationReport {
  passed: boolean;
  checks: CheckResult[];
}

export interface BalloonGrid {
  meridianStep: number;
  parallelStep: number;
  /** Relative dB, [freq][meridian][parallel]. Parallel 0 is on axis, parallel 180 is rear. */
  levels: number[][][];
}

export interface SpeakerModel {
  id: string;
  manufacturer: string;
  name: string;
  kind: "ceiling" | "horn" | "cabinet" | "other";
  origin: "estimated" | "gll";
  notes: string;
  /** dB SPL at 1 W / 1 m, on axis, at 1, 2, 4, 8 kHz. */
  sensitivity: [number, number, number, number];
  reference: {
    voltage: number;
    distanceM: number;
    impedance: number;
    gainDb: number;
    /** True only when voltage, distance and impedance were read from the file. */
    parsed: boolean;
    /**
     * file = those three were in the GLL.
     * balloon = sensitivity is the calibrated 0° magnitude. GLL does not store sensitivity as its own field.
     */
    basis?: "file" | "balloon";
    onAxisDb: [number, number, number, number];
  };
  /** Relative dB, 360 samples. Index = degrees. 0 = on axis, 90 = right or up, 180 = rear. */
  horizontal: [number[], number[], number[], number[]];
  vertical: [number[], number[], number[], number[]];
  balloon: BalloonGrid | null;
  /** True when a parallel at or beyond 150° was present in the file, not invented. */
  rearMeasured: boolean;
  taps: { label: string; watts: number; voltage: number }[];
  bandwidth: [number, number];
  validation: ValidationReport;
}

export type Mount = "ceiling" | "wall";

export interface PlacedSpeaker {
  id: string;
  tag: string;
  modelId: string;
  x: number;
  y: number;
  z: number;
  /** Degrees. 0 aims +Y (up the plan), clockwise. */
  azimuth: number;
  /** Degrees. 0 is horizontal, negative aims down. */
  tilt: number;
  /** How the loudspeaker is drawn and labelled. Ceiling is a down-firing can; wall is a directional box. */
  mount: Mount;
  tapWatts: number;
  enabled: boolean;
}

export interface Barrier {
  id: string;
  name: string;
  points: { x: number; y: number }[];
  base: number;
  height: number;
  materialId: string;
  bands: [BandMaterial, BandMaterial, BandMaterial, BandMaterial];
}

/** A fixed listening sample. The report reads SPL and SNR here. */
export interface AimPoint {
  id: string;
  name: string;
  x: number;
  y: number;
}

export type MapMode = "spl" | "snr" | "pass";
export type FreqMode = "speech" | FreqIndex;
export type PlanTool = "select" | "aim" | "pin" | "barrier" | "scale";
export type ColorSchemeId = "glacier" | "ember" | "thermal" | "signal" | "ocean" | "dusk" | "magma" | "custom";

/** Upper edge of a colour step. A cell at or below this value uses this colour. The top step also covers everything louder. */
export interface ColorStop {
  value: number;
  color: string;
}

export interface ColorScale {
  scheme: ColorSchemeId;
  spl: ColorStop[];
  snr: ColorStop[];
}

export interface PlanBackground {
  name: string;
  dataUrl: string;
  opacity: number;
  /** World metres of the image's lower-left corner. */
  x: number;
  y: number;
  widthM: number;
  heightM: number;
}

export interface RoomSettings {
  width: number;
  depth: number;
  grid: number;
  listenerZ: number;
  targetSpl: number;
  minSnr: number;
  noise: [number, number, number, number];
  reflectionOrder: 0 | 1 | 2;
  diffraction: boolean;
  air: boolean;
}

export interface ProjectFile {
  format: "sphere-desk.project.v1";
  name: string;
  room: RoomSettings;
  speakers: PlacedSpeaker[];
  barriers: Barrier[];
  library: SpeakerModel[];
  mapMode: MapMode;
  freqMode: FreqMode;
  aimPoints?: AimPoint[];
  showLabels?: boolean;
  showContours?: boolean;
  showRuler?: boolean;
  colorScale?: ColorScale;
  background?: PlanBackground | null;
}
