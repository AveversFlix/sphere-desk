import { create } from "zustand";
import { reportBlocked } from "@/lib/coverage/security-bridge";
import { BUILTIN_MODELS, DEFAULT_MATERIAL_ID, lockEnergy, materialById } from "@/lib/acoustics/catalog";
import { defaultColorScale, SCHEME_IDS } from "@/components/desk/colormap";
import type {
  AimPoint,
  BandMaterial,
  Barrier,
  ColorScale,
  ColorStop,
  FreqMode,
  MapMode,
  Mount,
  PlacedSpeaker,
  PlanBackground,
  PlanTool,
  ProjectFile,
  RoomSettings,
  SpeakerModel,
} from "@/lib/acoustics/types";

const STORAGE_KEY = "sphere-desk.project.v1";

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function defaultRoom(): RoomSettings {
  return {
    width: 30,
    depth: 16,
    grid: 0.5,
    listenerZ: 1.2,
    targetSpl: 75,
    minSnr: 10,
    noise: [55, 52, 48, 44],
    reflectionOrder: 1,
    diffraction: true,
    air: true,
  };
}

function defaultSpeakers(): PlacedSpeaker[] {
  return [
    { id: "s1", tag: "S1", modelId: "builtin:b560", x: 8, y: 8, z: 3.2, azimuth: 0, tilt: -90, mount: "ceiling", tapWatts: 6, enabled: true },
    { id: "s2", tag: "S2", modelId: "builtin:prob560", x: 18, y: 7, z: 3.4, azimuth: 0, tilt: -90, mount: "ceiling", tapWatts: 7.5, enabled: true },
    { id: "s3", tag: "S3", modelId: "builtin:hep10", x: 1.6, y: 3.6, z: 2.8, azimuth: 74, tilt: -12, mount: "wall", tapWatts: 5, enabled: true },
    { id: "s4", tag: "S4", modelId: "builtin:cabinet", x: 27.2, y: 13, z: 2.4, azimuth: 220, tilt: -8, mount: "wall", tapWatts: 10, enabled: true },
  ];
}

function defaultAims(): AimPoint[] {
  return [{ id: "a1", name: "A1", x: 15, y: 8 }];
}

function defaultBarriers(): Barrier[] {
  const gypsum = materialById("gypsum");
  const curtain = materialById("curtain");
  return [
    {
      id: "b1",
      name: "Partition",
      points: [
        { x: 13.5, y: 1.2 },
        { x: 13.5, y: 9 },
      ],
      base: 0,
      height: 2.4,
      materialId: gypsum.id,
      bands: gypsum.bands.map((b) => ({ ...b })) as Barrier["bands"],
    },
    {
      id: "b2",
      name: "Curtain",
      points: [
        { x: 20, y: 14.4 },
        { x: 28.5, y: 14.4 },
      ],
      base: 0,
      height: 2.6,
      materialId: curtain.id,
      bands: curtain.bands.map((b) => ({ ...b })) as Barrier["bands"],
    },
  ];
}

