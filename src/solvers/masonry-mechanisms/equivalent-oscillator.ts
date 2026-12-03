import { bendingKinematics, layerWeight, type Analysis, type MechanismInput, type Point } from "./model.ts";
import { GRAVITY } from "./seismic-spectrum.ts";

export type MassPoint = { label: string; weight: number; point: Point; virtualX: number };
export type Oscillator = {
  points: MassPoint[]; totalWeight: number; participatingMass: number; equivalentMass: number;
  eStar: number; participationFactor: number; displacementFactor: number; controlVirtualX: number;
  a0: number; d0: number | null; curve: { d: number; a: number }[];
  accelerationAt: (d: number) => number;
};

/** C8.7.1.2.1.3: use the initial virtual horizontal motion at each seismic mass. */
export function massPoints(input: MechanismInput, analysis: Analysis): MassPoint[] {
  if (input.kind === "overturning") {
    let y = 0;
    const layers = input.data.layers.map((layer, index) => {
      const point = { x: layer.thickness / 2, y: y + layer.height / 2 };
      y += layer.height;
      return { label: `Fascia ${index + 1}`, weight: layerWeight(layer, input.data.gamma), point, virtualX: point.y };
    });
    return [...layers, ...analysis.appliedLoads.filter((load) => load.vertical > 0).map((load) => ({
      label: load.label, weight: load.vertical, point: load.point, virtualX: load.point.y,
    }))];
  }
  const { height: h, thickness: t, gamma, topLoad, intermediateLoads } = input.data;
  const z = (analysis.hingeRatio ?? NaN) * h;
  const motion = bendingKinematics({ ...input.data, hingeRatio: analysis.hingeRatio ?? NaN }, 0);
  const loads = [
    { label: "Blocco inferiore", weight: gamma * t * z, point: { x: t / 2, y: z / 2 }, upper: false },
    { label: "Blocco superiore", weight: gamma * t * (h - z), point: { x: t / 2, y: (z + h) / 2 }, upper: true },
    { label: "Sommità", weight: topLoad.vertical, point: { x: t / 2 + topLoad.eccentricity, y: h }, upper: true },
    ...intermediateLoads.map((load, index) => ({ label: `Intermedio ${index + 1}`, weight: load.vertical,
      point: { x: t / 2 + load.eccentricity, y: load.elevation }, upper: load.elevation > z })),
  ];
  // Loads at a horizontally fixed support still contribute vertical work, but have no seismic mass in this mode.
  return loads.filter((load) => load.weight > 0).map((load) => ({
    label: load.label, weight: load.weight, point: load.point,
    virtualX: -(load.upper ? motion.upperVelocity(load.point).x : motion.lowerVelocity(load.point).x),
  })).filter((point) => Math.abs(point.virtualX) > 1e-12 * Math.max(1, h));
}

/** Circolare [C8.7.1.3–5]. FC acts on acceleration, not on mass or displacement. */
export function createOscillator(input: MechanismInput, analysis: Analysis, confidenceFactor: number): Oscillator {
  if (!Number.isFinite(confidenceFactor) || confidenceFactor < 1) throw new Error("FC deve essere almeno 1.");
  if (!Number.isFinite(analysis.alpha0) || analysis.alpha0 <= 0) throw new Error("α₀ deve essere positivo per la capacità sismica.");
  const points = massPoints(input, analysis);
  const totalWeight = points.reduce((sum, item) => sum + item.weight, 0);
  const weightedMotion = points.reduce((sum, item) => sum + item.weight * item.virtualX, 0);
  const weightedSquare = points.reduce((sum, item) => sum + item.weight * item.virtualX ** 2, 0);
  const controlVirtualX = input.kind === "overturning"
    ? input.data.layers.reduce((sum, layer) => sum + layer.height, 0)
    : (analysis.hingeRatio ?? NaN) * input.data.height;
  if (!(totalWeight > 0 && weightedMotion > 0 && weightedSquare > 0 && controlVirtualX > 0)) {
    throw new Error("Masse o spostamenti virtuali incompatibili con la trasformazione [C8.7.1.3–5].");
  }
  const eStar = weightedMotion ** 2 / (totalWeight * weightedSquare);
  const participationFactor = controlVirtualX * weightedMotion / weightedSquare;
  const displacementFactor = 1 / participationFactor;
  const a0 = analysis.alpha0 * GRAVITY / (eStar * confidenceFactor);
  const d0 = analysis.displacementUltimate === null ? null : analysis.displacementUltimate * displacementFactor;
  const curve = analysis.curve.map(({ displacement, alpha }) => ({ d: displacement * displacementFactor, a: alpha * GRAVITY / (eStar * confidenceFactor) }));
  const accelerationAt = (d: number) => {
    if (d0 === null || !Number.isFinite(d) || d < 0 || d > d0 + 1e-10) throw new Error("Spostamento fuori dalla curva di capacità.");
    let low = 0, high = analysis.thetaUltimate!;
    for (let index = 0; index < 60; index++) {
      const mid = (low + high) / 2;
      if (analysis.displacement(mid) * displacementFactor < d) low = mid;
      else high = mid;
    }
    return analysis.alpha((low + high) / 2) * GRAVITY / (eStar * confidenceFactor);
  };
  return { points, totalWeight, participatingMass: totalWeight / GRAVITY,
    equivalentMass: eStar * totalWeight / GRAVITY, eStar, participationFactor, displacementFactor,
    controlVirtualX, a0, d0, curve, accelerationAt };
}
