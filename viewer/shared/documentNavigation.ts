import type { CorpusChunk, CorpusUnit, DocumentIndex, DocumentLookup, RelationEdge, UnitSummary } from "./corpusData";

export interface UnitRecord { summary: UnitSummary; unit: CorpusUnit; chunk: CorpusChunk; }
interface CombinedPlan {
  fallbackSummaries: UnitSummary[];
  circPathsByPrimaryPath: Map<string, Set<string>>;
  primaryAnchorByFallbackId: Map<string, UnitSummary>;
}

const chunkUnitMaps = new WeakMap<CorpusChunk, Map<string, CorpusUnit>>();
const numberingCollator = new Intl.Collator("it", { numeric: true });

export function unitsForChunk(chunk: CorpusChunk) {
  let units = chunkUnitMaps.get(chunk);
  if (!units) {
    units = new Map(chunk.units.map((unit) => [unit.id, unit]));
    chunkUnitMaps.set(chunk, units);
  }
  return units;
}

export function baseNumbering(value: string) {
  return value.replace(/^C/iu, "");
}

export function compareNumbering(left: UnitSummary | CorpusUnit, right: UnitSummary | CorpusUnit) {
  return numberingCollator.compare(left.numbering.sortKey, right.numbering.sortKey);
}

export function compareBaseNumbering(left: UnitSummary, right: UnitSummary) {
  return numberingCollator.compare(baseNumbering(left.numbering.official), baseNumbering(right.numbering.official));
}

export function matchingPrimarySummary(summary: UnitSummary, lookup: DocumentLookup) {
  return lookup.unitByNumbering.get(baseNumbering(summary.numbering.official)) ?? null;
}

export function recordsForPaths(lookup: DocumentLookup | null, paths: Set<string>, chunks: Map<string, CorpusChunk>) {
  if (!lookup) return [];
  const records: UnitRecord[] = [];
  for (const path of lookup.chunkPaths) {
    if (!paths.has(path)) continue;
    const chunk = chunks.get(path);
    if (!chunk) continue;
    const units = unitsForChunk(chunk);
    for (const summary of lookup.unitsByChunkPath.get(path) ?? []) {
      const unit = units.get(summary.id);
      if (unit) records.push({ summary, unit, chunk });
    }
  }
  return records;
}

export function buildCombinedPlan(primaryIndex: DocumentIndex | null, circIndex: DocumentIndex | null, relations: RelationEdge[]): CombinedPlan {
  const circPathsByPrimaryPath = new Map<string, Set<string>>();
  const primaryAnchorByFallbackId = new Map<string, UnitSummary>();
  if (!primaryIndex || !circIndex) return { fallbackSummaries: [], circPathsByPrimaryPath, primaryAnchorByFallbackId };

  const relatedSourceIds = new Set(relations.map((edge) => edge.sourceUnitId));
  const fallbackSummaries = circIndex.units.filter((summary) => !relatedSourceIds.has(summary.id));
  const primary = [...primaryIndex.units].sort(compareBaseNumbering);
  for (const fallback of fallbackSummaries) {
    let low = 0;
    let high = primary.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (compareBaseNumbering(primary[middle], fallback) <= 0) low = middle + 1;
      else high = middle;
    }
    const anchor = primary[Math.max(0, low - 1)];
    if (!anchor) continue;
    primaryAnchorByFallbackId.set(fallback.id, anchor);
    const paths = circPathsByPrimaryPath.get(anchor.chunkPath) ?? new Set<string>();
    paths.add(fallback.chunkPath);
    circPathsByPrimaryPath.set(anchor.chunkPath, paths);
  }
  return { fallbackSummaries, circPathsByPrimaryPath, primaryAnchorByFallbackId };
}
