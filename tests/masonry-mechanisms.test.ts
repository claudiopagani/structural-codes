import assert from "node:assert/strict";
import test from "node:test";
import {
  analyseMechanism,
  createFloorResponse,
  createOscillator,
  createSpectrum,
  displacementCheck,
  freeYield,
  verifyMechanismSeismic,
  type MechanismInput,
} from "../src/solvers/masonry-mechanisms/index.ts";

const input: MechanismInput = {
  kind: "overturning",
  data: {
    gamma: 20,
    layers: [{ height: 2, thickness: 0.5 }],
    topLoad: { vertical: 0, horizontal: 0, eccentricity: 0 },
    intermediateLoads: [],
  },
};
const analysis = analyseMechanism(input);
const confidenceFactor = 1.5;
const oscillator = createOscillator(input, analysis, confidenceFactor);
const spectrum = createSpectrum({ agRatio: 0.2, f0: 2.5, tcStar: 0.4, soil: "C", topography: "T1", manualST: NaN });
const ground = createFloorResponse(spectrum, { height: NaN, floors: NaN, elevation: 0, period: NaN, buildingDamping: 5, mechanismDamping: 5 });
const responses = { SLD: ground, SLV: ground, SLC: ground };
const options = { initialPeriod: 0.2, confidenceFactor, q: 2, buildingPeriod: null, siteSpecific: false };

test("rectangular wall activation and order of verifications", () => {
  assert.equal(analysis.alpha0, 0.25);
  const checks = verifyMechanismSeismic(oscillator, responses, { ...options, mode: "rigid" });
  assert.deepEqual(checks.map(({ name }) => name), ["SLD attivazione", "SLV lineare", "SLV non lineare", "SLC non lineare"]);
  assert.deepEqual(checks[2], displacementCheck("SLV", oscillator, ground, { ...options, t0: 0 }));
  assert.ok(verifyMechanismSeismic(null, responses, { ...options, mode: "rigid" }).every((result) => result.status === "NON VALUTABILE"));
});

test("free mechanism rejects a displacement limit at the elastic intersection", () => {
  const dYield = freeYield(oscillator, options.initialPeriod, confidenceFactor).d;
  const checks = verifyMechanismSeismic(oscillator, responses, { ...options, mode: "free", slvEarlierLimit: dYield });
  assert.equal(checks[2].capacity, dYield);
  assert.equal(checks[2].status, "NON VALUTABILE");
  assert.match(checks[2].reason ?? "", /ramo elastico iniziale/u);
  assert.equal(checks[2].demand, null);
  assert.equal(checks[2].demandPeriod, null);
  assert.deepEqual(checks[3], displacementCheck("SLC", oscillator, ground, { ...options, t0: options.initialPeriod }));
});

test("free mechanism reports when no elastic intersection can be computed", () => {
  const checks = verifyMechanismSeismic(oscillator, responses, { ...options, mode: "free", initialPeriod: NaN });
  for (const result of checks.slice(2)) {
    assert.equal(result.status, "NON VALUTABILE");
    assert.equal(result.reason, "Intersezione del ramo elastico iniziale non definita.");
  }
});
