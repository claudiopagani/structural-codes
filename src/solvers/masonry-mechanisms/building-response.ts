import { dampingEta, type Spectrum } from "./seismic-spectrum.ts";

/** NTC [7.3.6], applicable to civil/industrial buildings H≤40 m with roughly uniform masses. */
export function estimatedPeriod(topElasticDisplacement: number) {
  if (!Number.isFinite(topElasticDisplacement) || topElasticDisplacement <= 0) throw new Error("d elastico in sommità deve essere positivo.");
  return 2 * Math.sqrt(topElasticDisplacement);
}

/** Circolare 7/2019 §C7.3.3.2: first approximation for masonry, H from foundations in metres. */
export function estimatedHeightPeriod(height: number) {
  if (!Number.isFinite(height) || height <= 0) throw new Error("L'altezza H deve essere positiva.");
  return 0.05 * height ** 0.75;
}

/** Circolare [C7.2.10], linear first mode and approximately uniform masses. */
export function modalParticipation(floors: number) {
  if (!Number.isInteger(floors) || floors < 1) throw new Error("Il numero dei piani deve essere un intero positivo.");
  return 3 * floors / (2 * floors + 1);
}

export type Building = {
  height: number; floors: number; elevation: number; period: number;
  buildingDamping: number; mechanismDamping: number;
  gamma1?: number; psi1?: number;
};
export type FloorResponse = {
  ground: boolean; gamma1: number | null; psi1: number | null; seT1: number | null;
  az: number; peak: number; acceleration: (period: number) => number;
  displacement: (period: number) => number;
};

/** Circolare [C7.2.5–10], one significant mode. At z=0, use ground spectrum directly. */
export function createFloorResponse(spectrum: Spectrum, input: Building): FloorResponse {
  const { height: h, elevation: z, period: t1, buildingDamping: xi1, mechanismDamping: xi } = input;
  if (!Number.isFinite(z) || z < 0) throw new Error("La quota z non può essere negativa.");
  dampingEta(xi);
  if (z === 0) return { ground: true, gamma1: null, psi1: null, seT1: null, az: spectrum.se(0, xi), peak: spectrum.se(0, xi),
    acceleration: (t) => spectrum.se(t, xi), displacement: (t) => spectrum.sde(t, xi) };
  if (!Number.isFinite(h) || h <= 0 || z > h) throw new Error("La quota z deve essere compresa fra 0 e H.");
  modalParticipation(input.floors); // H and n are required even with advanced modal overrides.
  if (!Number.isFinite(t1) || t1 <= 0) throw new Error("T₁ deve essere positivo e provenire da analisi o dalla stima della Circolare §C7.3.3.2.");
  if (!Number.isFinite(xi1) || xi1 <= 0) throw new Error("Lo smorzamento della struttura deve essere positivo.");
  const gamma1 = input.gamma1 ?? modalParticipation(input.floors);
  const psi1 = input.psi1 ?? z / h;
  if (!Number.isFinite(gamma1) || gamma1 <= 0 || !Number.isFinite(psi1) || psi1 <= 0) throw new Error("γ₁ e ψ₁(z) devono essere positivi.");
  const seT1 = spectrum.se(t1, xi1);
  const az = seT1 * Math.abs(gamma1 * psi1) * Math.sqrt(1 + 0.0004 * xi1 ** 2); // [C7.2.7–8]
  // [C7.2.6]: the inverse-square-root factor must use the damping ratio (5% -> 0.05).
  // [C7.2.7] above uses the percentage value in 0.0004 ξ₁². See technical note.
  const factor = 1.1 * (xi1 / 100) ** -0.5 * dampingEta(xi);
  if (!(Number.isFinite(factor) && factor > 1)) throw new Error("Il fattore di amplificazione [C7.2.6] non definisce uno spettro di piano valido.");
  const peak = factor * az;
  const a = 0.8, b = 1.1;
  const acceleration = (period: number) => {
    if (!Number.isFinite(period) || period < 0) throw new Error("T deve essere non negativo.");
    const modal = period < a * t1 ? peak / (1 + (factor - 1) * (1 - period / (a * t1)) ** 1.6)
      : period < b * t1 ? peak
        : peak / (1 + (factor - 1) * (period / (b * t1) - 1) ** 1.2);
    return period > t1 ? Math.max(modal, spectrum.se(period, xi)) : modal; // [C7.2.5] ground lower bound
  };
  return { ground: false, gamma1, psi1, seT1, az, peak, acceleration,
    displacement: (period) => acceleration(period) * (period / (2 * Math.PI)) ** 2 };
}
