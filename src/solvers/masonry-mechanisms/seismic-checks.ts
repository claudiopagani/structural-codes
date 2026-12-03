import type { FloorResponse } from "./building-response.ts";
import type { Oscillator } from "./equivalent-oscillator.ts";
import type { LimitState } from "./seismic-spectrum.ts";

export type Verification = {
  name: string; state: LimitState; status: "VERIFICATO" | "NON VERIFICATO" | "NON VALUTABILE";
  capacity: number | null; demand: number | null; ratio: number | null;
  unit: "m/s²" | "m"; period: number | null; demandPeriod?: number | null;
  demandSource?: "spectrum" | "minimum"; reason?: string;
};
const unavailable = (name: string, state: LimitState, unit: Verification["unit"], reason: string): Verification =>
  ({ name, state, unit, reason, status: "NON VALUTABILE", capacity: null, demand: null, ratio: null, period: null });
const compare = (name: string, state: LimitState, unit: Verification["unit"], capacity: number, demand: number, period: number | null, demandPeriod: number | null = period, demandSource?: Verification["demandSource"]): Verification => {
  if (!(Number.isFinite(capacity) && capacity > 0 && Number.isFinite(demand) && demand >= 0)) return unavailable(name, state, unit, "Capacità o domanda non valida.");
  const ratio = demand === 0 ? Infinity : capacity / demand;
  return { name, state, unit, period, demandPeriod, demandSource, capacity, demand, ratio, status: capacity >= demand ? "VERIFICATO" : "NON VERIFICATO" };
};

/** Initial elastic branch of a free element: [C8.7.1.6], crossing raw mechanism curve before FC. */
export function freeYield(oscillator: Oscillator, initialPeriod: number, confidenceFactor: number) {
  if (!(initialPeriod > 0 && Number.isFinite(initialPeriod) && oscillator.d0 && oscillator.d0 > 0)) throw new Error("Per l'elemento libero servono il periodo iniziale e lo spostamento ultimo.");
  const stiffness = 4 * Math.PI ** 2 / initialPeriod ** 2;
  let low = 0, high = oscillator.d0;
  if (stiffness * high < oscillator.accelerationAt(high) * confidenceFactor) throw new Error("Ramo elastico senza intersezione con la capacità.");
  for (let index = 0; index < 64; index++) {
    const mid = (low + high) / 2;
    if (stiffness * mid < oscillator.accelerationAt(mid) * confidenceFactor) low = mid;
    else high = mid;
  }
  const d = (low + high) / 2;
  return { d, a: stiffness * d / confidenceFactor };
}

/** SLD [C8.7.1.8–9]. */
export function accelerationCheck(oscillator: Pick<Oscillator, "a0">,
  response: FloorResponse | null, mode: "rigid" | "free", t0 = NaN): Verification {
  const name = "SLD attivazione", state = "SLD";
  if (!response) return unavailable(name, state, "m/s²", "Spettro o risposta in quota incompleti.");
  if (mode === "free" && !(Number.isFinite(t0) && t0 > 0)) return unavailable(name, state, "m/s²", "Per l'elemento libero serve il periodo iniziale.");
  // [C8.7.1.9]: a_y/FC ≃ α₀g/(e*FC), the explicit approximation in the Circolare.
  const capacity = oscillator.a0;
  const demand = mode === "rigid" ? response.az : response.acceleration(t0);
  return compare(name, state, "m/s²", capacity, demand, mode === "free" ? t0 : null);
}