export interface DeskState {
  name: string;
  room: RoomSettings;
  speakers: PlacedSpeaker[];
  barriers: Barrier[];
  aimPoints: AimPoint[];
  library: SpeakerModel[];
  mapMode: MapMode;
  freqMode: FreqMode;
  tool: PlanTool;
  showLabels: boolean;
  showContours: boolean;
  showRuler: boolean;
  colorScale: ColorScale;
  background: PlanBackground | null;
  scaleA: { x: number; y: number } | null;
  scaleB: { x: number; y: number } | null;
  selectedId: string | null;
  selectedKind: "speaker" | "barrier" | "aim";
  draft: { x: number; y: number }[];
  patchRoom: (patch: Partial<RoomSettings>) => void;
  setName: (name: string) => void;
  setMapMode: (mode: MapMode) => void;
  setFreqMode: (mode: FreqMode) => void;
  setTool: (tool: PlanTool) => void;
  setShowLabels: (show: boolean) => void;
  setShowContours: (show: boolean) => void;
  setShowRuler: (show: boolean) => void;
  setColorScale: (scale: ColorScale) => void;
  setBackground: (background: PlanBackground | null) => void;
  setScalePoint: (which: "a" | "b", point: { x: number; y: number } | null) => void;
  select: (id: string | null, kind?: "speaker" | "barrier" | "aim") => void;
  updateSpeaker: (id: string, patch: Partial<PlacedSpeaker>) => void;
  moveSpeaker: (id: string, x: number, y: number) => void;
  aimSpeaker: (id: string, azimuth: number) => void;
  addSpeaker: (modelId: string) => void;
  copySpeaker: (id: string) => void;
  removeSpeaker: (id: string) => void;
  updateBarrier: (id: string, patch: Partial<Barrier>) => void;
  removeBarrier: (id: string) => void;
  addAimPoint: (x: number, y: number) => void;
  moveAimPoint: (id: string, x: number, y: number) => void;
  updateAimPoint: (id: string, patch: Partial<AimPoint>) => void;
  removeAimPoint: (id: string) => void;
  addDraftPoint: (x: number, y: number) => void;
  finishDraft: () => void;
  cancelDraft: () => void;
  addModels: (models: SpeakerModel[]) => void;
  removeModel: (id: string) => void;
  loadProject: (file: ProjectFile) => void;
  resetProject: () => void;
  undo: () => void;
  redo: () => void;
  beginGesture: () => void;
  endGesture: () => void;
  pastCount: number;
  futureCount: number;
  snapshot: () => ProjectFile;
}

function fresh(): Pick<
  DeskState,
  | "name"
  | "room"
  | "speakers"
  | "barriers"
  | "aimPoints"
  | "library"
  | "mapMode"
  | "freqMode"
  | "tool"
  | "showLabels"
  | "showContours"
  | "showRuler"
  | "colorScale"
  | "background"
  | "scaleA"
  | "scaleB"
  | "selectedId"
  | "selectedKind"
  | "draft"
  | "pastCount"
  | "futureCount"
> {
  const speakers = defaultSpeakers();
  return {
    name: "Hall sample",
    room: defaultRoom(),
    speakers,
    barriers: defaultBarriers(),
    aimPoints: defaultAims(),
    library: [],
    mapMode: "spl",
    freqMode: "speech",
    tool: "select",
    showLabels: true,
    showContours: false,
    showRuler: true,
    colorScale: defaultColorScale(),
    background: null,
    scaleA: null,
    scaleB: null,
    selectedId: speakers[0]?.id ?? null,
    selectedKind: "speaker",
    draft: [],
    pastCount: 0,
    futureCount: 0,
  };
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function readStoredProject(): ProjectFile | null {
  if (typeof window === "undefined") return null;
  try {
    const store = window.localStorage;
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectFile;
    if (!parsed || parsed.format !== "sphere-desk.project.v1") return null;
    return parsed;
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    if (name === "SyntaxError") return null;
    const message = error instanceof Error ? error.message : "";
    reportBlocked({
      what: "Saved project in localStorage",
      rule: "Storage policy: the browser blocked web storage.",
      detail: message ? `${name}: ${message}` : name,
    });
    return null;
  }
}

export function writeStoredProject(file: ProjectFile): "ok" | "quota" | "blocked" {
  if (typeof window === "undefined") return "blocked";
  try {
    const store = window.localStorage;
    store.setItem(STORAGE_KEY, JSON.stringify(file));
    return "ok";
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    const message = error instanceof Error ? error.message : "";
    if (name === "QuotaExceededError") {
      reportBlocked({
        what: "Saved project in localStorage",
        rule: "Storage is full (quota). This is not a security block. Free site data or use Save.",
        detail: message ? `${name}: ${message}` : name,
      });
      return "quota";
    }
    reportBlocked({
      what: "Saved project in localStorage",
      rule: "Storage policy: the browser blocked web storage.",
      detail: message ? `${name}: ${message}` : name,
    });
    return "blocked";
  }
}

function mountOf(raw: Partial<PlacedSpeaker>, fallback: Mount): Mount {
  if (raw.mount === "ceiling" || raw.mount === "wall") return raw.mount;
  if (typeof raw.tilt === "number" && raw.tilt <= -60) return "ceiling";
  return fallback;
}

function asStops(value: unknown, fallback: ColorStop[]): ColorStop[] {
  if (!Array.isArray(value) || value.length < 2) return fallback.map((stop) => ({ ...stop }));
  const stops = value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as { value?: unknown; color?: unknown };
      if (typeof row.value !== "number" || !Number.isFinite(row.value)) return null;
      if (typeof row.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(row.color)) return null;
      return { value: row.value, color: row.color };
    })
    .filter((stop): stop is ColorStop => !!stop);
  return stops.length >= 2 ? stops : fallback.map((stop) => ({ ...stop }));
}

