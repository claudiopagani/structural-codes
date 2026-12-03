/** Cinematic analysis per metre of wall. Lengths: m; forces: kN/m; gamma: kN/m³. */
export type Point = { x: number; y: number };
export type Layer = { height: number; thickness: number; gamma?: number };
export type PointLoad = { vertical: number; horizontal: number; eccentricity: number };
export type IntermediateLoad = PointLoad & { elevation: number };
export type OverturningInput = { gamma?: number; layers: Layer[]; topLoad: PointLoad; intermediateLoads: IntermediateLoad[] };
export type BendingInput = {
  gamma: number;
  height: number;
  thickness: number;
  topLoad: PointLoad;
  intermediateLoads: IntermediateLoad[];
};
export type BendingConfiguration = BendingInput & { hingeRatio: number };
export type MechanismInput = { kind: "overturning"; data: OverturningInput } | { kind: "bending"; data: BendingInput };
export type CurvePoint = { theta: number; displacement: number; alpha: number };
export type HingeSearchPoint = { xi: number; alpha: number };
export type AppliedLoad = { point: Point; vertical: number; horizontal: number; label: string };
export type Analysis = {
  alpha0: number;
  hingeRatio?: number;
  hingeCandidates?: number;
  hingeSearch?: HingeSearchPoint[];
  thetaUltimate: number | null;
  displacementUltimate: number | null;
  thetaLimit: number;
  curve: CurvePoint[];
  original: Point[][];
  appliedLoads: AppliedLoad[];
  deformed: (theta: number) => Point[][];
  hinges: (theta: number) => Point[];
  displacement: (theta: number) => number;
  alpha: (theta: number) => number;
};