/** Direct SLV comparison: activation acceleration against the spectrum at the mechanism, reduced by q. */
export function linearAccelerationCheck(oscillator: Pick<Oscillator, "a0">,
  response: FloorResponse | null, mode: "rigid" | "free", q: number, t0 = NaN): Verification {
  const name = "SLV lineare";
  if (!response) return unavailable(name, "SLV", "m/s²", "Spettro SLV o risposta in quota incompleti.");
  if (!(Number.isFinite(q) && q > 0)) return unavailable(name, "SLV", "m/s²", "Il fattore di comportamento deve essere positivo.");
  if (mode === "free" && !(Number.isFinite(t0) && t0 > 0)) return unavailable(name, "SLV", "m/s²", "Per l'elemento libero serve il periodo iniziale.");
  const demand = mode === "rigid" ? response.az : response.acceleration(t0);
  return compare(name, "SLV", "m/s²", oscillator.a0, demand / q, mode === "free" ? t0 : null);
}

/** C8.7.1.12: search the whole [T₀,Tlim] interval, including branch boundaries. */
export function maximumDisplacement(response: FloorResponse, from: number, to: number, buildingPeriod: number | null) {
  if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to >= from)) throw new Error("Intervallo dei periodi non valido.");
  const knots = [from, to];
  if (buildingPeriod && !response.ground) for (const t of [0.8 * buildingPeriod, buildingPeriod, 1.1 * buildingPeriod]) if (t > from && t < to) knots.push(t);
  let maximum = 0, at = from;
  let source: "spectrum" | "minimum" = "spectrum";
  const consider = (period: number) => {
    const value = response.displacement(period);
    if (!Number.isFinite(value) || value < 0) throw new Error("Ordinata dello spettro in spostamento non valida.");
    if (value > maximum) { maximum = value; at = period; source = "spectrum"; }
    return value;
  };
  knots.sort((a, b) => a - b);
  for (let segment = 1; segment < knots.length; segment++) {
    const start = knots[segment - 1]!, end = knots[segment]!;
    const values = Array.from({ length: 129 }, (_, i) => consider(start + (end - start) * i / 128));
    for (let i = 1; i < 128; i++) {
      const sample = values[i]!, previous = values[i - 1]!, next = values[i + 1]!;
      if (sample < previous || sample < next || (sample === previous && sample === next)) continue;
      let low = start + (end - start) * (i - 1) / 128;
      let high = start + (end - start) * (i + 1) / 128;
      for (let iteration = 0; iteration < 48; iteration++) {
        const left = low + (high - low) * 0.382;
        const right = high - (high - low) * 0.382;
        if (consider(left) < consider(right)) low = left;
        else high = right;
      }
      consider((low + high) / 2);
    }
  }
  // Explicit lower envelope in [C8.7.1.12] for periods beyond bT₁.
  if (buildingPeriod && !response.ground && to > 1.1 * buildingPeriod) {
    const floor = response.acceleration(buildingPeriod) * (1.1 * buildingPeriod / (2 * Math.PI)) ** 2;
    if (floor > maximum) { maximum = floor; at = 1.1 * buildingPeriod; source = "minimum"; }
  }
  return { displacement: maximum, period: at, source };
}

