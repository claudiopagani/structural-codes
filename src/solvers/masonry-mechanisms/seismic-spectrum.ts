/** NTC 2018 §§3.2.3.2.1, 3.2.3.2.3. Accelerations: m/s²; periods: s. */
export const GRAVITY = 9.81;
export type LimitState = "SLD" | "SLV" | "SLC";
export type Soil = "A" | "B" | "C" | "D" | "E" | "local";
export type Topography = "T1" | "T2" | "T3" | "T4" | "manual";
export type SeismicParameters = {
  agRatio: number; f0: number; tcStar: number; soil: Soil; topography: Topography;
  manualST: number;
};
export type Spectrum = {
  ag: number; ss: number; cc: number; st: number; s: number;
  tb: number; tc: number; td: number; te: number | null; tf: number | null;
  se: (period: number, damping?: number) => number;
  sde: (period: number, damping?: number) => number;
};
const positive = (value: number, label: string) => {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label}: inserire un valore positivo e finito.`);
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export function dampingEta(damping: number) {
  if (!Number.isFinite(damping) || damping < 0) throw new Error("Smorzamento ξ: inserire un valore percentuale non negativo.");
  return Math.max(0.55, Math.sqrt(10 / (5 + damping)));
}

export function createSpectrum(input: SeismicParameters): Spectrum {
  if (input.soil === "local") throw new Error("Una risposta sismica locale richiede lo spettro specifico completo; SS e CC non bastano.");
  positive(input.agRatio, "ag/g");
  positive(input.f0, "F₀");
  if (input.f0 < 2.2) throw new Error("F₀ non può essere inferiore a 2,2 (NTC §3.2.3.2.1).");
  positive(input.tcStar, "TC*");
  const { agRatio: a, f0: f, tcStar: tcStar } = input;
  const soilValues: Record<Exclude<Soil, "local">, [number, number]> = {
    A: [1, 1],
    B: [clamp(1.4 - 0.4 * f * a, 1, 1.2), 1.1 * tcStar ** -0.2],
    C: [clamp(1.7 - 0.6 * f * a, 1, 1.5), 1.05 * tcStar ** -0.33],
    D: [clamp(2.4 - 1.5 * f * a, 0.9, 1.8), 1.25 * tcStar ** -0.5],
    E: [clamp(2 - 1.1 * f * a, 1, 1.6), 1.15 * tcStar ** -0.4],
  };
  const [ss, cc] = soilValues[input.soil];
  positive(ss, "SS"); positive(cc, "CC");
  // T2–T4 are maxima at the crest/summit (Table 3.2.V); other positions require a manual ST.
  const st = input.topography === "manual" ? input.manualST : ({ T1: 1, T2: 1.2, T3: 1.2, T4: 1.4 } as const)[input.topography];
  positive(st, "ST");
  const s = ss * st, ag = a * GRAVITY, tc = cc * tcStar, tb = tc / 3, td = 4 * a + 1.6;
  const te = input.soil === "A" ? 4.5 : input.soil === "B" ? 5 : 6;
  const tf = 10;
  const se = (period: number, damping = 5) => {
    if (!Number.isFinite(period) || period < 0) throw new Error("T deve essere non negativo.");
    const plateau = ag * s * dampingEta(damping) * f;
    if (period < tb) return ag * s + (plateau - ag * s) * period / tb;
    if (period < tc) return plateau;
    if (period < td) return plateau * tc / period;
    return plateau * tc * td / period ** 2;
  };
  const sde = (period: number, damping = 5) => {
    if (period <= te) return se(period, damping) * (period / (2 * Math.PI)) ** 2;
    const dg = 0.025 * ag * s * tc * td;
    if (period <= tf) return dg * (f * dampingEta(damping) + (1 - f * dampingEta(damping)) * (period - te) / (tf - te));
    return dg;
  };
  return { ag, ss, cc, st, s, tb, tc, td, te, tf, se, sde };
}