function asPoint(raw: unknown): { x: number; y: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const point = raw as { x?: unknown; y?: unknown };
  if (typeof point.x !== "number" || !Number.isFinite(point.x)) return null;
  if (typeof point.y !== "number" || !Number.isFinite(point.y)) return null;
  return { x: clampRoom(point.x, -20, 320), y: clampRoom(point.y, -20, 320) };
}

function asBand(raw: unknown, fallback: BandMaterial): BandMaterial {
  const row = raw && typeof raw === "object" ? (raw as Partial<BandMaterial>) : {};
  const alpha = typeof row.alpha === "number" && Number.isFinite(row.alpha) ? row.alpha : fallback.alpha;
  const rho = typeof row.rho === "number" && Number.isFinite(row.rho) ? row.rho : fallback.rho;
  const tau = typeof row.tau === "number" && Number.isFinite(row.tau) ? row.tau : fallback.tau;
  return lockEnergy({ alpha, rho, tau }, "alpha", Math.min(1, Math.max(0, alpha)));
}

function asBarrier(raw: unknown, index: number): Barrier | null {
  if (!raw || typeof raw !== "object") return null;
  const barrier = raw as Partial<Barrier>;
  const points = Array.isArray(barrier.points) ? barrier.points.map(asPoint).filter((point): point is { x: number; y: number } => !!point) : [];
  if (points.length < 2) return null;
  const materialId =
    typeof barrier.materialId === "string" && barrier.materialId.trim() ? barrier.materialId.slice(0, 40) : DEFAULT_MATERIAL_ID;
  const preset = materialById(materialId);
  const bands = [0, 1, 2, 3].map((fi) => asBand(Array.isArray(barrier.bands) ? barrier.bands[fi] : null, preset.bands[fi])) as Barrier["bands"];
  return {
    id: typeof barrier.id === "string" && barrier.id ? barrier.id.slice(0, 40) : `b${index}`,
    name: typeof barrier.name === "string" && barrier.name.trim() ? barrier.name.slice(0, 40) : `Barrier ${index + 1}`,
    points,
    base: typeof barrier.base === "number" && Number.isFinite(barrier.base) ? Math.min(40, Math.max(0, barrier.base)) : 0,
    height: typeof barrier.height === "number" && Number.isFinite(barrier.height) ? Math.min(40, Math.max(0.05, barrier.height)) : 2.6,
    materialId,
    bands,
  };
}

function asAim(raw: unknown, index: number): AimPoint | null {
  if (!raw || typeof raw !== "object") return null;
  const pin = raw as Partial<AimPoint>;
  if (typeof pin.x !== "number" || !Number.isFinite(pin.x)) return null;
  if (typeof pin.y !== "number" || !Number.isFinite(pin.y)) return null;
  return {
    id: typeof pin.id === "string" && pin.id ? pin.id.slice(0, 40) : `a${index}`,
    name: typeof pin.name === "string" && pin.name.trim() ? pin.name.slice(0, 16) : `A${index + 1}`,
    x: clampRoom(pin.x, 0, 300),
    y: clampRoom(pin.y, 0, 300),
  };
}