/** [C8.7.1.10–12]; earlier rupture/instability can cap the 0.40/0.60 d₀ limits. */
export function displacementCheck(state: "SLV" | "SLC", oscillator: Oscillator, response: FloorResponse | null,
  options: { t0: number; buildingPeriod: number | null; earlierLimit?: number | null; siteSpecific: boolean }): Verification {
  const name = `${state} non lineare`;
  if (!response) return unavailable(name, state, "m", "Spettro o risposta in quota incompleti.");
  if (options.siteSpecific) return unavailable(name, state, "m", "Lo spettro locale specifico non è disponibile per la ricerca del massimo.");
  if (!(oscillator.d0 && oscillator.d0 > 0)) return unavailable(name, state, "m", "La curva non raggiunge capacità nulla: lo spostamento ultimo non è definito.");
  if (!(Number.isFinite(options.t0) && options.t0 >= 0)) return unavailable(name, state, "m", "Periodo iniziale non valido.");
  const defaultLimit = (state === "SLV" ? 0.4 : 0.6) * oscillator.d0;
  const limit = options.earlierLimit == null ? defaultLimit : Math.min(defaultLimit, options.earlierLimit);
  if (!(limit > 0 && Number.isFinite(limit))) return unavailable(name, state, "m", "Limite di spostamento non valido.");
  try {
    const acceleration = oscillator.accelerationAt(limit);
    if (!(acceleration > 0)) throw new Error("Accelerazione residua non positiva alla soglia.");
    const coefficient = state === "SLV" ? 1.68 : 1.56;
    const equivalentPeriod = coefficient * Math.PI * Math.sqrt(limit / acceleration);
    if (equivalentPeriod < options.t0) throw new Error("Periodo equivalente inferiore al periodo iniziale: procedura non applicabile.");
    // C8.7.1.2.1.8: at ground with NTC spectra use SDe at the characteristic period;
    // in elevation use the envelope over [T₀,Tlim], with the C8.7.1.12 floor.
    const result = response.ground
      ? { displacement: response.displacement(equivalentPeriod), period: equivalentPeriod, source: "spectrum" as const }
      : maximumDisplacement(response, options.t0, equivalentPeriod, options.buildingPeriod);
    return compare(name, state, "m", limit, result.displacement, equivalentPeriod, result.period, result.source);
  } catch (error) {
    return unavailable(name, state, "m", error instanceof Error ? error.message : "Calcolo non valido.");
  }
}

/** Run the same four verifications for rigid and free mechanisms, independent of the UI. */
export function verifyMechanismSeismic(
  oscillator: Oscillator | null,
  responses: Readonly<Record<LimitState, FloorResponse | null>>,
  options: {
    mode: "rigid" | "free";
    initialPeriod: number;
    confidenceFactor: number;
    q: number;
    buildingPeriod: number | null;
    siteSpecific: boolean;
    slvEarlierLimit?: number | null;
    slcEarlierLimit?: number | null;
  },
): [Verification, Verification, Verification, Verification] {
  if (!oscillator) {
    const reason = "Oscillatore non definito.";
    return [
      unavailable("SLD attivazione", "SLD", "m/s²", reason),
      unavailable("SLV lineare", "SLV", "m/s²", reason),
      unavailable("SLV non lineare", "SLV", "m", reason),
      unavailable("SLC non lineare", "SLC", "m", reason),
    ];
  }
  const { mode, initialPeriod, confidenceFactor, q, buildingPeriod, siteSpecific } = options;
  const sld = accelerationCheck(oscillator, responses.SLD, mode, initialPeriod);
  const slvLinear = linearAccelerationCheck(oscillator, responses.SLV, mode, q, initialPeriod);
  const demand = { t0: mode === "free" ? initialPeriod : 0, buildingPeriod, siteSpecific };
  const slv = displacementCheck("SLV", oscillator, responses.SLV, { ...demand, earlierLimit: options.slvEarlierLimit });
  const slc = displacementCheck("SLC", oscillator, responses.SLC, { ...demand, earlierLimit: options.slcEarlierLimit });
  if (mode === "rigid") return [sld, slvLinear, slv, slc];

  const invalidate = (result: Verification, reason: string): Verification => ({
    ...result, status: "NON VALUTABILE", reason, ratio: null, demand: null, period: null, demandPeriod: null,
  });
  let yieldDisplacement: number;
  try {
    yieldDisplacement = freeYield(oscillator, initialPeriod, confidenceFactor).d;
  } catch {
    const reason = "Intersezione del ramo elastico iniziale non definita.";
    return [sld, slvLinear, invalidate(slv, reason), invalidate(slc, reason)];
  }
  const gate = (result: Verification) => result.capacity !== null && result.capacity <= yieldDisplacement
    ? invalidate(result, "Soglia sul ramo elastico iniziale: la formula del periodo post-attivazione non è applicabile.")
    : result;
  return [sld, slvLinear, gate(slv), gate(slc)];
}
