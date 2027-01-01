import assert from "node:assert/strict";
import test from "node:test";
import { BUILTIN_MODELS } from "./catalog.ts";
import { computeCoverage, resolveGridStep } from "./engine.ts";
import type { PlacedSpeaker, RoomSettings } from "./types.ts";

const room: RoomSettings = {
  width: 20,
  depth: 20,
  grid: 1,
  listenerZ: 1.2,
  targetSpl: 75,
  minSnr: 10,
  noise: [55, 52, 48, 44],
  reflectionOrder: 0,
  diffraction: false,
  air: false,
};

function speaker(over: Partial<PlacedSpeaker> = {}): PlacedSpeaker {
  return {
    id: "s",
    tag: "S1",
    modelId: "builtin:b560",
    x: 5,
    y: 5,
    z: 1.2,
    azimuth: 0,
    tilt: 0,
    mount: "ceiling",
    tapWatts: 1,
    enabled: true,
    ...over,
  };
}

function band(result: ReturnType<typeof computeCoverage>, x: number, y: number, fi = 0) {
  const i = Math.floor(x / result.step);
  const j = Math.floor(y / result.step);
  const cell = j * result.nx + i;
  return result.bands[fi * result.nx * result.ny + cell];
}

test("on-axis 1 W / 1 m matches sensitivity and distance law", () => {
  const models = new Map(BUILTIN_MODELS.map((m) => [m.id, m]));
  const result = computeCoverage(room, [speaker({ x: 5.5, y: 5.5, azimuth: 0 })], [], models, 0);
  const one = band(result, 5.5, 6.5);
  const two = band(result, 5.5, 7.5);
  assert.ok(Math.abs(one - 90) < 0.4, `1 m was ${one}`);
  assert.ok(Math.abs(one - two - 6.02) < 0.4, `delta ${one - two}`);
});

test("doubling tap power adds 3 dB", () => {
  const models = new Map(BUILTIN_MODELS.map((m) => [m.id, m]));
  const quiet = computeCoverage(room, [speaker({ x: 5.5, y: 5.5, tapWatts: 1 })], [], models, 0);
  const loud = computeCoverage(room, [speaker({ x: 5.5, y: 5.5, tapWatts: 2 })], [], models, 0);
  const a = band(quiet, 5.5, 6.5);
  const b = band(loud, 5.5, 6.5);
  assert.ok(Math.abs(b - a - 3.01) < 0.05, `${b - a}`);
});

test("a blocking wall with diffraction lowers the shadow", () => {
  const models = new Map(BUILTIN_MODELS.map((m) => [m.id, m]));
  const open = { ...room, diffraction: true, reflectionOrder: 0 as const };
  const free = computeCoverage(
    open,
    [speaker({ x: 2, y: 5, azimuth: 90, tapWatts: 1 })],
    [],
    models,
    0,
  );
  const blocked = computeCoverage(
    open,
    [speaker({ x: 2, y: 5, azimuth: 90, tapWatts: 1 })],
    [
      {
        id: "w",
        name: "wall",
        points: [
          { x: 5, y: 2 },
          { x: 5, y: 8 },
        ],
        base: 0,
        height: 4,
        materialId: "concrete",
        bands: [
          { alpha: 0.02, rho: 0.01, tau: 0.000001 },
          { alpha: 0.02, rho: 0.01, tau: 0.000001 },
          { alpha: 0.02, rho: 0.01, tau: 0.000001 },
          { alpha: 0.02, rho: 0.01, tau: 0.000001 },
        ],
      },
    ],
    models,
    0,
  );
  const a = band(free, 8.1, 5.1);
  const b = band(blocked, 8.1, 5.1);
  assert.ok(a - b > 8, `free ${a} blocked ${b}`);
});

test("one reflection raises level above the direct field", () => {
  const models = new Map(BUILTIN_MODELS.map((m) => [m.id, m]));
  const direct = computeCoverage({ ...room, reflectionOrder: 0 }, [speaker({ x: 5, y: 5, azimuth: 0 })], [], models, 0);
  const withWall = computeCoverage(
    { ...room, reflectionOrder: 1 },
    [speaker({ x: 5, y: 5, azimuth: 0 })],
    [
      {
        id: "m",
        name: "side",
        points: [
          { x: 7, y: 4 },
          { x: 7, y: 12 },
        ],
        base: 0,
        height: 3,
        materialId: "concrete",
        bands: [
          { alpha: 0.05, rho: 0.9, tau: 0.02 },
          { alpha: 0.05, rho: 0.9, tau: 0.02 },
          { alpha: 0.05, rho: 0.9, tau: 0.02 },
          { alpha: 0.05, rho: 0.9, tau: 0.02 },
        ],
      },
    ],
    models,
    0,
  );
  const a = band(direct, 5.1, 9.1);
  const b = band(withWall, 5.1, 9.1);
  assert.ok(b > a + 0.4, `direct ${a} reflected ${b}`);
});

test("high grid stays finer than medium on a large room", () => {
  const high = resolveGridStep(240, 180, 0.2);
  const medium = resolveGridStep(240, 180, 0.5);
  const fast = resolveGridStep(240, 180, 1);
  assert.ok(high < medium * 0.9, `high ${high} medium ${medium}`);
  assert.ok(medium < fast * 0.9, `medium ${medium} fast ${fast}`);
  assert.equal(resolveGridStep(30, 16, 0.2), 0.2);
  assert.equal(resolveGridStep(30, 16, 0.5), 0.5);
});