function usableModel(model: unknown): model is SpeakerModel {
  if (!model || typeof model !== "object") return false;
  const row = model as SpeakerModel;
  if (typeof row.id !== "string" || row.id.length === 0) return false;
  if (!Array.isArray(row.sensitivity) || row.sensitivity.length !== 4) return false;
  if (!row.sensitivity.every((level) => typeof level === "number" && Number.isFinite(level))) return false;
  if (!Array.isArray(row.horizontal) || row.horizontal.length !== 4 || !Array.isArray(row.vertical) || row.vertical.length !== 4) return false;
  if (!Array.isArray(row.taps)) return false;
  if (row.balloon) {
    if (!Array.isArray(row.balloon.levels) || row.balloon.levels.length !== 4) return false;
  }
  return true;
}

function asSpeaker(raw: unknown, index: number): PlacedSpeaker | null {
  if (!raw || typeof raw !== "object") return null;
  const sp = raw as Partial<PlacedSpeaker>;
  if (typeof sp.x !== "number" || !Number.isFinite(sp.x)) return null;
  if (typeof sp.y !== "number" || !Number.isFinite(sp.y)) return null;
  return {
    id: typeof sp.id === "string" && sp.id ? sp.id.slice(0, 40) : `s${index}`,
    tag: typeof sp.tag === "string" && sp.tag.trim() ? sp.tag.slice(0, 12) : `S${index + 1}`,
    modelId: typeof sp.modelId === "string" ? sp.modelId.slice(0, 80) : "builtin:b560",
    x: clampRoom(sp.x, 0, 300),
    y: clampRoom(sp.y, 0, 300),
    z: typeof sp.z === "number" && Number.isFinite(sp.z) ? Math.min(40, Math.max(0, sp.z)) : 2.6,
    azimuth: typeof sp.azimuth === "number" && Number.isFinite(sp.azimuth) ? sp.azimuth : 0,
    tilt: typeof sp.tilt === "number" && Number.isFinite(sp.tilt) ? Math.min(45, Math.max(-90, sp.tilt)) : -10,
    mount: mountOf(sp, "wall"),
    tapWatts: typeof sp.tapWatts === "number" && Number.isFinite(sp.tapWatts) && sp.tapWatts > 0 ? Math.min(sp.tapWatts, 500) : 1,
    enabled: sp.enabled !== false,
  };
}