const finite = (value: number) => Number.isFinite(value);
const rotate = ({ x, y }: Point, theta: number): Point => ({
  x: x * Math.cos(theta) - y * Math.sin(theta),
  y: x * Math.sin(theta) + y * Math.cos(theta),
});
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const rectangle = (x0: number, x1: number, y0: number, y1: number): Point[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
const validatePositive = (value: number, name: string) => {
  if (!finite(value) || value <= 0) throw new Error(`${name}: inserire un valore positivo e finito.`);
};
export const layerWeight = (layer: Layer, fallbackGamma?: number, name = "Peso specifico"): number => {
  const gamma = layer.gamma ?? fallbackGamma;
  validatePositive(gamma ?? NaN, name);
  return gamma! * layer.thickness * layer.height;
};
const validateLoad = (value: number, name: string) => {
  if (!finite(value) || value < 0) throw new Error(`${name}: inserire un valore non negativo e finito.`);
};
const validateEccentricity = (value: number, thickness: number, name: string) => {
  if (!finite(value) || Math.abs(value) > thickness / 2) {
    throw new Error(`${name}: il punto di applicazione deve restare entro metà spessore dall’asse della parete.`);
  }
};
const validatePointLoad = (load: PointLoad, thickness: number, name: string) => {
  validateLoad(load.vertical, `${name}, carico verticale`);
  validateLoad(load.horizontal, `${name}, carico orizzontale`);
  validateEccentricity(load.eccentricity, thickness, `${name}, eccentricità`);
};
const validateIntermediateElevation = (elevation: number, height: number, name: string) => {
  if (!finite(elevation) || elevation <= 0 || elevation >= height) {
    throw new Error(`${name}: la quota z deve essere compresa tra 0 e l'altezza totale (estremi esclusi).`);
  }
};

function thicknessAtElevation(layers: Layer[], elevation: number): number {
  let level = 0;
  for (const layer of layers) {
    level += layer.height;
    if (elevation <= level + 1e-10) return layer.thickness;
  }
  return layers.at(-1)!.thickness;
}

export function analyseOverturning(input: OverturningInput): Analysis {
  if (input.layers.length < 1 || input.layers.length > 12) throw new Error("Inserire da 1 a 12 fasce murarie.");
  let elevation = 0;
  let verticalX = 0;
  let verticalY = 0;
  let horizontalX = 0;
  let horizontalY = 0;
  const appliedLoads: AppliedLoad[] = [];
  const original = input.layers.map((layer, index) => {
    validatePositive(layer.height, `Fascia ${index + 1}, altezza`);
    validatePositive(layer.thickness, `Fascia ${index + 1}, spessore`);
    const y0 = elevation;
    elevation += layer.height;
    const weight = layerWeight(layer, input.gamma, "Fascia " + (index + 1) + ", peso specifico");
    verticalX += weight * layer.thickness / 2;
    verticalY += weight * (y0 + layer.height / 2);
    return rectangle(0, layer.thickness, y0, elevation);
  });
  const addLoad = (load: PointLoad, z: number, label: string) => {
    const x = thicknessAtElevation(input.layers, z) / 2 + load.eccentricity;
    appliedLoads.push({ point: { x, y: z }, vertical: load.vertical, horizontal: load.horizontal, label });
    verticalX += load.vertical * x;
    verticalY += load.vertical * z;
    horizontalX += load.horizontal * x;
    horizontalY += load.horizontal * z;
  };
  validatePointLoad(input.topLoad, input.layers.at(-1)!.thickness, "Carico in sommità");
  addLoad(input.topLoad, elevation, "Sommità");
  if (input.intermediateLoads.length > 30) throw new Error("Sono ammessi al massimo 30 carichi intermedi.");
  input.intermediateLoads.forEach((load, index) => {
    const name = `Carico intermedio ${index + 1}`;
    validateIntermediateElevation(load.elevation, elevation, name);
    validatePointLoad(load, thicknessAtElevation(input.layers, load.elevation), name);
    addLoad(load, load.elevation, `Intermedio ${index + 1}`);
  });
  if (verticalY <= 0) throw new Error("Il lavoro orizzontale dei pesi deve essere positivo.");
  const alpha = (theta: number) =>
    ((verticalX - horizontalY) * Math.cos(theta) - (verticalY + horizontalX) * Math.sin(theta)) /
    (verticalX * Math.sin(theta) + verticalY * Math.cos(theta));
  const thetaUltimate = alpha(0) > 0 ? Math.atan2(verticalX - horizontalY, verticalY + horizontalX) : null;
  const extent = thetaUltimate ?? Math.atan2(verticalX, verticalY);
  const displacement = (theta: number) => elevation * Math.sin(theta);
  const deformed = (theta: number) => original.map((block) => block.map((point) => rotate(point, theta)));
  const curve = Array.from({ length: 81 }, (_, index) => {
    const theta = extent * index / 80;
    return { theta, displacement: displacement(theta), alpha: thetaUltimate !== null && index === 80 ? 0 : alpha(theta) };
  });
  return {
    alpha0: alpha(0), thetaUltimate, displacementUltimate: thetaUltimate === null ? null : displacement(thetaUltimate),
    thetaLimit: extent, curve, original, appliedLoads, deformed,
    hinges: () => [{ x: 0, y: 0 }], displacement, alpha,
  };
}

/**
 * Three hinges: base A=(0,0), interface C=(t,ξh), top B=(0,h).
 * A is fixed; B is constrained only in x, so its vertical coordinate may change.
 * Both blocks share the displaced C. The upper rotation solves Bx(θ,φ)=0 exactly.
 */
export function bendingKinematics(input: BendingConfiguration, theta: number) {
  const { thickness: t, height: h, hingeRatio: xi } = input;
  const z = xi * h;
  const upperHeight = h - z;
  const interface0 = { x: t, y: z };
  const interfacePoint = rotate(interface0, theta);
  const radius = Math.hypot(t, upperHeight);
  const sine = (t * Math.cos(theta) - z * Math.sin(theta)) / radius;
  if (Math.abs(sine) > 1 + 1e-12) throw new Error("Le cerniere non sono geometricamente compatibili.");
  const phi = Math.asin(Math.max(-1, Math.min(1, sine))) - Math.atan2(t, upperHeight);
  const interfaceVelocity = { x: -t * Math.sin(theta) - z * Math.cos(theta), y: t * Math.cos(theta) - z * Math.sin(theta) };
  const topRelative = { x: -t, y: upperHeight };
  const rotatedTop = rotate(topRelative, phi);
  const rotatedTopDerivative = { x: -rotatedTop.y, y: rotatedTop.x };
  const phiRate = -interfaceVelocity.x / rotatedTopDerivative.x;
  const lowerPoint = (point: Point) => rotate(point, theta);
  const upperPoint = (point: Point) => add(interfacePoint, rotate(subtract(point, interface0), phi));
  const lowerVelocity = (point: Point) => {
    const moved = lowerPoint(point);
    return { x: -moved.y, y: moved.x };
  };
  const upperVelocity = (point: Point) => {
    const relative = rotate(subtract(point, interface0), phi);
    return { x: interfaceVelocity.x - phiRate * relative.y, y: interfaceVelocity.y + phiRate * relative.x };
  };
  return {
    phi, phiRate, interfacePoint, topPoint: upperPoint({ x: 0, y: h }),
    lowerPoint, upperPoint, lowerVelocity, upperVelocity,
  };
}

function validateBendingInput(input: BendingInput) {
  const { gamma, height: h, thickness: t } = input;
  validatePositive(gamma, "Peso specifico");
  validatePositive(h, "Altezza");
  validatePositive(t, "Spessore");
  validatePointLoad(input.topLoad, t, "Carico in sommità");
  if (input.intermediateLoads.length > 30) throw new Error("Sono ammessi al massimo 30 carichi intermedi.");
  input.intermediateLoads.forEach((load, index) => {
    const name = `Carico intermedio ${index + 1}`;
    validateIntermediateElevation(load.elevation, h, name);
    validatePointLoad(load, t, name);
  });
}

function bendingWork(input: BendingInput, xi: number) {
  const { gamma, height: h, thickness: t } = input;
  if (!finite(xi) || xi <= 0 || xi >= 1) throw new Error("La cerniera intermedia deve essere compresa fra base e sommità.");
  const z = xi * h;
  const loads = [
    { vertical: gamma * t * z, horizontal: 0, point: { x: t / 2, y: z / 2 }, upper: false },
    { vertical: gamma * t * (h - z), horizontal: 0, point: { x: t / 2, y: (z + h) / 2 }, upper: true },
    { ...input.topLoad, point: { x: t / 2 + input.topLoad.eccentricity, y: h }, upper: true },
    ...input.intermediateLoads.map((load) => ({
      vertical: load.vertical,
      horizontal: load.horizontal,
      point: { x: t / 2 + load.eccentricity, y: load.elevation },
      upper: load.elevation > z,
    })),
  ];
  const work = (theta: number) => {
    const motion = bendingKinematics({ ...input, hingeRatio: xi }, theta);
    return loads.reduce((sum, load) => {
      const velocity = load.upper ? motion.upperVelocity(load.point) : motion.lowerVelocity(load.point);
      const outwardVelocity = -velocity.x;
      sum.resisting += load.vertical * velocity.y - load.horizontal * outwardVelocity;
      sum.inertial += load.vertical * outwardVelocity;
      return sum;
    }, { resisting: 0, inertial: 0 });
  };
  return { work, loadScale: loads.reduce((total, load) => total + load.vertical + load.horizontal, 0) * Math.max(t, h) };
}

export function bendingInitialAlpha(input: BendingInput, hingeRatio: number): number {
  validateBendingInput(input);
  const { resisting, inertial } = bendingWork(input, hingeRatio).work(0);
  return inertial > 0 ? resisting / inertial : NaN;
}

/** Pointwise search, with extra candidates on both sides of intermediate load levels. */
export function optimiseBendingHinge(input: BendingInput) {
  validateBendingInput(input);
  const candidates = new Set(Array.from({ length: 901 }, (_, index) => 0.05 + index * 0.001));
  for (const load of input.intermediateLoads) {
    const ratio = load.elevation / input.height;
    for (const candidate of [ratio - 1e-8, ratio, ratio + 1e-8]) {
      if (candidate >= 0.05 && candidate <= 0.95) candidates.add(candidate);
    }
  }
  let minimumAlpha = Infinity;
  let hingeRatio = NaN;
  const samples: HingeSearchPoint[] = [];
  for (const candidate of candidates) {
    const { resisting, inertial } = bendingWork(input, candidate).work(0);
    if (inertial <= 0) continue;
    const alpha = resisting / inertial;
    if (!finite(alpha)) continue;
    samples.push({ xi: candidate, alpha });
    if (alpha < minimumAlpha) {
      minimumAlpha = alpha;
      hingeRatio = candidate;
    }
  }
  if (!finite(hingeRatio)) throw new Error("Nessuna posizione ammissibile della cerniera nella griglia di ricerca.");
  samples.sort((a, b) => a.xi - b.xi);
  return { hingeRatio, alpha0: minimumAlpha, candidates: candidates.size, samples };
}

export function analyseBendingAtHinge(input: BendingInput, xi: number): Analysis {
  validateBendingInput(input);
  const { height: h, thickness: t } = input;
  const z = xi * h;
  const original: [Point[], Point[]] = [rectangle(0, t, 0, z), rectangle(0, t, z, h)];
  const appliedLoads: AppliedLoad[] = [
    { point: { x: t / 2 + input.topLoad.eccentricity, y: h }, vertical: input.topLoad.vertical, horizontal: input.topLoad.horizontal, label: "Sommità" },
    ...input.intermediateLoads.map((load, index) => ({
      point: { x: t / 2 + load.eccentricity, y: load.elevation },
      vertical: load.vertical,
      horizontal: load.horizontal,
      label: `Intermedio ${index + 1}`,
    })),
  ];
  const { work, loadScale } = bendingWork(input, xi);
  const alpha = (theta: number) => {
    const { resisting, inertial } = work(theta);
    return resisting / inertial;
  };
  const initial = work(0);
  if (initial.inertial <= 0) throw new Error("Il lavoro orizzontale dei carichi verticali deve essere positivo.");
  // C must remain to the right of the vertical guide through A and B.
  const thetaLimit = Math.atan2(t, z);
  const tolerance = 1e-12 * loadScale;
  let thetaUltimate: number | null = null;
  let previousTheta = 0;
  for (let index = 1; index <= 256; index++) {
    const currentTheta = thetaLimit * index / 256;
    const current = work(currentTheta);
    if (current.inertial <= 0) throw new Error("Il lavoro orizzontale si annulla prima del limite geometrico del modello.");
    if (initial.resisting > 0 && (current.resisting <= 0 || (index === 256 && current.resisting <= tolerance))) {
      let low = previousTheta;
      let high = currentTheta;
      for (let i = 0; i < 60; i++) {
        const middle = (low + high) / 2;
        if (work(middle).resisting > 0) low = middle;
        else high = middle;
      }
      thetaUltimate = work(high).resisting <= 0 ? (low + high) / 2 : thetaLimit;
      break;
    }
    previousTheta = currentTheta;
  }
  const extent = thetaUltimate ?? thetaLimit;
  const configuration = { ...input, hingeRatio: xi };
  const displacement = (theta: number) => t - bendingKinematics(configuration, theta).interfacePoint.x;
  const deformed = (theta: number) => {
    const motion = bendingKinematics(configuration, theta);
    return [original[0].map(motion.lowerPoint), original[1].map(motion.upperPoint)];
  };
  const hinges = (theta: number) => {
    const motion = bendingKinematics(configuration, theta);
    return [{ x: 0, y: 0 }, motion.interfacePoint, motion.topPoint];
  };
  const curve = Array.from({ length: 81 }, (_, index) => {
    const theta = extent * index / 80;
    return { theta, displacement: displacement(theta), alpha: thetaUltimate !== null && index === 80 ? 0 : alpha(theta) };
  });
  return {
    alpha0: alpha(0), hingeRatio: xi, thetaUltimate,
    displacementUltimate: thetaUltimate === null ? null : displacement(thetaUltimate),
    thetaLimit, curve, original, appliedLoads, deformed, hinges, displacement, alpha,
  };
}

export function analyseBending(input: BendingInput): Analysis {
  const optimum = optimiseBendingHinge(input);
  return { ...analyseBendingAtHinge(input, optimum.hingeRatio), hingeCandidates: optimum.candidates, hingeSearch: optimum.samples };
}

export function analyseMechanism(input: MechanismInput): Analysis {
  return input.kind === "overturning" ? analyseOverturning(input.data) : analyseBending(input.data);
}
