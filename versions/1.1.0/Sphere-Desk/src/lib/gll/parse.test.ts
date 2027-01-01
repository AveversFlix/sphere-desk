import assert from "node:assert/strict";
import test from "node:test";
import { readBitsFromBytes, signExtend } from "./bitcompression.ts";
import { buildValidationFixture } from "./fixture.ts";
import { parseGll, validateMeasured } from "./parse.ts";

test("bit reader matches the public gll-tools vectors", () => {
  const data = new Uint8Array([0xb4, 0x0f]);
  assert.equal(readBitsFromBytes(data, 0, 4), 4);
  assert.equal(readBitsFromBytes(data, 4, 4), 11);
  assert.equal(readBitsFromBytes(data, 4, 8), 0xfb);
  assert.equal(signExtend(0b1000, 4), -8);
  assert.equal(signExtend(1, 1), -1);
});

test("validation fixture clears every manufacturer gate", () => {
  const parsed = parseGll(buildValidationFixture());
  assert.equal(parsed.ok, true, parsed.error || parsed.warnings.join("; "));
  assert.equal(parsed.manufacturer, "Sphere Desk Fixture");
  assert.equal(parsed.models.length, 1);
  const model = parsed.models[0];
  assert.equal(model.validation.passed, true, JSON.stringify(model.validation.checks, null, 2));
  assert.ok(Math.abs(model.sensitivity[0] - 96) < 0.05);
  assert.ok(Math.abs(model.sensitivity[3] - 92) < 0.05);
  assert.ok(Math.abs(model.horizontal[0][90] - -4) < 0.2);
  assert.ok(Math.abs(model.horizontal[0][180] - -16) < 0.2);
  assert.ok(Math.abs(model.vertical[0][90] - -8) < 0.2);
  assert.ok(Math.abs(model.vertical[0][270] - -9) < 0.2);
  assert.deepEqual(
    model.taps.map((tap) => tap.watts),
    [10, 5, 2.5],
  );
  assert.equal(model.reference.parsed, true);
  assert.equal(model.rearMeasured, true);
});

test("sensitivity gate uses on-axis magnitude when voltage is absent", () => {
  const parsed = parseGll(buildValidationFixture());
  const model = parsed.models[0];
  model.reference = {
    ...model.reference,
    parsed: false,
    voltage: 0,
    impedance: 0,
    basis: "balloon",
  };
  const report = validateMeasured(model);
  const ref = report.checks.find((check) => check.id === "reference");
  assert.equal(ref?.pass, true);
  assert.match(ref?.detail ?? "", /0° magnitude/);
  assert.equal(report.checks.filter((check) => !check.pass).length, 0);
});