function applyFile(file: ProjectFile) {
  const base = fresh();
  const room = { ...base.room, ...(file.room ?? {}) };
  room.noise = [0, 1, 2, 3].map((fi) => {
    const value = file.room?.noise?.[fi];
    return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : base.room.noise[fi];
  }) as RoomSettings["noise"];
  room.reflectionOrder = file.room?.reflectionOrder === 0 || file.room?.reflectionOrder === 2 ? file.room.reflectionOrder : 1;
  room.width = clampRoom(asNumber(room.width, base.room.width), 4, 300);
  room.depth = clampRoom(asNumber(room.depth, base.room.depth), 4, 300);
  room.grid = snapGrid(asNumber(room.grid, base.room.grid));
  room.listenerZ = clampRoom(asNumber(room.listenerZ, base.room.listenerZ), 0, 20);
  room.targetSpl = clampRoom(asNumber(room.targetSpl, base.room.targetSpl), 40, 130);
  room.minSnr = clampRoom(asNumber(room.minSnr, base.room.minSnr), -20, 40);
  room.diffraction = file.room?.diffraction !== false;
  room.air = file.room?.air !== false;
  const speakers = Array.isArray(file.speakers)
    ? file.speakers.map((sp, index) => asSpeaker(sp, index)).filter((sp): sp is PlacedSpeaker => !!sp)
    : base.speakers;
  const scale = file.colorScale;
  const fallback = defaultColorScale();
  const colorScale: ColorScale = {
    scheme: scale?.scheme && SCHEME_IDS.has(scale.scheme) ? scale.scheme : "glacier",
    spl: asStops(scale?.spl, fallback.spl),
    snr: asStops(scale?.snr, fallback.snr),
  };
  const bg = file.background;
  const background =
    bg && typeof bg.dataUrl === "string" && bg.dataUrl.startsWith("data:image") && bg.widthM > 0 && bg.heightM > 0
      ? {
          name: typeof bg.name === "string" && bg.name.trim() ? bg.name.slice(0, 80) : "Plan",
          dataUrl: bg.dataUrl,
          opacity: typeof bg.opacity === "number" && Number.isFinite(bg.opacity) ? Math.min(1, Math.max(0.05, bg.opacity)) : 0.45,
          x: typeof bg.x === "number" && Number.isFinite(bg.x) ? bg.x : 0,
          y: typeof bg.y === "number" && Number.isFinite(bg.y) ? bg.y : 0,
          widthM: bg.widthM,
          heightM: bg.heightM,
        }
      : null;
  return {
    name: typeof file.name === "string" && file.name.trim() ? file.name.slice(0, 80) : base.name,
    room,
    speakers,
    barriers: Array.isArray(file.barriers)
      ? file.barriers.map((barrier, index) => asBarrier(barrier, index)).filter((barrier): barrier is Barrier => !!barrier)
      : base.barriers,
    aimPoints: Array.isArray(file.aimPoints)
      ? file.aimPoints.map((pin, index) => asAim(pin, index)).filter((pin): pin is AimPoint => !!pin)
      : [],
    library: Array.isArray(file.library) ? file.library.filter(usableModel) : [],
    mapMode: (file.mapMode === "snr" || file.mapMode === "pass" ? file.mapMode : "spl") as MapMode,
    freqMode: (file.freqMode === 0 || file.freqMode === 1 || file.freqMode === 2 || file.freqMode === 3 ? file.freqMode : "speech") as FreqMode,
    tool: "select" as const,
    showLabels: file.showLabels !== false,
    showContours: file.showContours === true,
    showRuler: file.showRuler !== false,
    colorScale,
    background,
    scaleA: null,
    scaleB: null,
    selectedId: speakers[0]?.id ?? null,
    selectedKind: "speaker" as const,
    draft: [],
  };
}

let past: ProjectFile[] = [];
let future: ProjectFile[] = [];
let historyLock = 0;

function projectOf(s: DeskState): ProjectFile {
  return {
    format: "sphere-desk.project.v1",
    name: s.name,
    room: s.room,
    speakers: s.speakers,
    barriers: s.barriers,
    library: s.library,
    mapMode: s.mapMode,
    freqMode: s.freqMode,
    aimPoints: s.aimPoints,
    showLabels: s.showLabels,
    showContours: s.showContours,
    showRuler: s.showRuler,
    colorScale: s.colorScale,
    background: s.background,
  };
}

function sameProject(a: ProjectFile, b: ProjectFile): boolean {
  return (
    a.name === b.name &&
    a.room === b.room &&
    a.speakers === b.speakers &&
    a.barriers === b.barriers &&
    a.aimPoints === b.aimPoints &&
    a.library === b.library &&
    a.colorScale === b.colorScale &&
    a.background === b.background &&
    a.showLabels === b.showLabels &&
    a.showContours === b.showContours &&
    a.showRuler === b.showRuler
  );
}

function counts() {
  return { pastCount: past.length, futureCount: future.length };
}

function pushPast(s: DeskState): { pastCount: number; futureCount: number } {
  if (historyLock > 0) return counts();
  past.push(projectOf(s));
  if (past.length > 50) past.shift();
  future = [];
  return counts();
}

function tracked(
  set: (fn: (s: DeskState) => Partial<DeskState>) => void,
  recipe: (s: DeskState) => Partial<DeskState> | DeskState,
) {
  set((s) => {
    const next = recipe(s);
    if (next === s) return {};
    return { ...pushPast(s), ...next };
  });
}

function nextTag(speakers: PlacedSpeaker[]): string {
  const used = new Set(speakers.map((sp) => sp.tag));
  let n = speakers.length + 1;
  while (used.has(`S${n}`)) n += 1;
  return `S${n}`;
}

export const useDesk = create<DeskState>((set, get) => ({
  ...fresh(),
  patchRoom: (patch) =>
    tracked(set, (s) => {
      const room = { ...s.room, ...patch };
      room.width = clampRoom(room.width, 4, 300);
      room.depth = clampRoom(room.depth, 4, 300);
      room.grid = snapGrid(room.grid);
      return { room };
    }),
  setName: (name) => tracked(set, () => ({ name })),
  setMapMode: (mapMode) => set({ mapMode }),
  setFreqMode: (freqMode) => set({ freqMode }),
  setTool: (tool) => set({ tool, draft: tool === "barrier" ? get().draft : [] }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setShowContours: (showContours) => set({ showContours }),
  setShowRuler: (showRuler) => set({ showRuler }),
  setColorScale: (colorScale) => tracked(set, () => ({ colorScale })),
  setBackground: (background) => tracked(set, () => ({ background })),
  setScalePoint: (which, point) => tracked(set, () => (which === "a" ? { scaleA: point } : { scaleB: point })),
  select: (selectedId, selectedKind = "speaker") => set({ selectedId, selectedKind }),
  updateSpeaker: (id, patch) =>
    tracked(set, (s) => ({
      speakers: s.speakers.map((sp) => (sp.id === id ? { ...sp, ...patch } : sp)),
    })),
  moveSpeaker: (id, x, y) =>
    tracked(set, (s) => ({
      speakers: s.speakers.map((sp) =>
        sp.id === id ? { ...sp, x: Math.round(x * 20) / 20, y: Math.round(y * 20) / 20 } : sp,
      ),
    })),
  aimSpeaker: (id, azimuth) =>
    tracked(set, (s) => ({
      speakers: s.speakers.map((sp) => {
        if (sp.id !== id) return sp;
        const wrapped = ((azimuth % 360) + 360) % 360;
        return { ...sp, azimuth: Math.round(wrapped * 10) / 10 };
      }),
    })),
  addSpeaker: (modelId) =>
    tracked(set, (s) => {
      const model = [...BUILTIN_MODELS, ...s.library].find((m) => m.id === modelId);
      const tag = nextTag(s.speakers);
      const ceiling = model?.kind === "ceiling";
      const sp: PlacedSpeaker = {
        id: uid(),
        tag,
        modelId,
        x: s.room.width / 2,
        y: s.room.depth / 2,
        z: ceiling ? 3.2 : 2.6,
        azimuth: ceiling ? 0 : 90,
        tilt: ceiling ? -90 : -10,
        mount: ceiling ? "ceiling" : "wall",
        tapWatts: model?.taps[0]?.watts ?? 6,
        enabled: true,
      };
      return { speakers: [...s.speakers, sp], selectedId: sp.id, selectedKind: "speaker", tool: "select" };
    }),
  copySpeaker: (id) =>
    tracked(set, (s) => {
      const src = s.speakers.find((sp) => sp.id === id);
      if (!src) return s;
      const copy: PlacedSpeaker = {
        ...src,
        id: uid(),
        tag: nextTag(s.speakers),
        x: clampRoom(src.x + 1.5, 0, s.room.width),
        y: clampRoom(src.y + 1.5, 0, s.room.depth),
      };
      return { speakers: [...s.speakers, copy], selectedId: copy.id, selectedKind: "speaker" };
    }),
  removeSpeaker: (id) =>
    tracked(set, (s) => ({
      speakers: s.speakers.filter((sp) => sp.id !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
    })),
  updateBarrier: (id, patch) =>
    tracked(set, (s) => ({
      barriers: s.barriers.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    })),
  removeBarrier: (id) =>
    tracked(set, (s) => ({
      barriers: s.barriers.filter((b) => b.id !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
    })),
  addAimPoint: (x, y) =>
    tracked(set, (s) => {
      const point: AimPoint = {
        id: uid(),
        name: `A${s.aimPoints.length + 1}`,
        x: Math.round(x * 20) / 20,
        y: Math.round(y * 20) / 20,
      };
      return { aimPoints: [...s.aimPoints, point], selectedId: point.id, selectedKind: "aim" };
    }),
  moveAimPoint: (id, x, y) =>
    tracked(set, (s) => ({
      aimPoints: s.aimPoints.map((p) =>
        p.id === id ? { ...p, x: Math.round(x * 20) / 20, y: Math.round(y * 20) / 20 } : p,
      ),
    })),
  updateAimPoint: (id, patch) =>
    tracked(set, (s) => ({
      aimPoints: s.aimPoints.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    })),
  removeAimPoint: (id) =>
    tracked(set, (s) => ({
      aimPoints: s.aimPoints.filter((p) => p.id !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
    })),
  addDraftPoint: (x, y) =>
    tracked(set, (s) => {
      const point = { x: Math.round(x * 20) / 20, y: Math.round(y * 20) / 20 };
      const last = s.draft[s.draft.length - 1];
      if (last && Math.hypot(last.x - point.x, last.y - point.y) < 0.15) return s;
      return { draft: [...s.draft, point] };
    }),
  finishDraft: () =>
    tracked(set, (s) => {
      if (s.draft.length < 2) return { draft: [] };
      const preset = materialById(DEFAULT_MATERIAL_ID);
      const barrier: Barrier = {
        id: uid(),
        name: `Barrier ${s.barriers.length + 1}`,
        points: s.draft.map((p) => ({ x: Math.round(p.x * 20) / 20, y: Math.round(p.y * 20) / 20 })),
        base: 0,
        height: 2.6,
        materialId: preset.id,
        bands: preset.bands.map((b) => ({ ...b })) as Barrier["bands"],
      };
      return {
        barriers: [...s.barriers, barrier],
        draft: [],
        tool: "select",
        selectedId: barrier.id,
        selectedKind: "barrier",
      };
    }),
  cancelDraft: () => tracked(set, (s) => (s.draft.length ? { draft: [], tool: "select" } : s)),
  addModels: (models) =>
    tracked(set, (s) => ({
      library: [...models, ...s.library.filter((m) => !models.some((n) => n.id === m.id))],
    })),
  removeModel: (id) => tracked(set, (s) => ({ library: s.library.filter((m) => m.id !== id) })),
  loadProject: (file) => tracked(set, () => applyFile(file)),
  resetProject: () => {
    past = [];
    future = [];
    historyLock = 0;
    set({ ...fresh(), ...counts() });
  },
  undo: () => {
    if (!past.length || historyLock) return;
    const prev = past.pop();
    if (!prev) return;
    future.push(projectOf(get()));
    set((s) => ({
      ...applyFile(prev),
      tool: s.tool,
      pastCount: past.length,
      futureCount: future.length,
    }));
  },
  redo: () => {
    if (!future.length || historyLock) return;
    const next = future.pop();
    if (!next) return;
    past.push(projectOf(get()));
    set((s) => ({
      ...applyFile(next),
      tool: s.tool,
      pastCount: past.length,
      futureCount: future.length,
    }));
  },
  beginGesture: () => {
    if (historyLock === 0) {
      past.push(projectOf(get()));
      if (past.length > 50) past.shift();
      future = [];
      set(counts());
    }
    historyLock += 1;
  },
  endGesture: () => {
    historyLock = Math.max(0, historyLock - 1);
    if (historyLock === 0 && past.length && sameProject(past[past.length - 1], projectOf(get()))) {
      past.pop();
      set(counts());
    }
  },
  snapshot: () => projectOf(get()),
}));


export function allModels(library: SpeakerModel[]): SpeakerModel[] {
  return [...BUILTIN_MODELS, ...library];
}

export function modelMap(library: SpeakerModel[]): Map<string, SpeakerModel> {
  return new Map(allModels(library).map((m) => [m.id, m]));
}

export function snapGrid(value: number): 0.2 | 0.5 | 1 {
  if (!Number.isFinite(value) || value <= 0.35) return 0.2;
  if (value <= 0.75) return 0.5;
  return 1;
}

export function clampRoom(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
