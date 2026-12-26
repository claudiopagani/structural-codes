export type DocumentId = "ntc2018" | "circ2019";
export type ViewerMode = "ntc" | "circ" | "combined";
export type InlineSegment =
  | { kind: "text"; value: string }
  | { kind: "em"; value: string }
  | { kind: "underline"; value: string }
  | { kind: "em-underline"; value: string }
  | { kind: "strong"; value: string }
  | { kind: "strong-em"; value: string }
  | { kind: "strong-underline"; value: string }
  | { kind: "math"; value: string; latex: string };

export interface TextParagraph {
  normalized: string;
  inline?: InlineSegment[];
  listMarker?: "numbered" | "bullet" | "dash";
  listLevel?: number;
}

export interface Evidence {
  sourceId: string;
  pdfPage: number;
  printedPage: string | null;
  region?: { x: number; y: number; width: number; height: number } | null;
  transformations?: Array<{ operation: string; note: string }>;
  rawSha256?: string;
  normalizedSha256?: string;
}

export interface CorpusBlock {
  blockId: string;
  kind: string;
  origin: string;
  listMarker?: "bullet" | "dash" | "none";
  listLevel?: number;
  indentLevel?: number;
  text?: {
    raw?: string;
    normalized: string;
    normalizationVersion?: string;
    inline?: InlineSegment[];
    paragraphs?: TextParagraph[];
  };
  assetId?: string;
  evidence?: Evidence;
}

export interface FormulaAsset { id: string; unitId?: string; officialNumber: string | null; pdfPage: number; latex: string; }
export interface TableCellImage {
  imagePath: string;
  alt: string;
  sha256: string;
  region: { x: number; y: number; width: number; height: number };
}
export interface TableCell { text: string; latex?: string; inline?: InlineSegment[]; image?: TableCellImage; colSpan?: number; rowSpan?: number; strong?: boolean; align?: "left" | "center" | "right"; noWrap?: boolean; header?: boolean; verticalText?: boolean; shade?: "gray"; spacer?: boolean; subrowIndent?: boolean; subrowLabel?: boolean; }
export interface TableAsset {
  id: string;
  unitId?: string;
  columnCount?: number;
  columnWidths?: number[];
  footerColumnCount?: number;
  footerColumnWidths?: number[];
  officialNumber: string | null;
  pdfPage: number;
  caption: string | null;
  hideLabel?: boolean;
  captionInline?: InlineSegment[];
  headers: TableCell[][];
  rows: TableCell[][];
  footerRows?: TableCell[][];
  notes: string[];
  notesInline?: InlineSegment[][];
}
export interface FigureAsset {
  id: string;
  unitId?: string;
  sha256?: string;
  officialNumber: string;
  pdfPage: number;
  caption: string | null;
  captionInline?: InlineSegment[];
  alt: string;
  imagePath: string;
  region?: { width: number; height: number };
  displayScale?: number;
}
export interface AssetBundle {
  formulas: Record<string, FormulaAsset>;
  tables: Record<string, TableAsset>;
  figures: Record<string, FigureAsset>;
}
export interface Relation { relationId: string; type: string; targetUnitId: string; basis: string; rationale: string; evidenceBlockIds?: string[]; review: { status: string }; }
export interface CorpusUnit {
  id: string;
  document: DocumentId;
  kind: string;
  numbering: { official: string; sortKey: string };
  title: string;
  titleBlockId?: string;
  hierarchy: { parentId: string | null; ancestorIds: string[]; position: number };
  validity: { from: string | null; to: string | null; status: string; asOf: string };
  blocks: CorpusBlock[];
  relations: Relation[];
  review: { status: "draft" | "verified" };
}
export interface UnitSummary {
  id: string;
  document: DocumentId;
  kind: string;
  numbering: { official: string; sortKey: string };
  title: string;
  hierarchy: CorpusUnit["hierarchy"];
  validity: CorpusUnit["validity"];
  reviewStatus: "draft" | "verified";
  chunkPath: string;
}
export interface DocumentMetadata {
  shortLabel: string;
  label: string;
  indexPath: string;
  units: number;
  blocks: number;
  sourceId: string;
  sourceUrl: string;
  publicationUrl: string;
  localSourcePath: string;
  sourceSha256: string;
  pages: { from: number; to: number };
}
export interface CorpusManifest {
  formatVersion: 2;
  chunkProfile?: "reader" | "editorial";
  generatedAt: string;
  structuralCodesVersion: string;
  schemaVersion: string;
  assetSchemaVersion: string;
  status: string;
  disclaimer: string;
  corpusFingerprintSha256: string;
  generatedArtifactFingerprintSha256: string;
  stats: {
    units: number;
    blocks: number;
    explicitRelations: number;
    proposedRelations: number;
    suggestedRelationDiagnostics: number;
    assetUnits: number;
    formulas: number;
    tables: number;
    figures: number;
    chunks: number;
  };
  documents: Record<DocumentId, DocumentMetadata>;
  relationsPath: string;
  relationDiagnosticsPath: string;
  searchIndexPath: string;
  crossReferenceIndexPath: string;
  chunks: Array<{
    path: string;
    document: DocumentId;
    key: string;
    units: number;
    bytes: number;
    sha256: string;
    contentFingerprintSha256: string;
  }>;
}
export interface DocumentIndex { formatVersion: 2; structuralCodesVersion: string; document: DocumentId; units: UnitSummary[]; }
export interface CorpusChunk {
  formatVersion: 2 | 3;
  structuralCodesVersion: string;
  schemaVersion: string;
  document: DocumentId;
  key: string;
  contentFingerprintSha256: string;
  units: CorpusUnit[];
  assets: AssetBundle;
}
export interface RelationEdge extends Relation {
  sourceUnitId: string;
  sourceDocument: DocumentId;
  sourceChunkPath: string;
  targetChunkPath: string | null;
}
export interface RelationsIndex { formatVersion: 2; sourceOfTruth: "explicit-corpus-relations"; inferredRelationsIncluded: false; relations: RelationEdge[]; }
export type SearchMatchKind = "number-exact" | "asset-exact" | "title" | "number-keyword" | "phrase" | "proximity" | "text" | "partial";
export type SearchAssetKind = "formula" | "table" | "figure";
export interface SearchSegment {
  blockId: string;
  assetId?: string;
  assetKind?: SearchAssetKind;
  officialNumber?: string;
  text: string;
}
export interface SearchUnit {
  id: string;
  document: DocumentId;
  numbering: string;
  title: string;
  titleNormalized: string;
  titleBlockId?: string;
  chunkPath: string;
  segments: SearchSegment[];
  textLength: number;
  assetTextLength: number;
}
export interface SearchIndex {
  formatVersion: 4;
  normalization: string;
  units: SearchUnit[];
  references: Record<string, [number, number]>;
  assetReferences: Record<string, Array<[number, number]>>;
  postings: Record<string, string>;
}
export interface SearchResult {
  id: string;
  document: DocumentId;
  numbering: string;
  title: string;
  chunkPath: string;
  snippet: string;
  highlights: Array<[number, number]>;
  score: number;
  matchKind: SearchMatchKind;
  blockId?: string;
  assetId?: string;
  assetKind?: SearchAssetKind;
}
export interface NormativeReference {
  numbering: string;
  documentHint: "circ2019" | null;
}
export type CrossReferenceKind = "unit" | "formula" | "table" | "figure";
export interface CrossReferenceUnit {
  id: string;
  document: DocumentId;
  numbering: string;
  title: string;
  snippet: string;
}
export interface CrossReferenceAsset {
  id: string;
  kind: Exclude<CrossReferenceKind, "unit">;
  unitId: string;
  blockId: string;
  officialNumber: string;
  title?: string | null;
  snippet?: string | null;
}
export interface TextualBacklink {
  targetType: CrossReferenceKind;
  targetId: string;
  sourceUnitId: string;
  sourceBlockId: string;
}
export interface CrossReferenceIndex {
  formatVersion: 1;
  units: CrossReferenceUnit[];
  assets: CrossReferenceAsset[];
  backlinks: TextualBacklink[];
}

export interface DocumentLookup {
  unitById: Map<string, UnitSummary>;
  unitByNumbering: Map<string, UnitSummary>;
  unitsByChunkPath: Map<string, UnitSummary[]>;
  chunkPaths: string[];
  chunkIndexByPath: Map<string, number>;
}

const jsonCache = new Map<string, Promise<unknown>>();

function basePath(dataBaseUrl: string) {
  return dataBaseUrl.replace(/\/+$/u, "");
}

export function resolveDataPath(path: string, dataBaseUrl = "/data/codes") {
  if (dataBaseUrl === "/data/codes" || dataBaseUrl === "") return path;
  return `${basePath(dataBaseUrl)}/${path.replace(/^\/data\/codes\/?/u, "")}`;
}

async function fetchJson<T>(path: string): Promise<T> {
  let pending = jsonCache.get(path);
  if (!pending) {
    pending = fetch(path).then(async (response) => {
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return response.json();
    });
    jsonCache.set(path, pending);
    pending.catch(() => {
      if (jsonCache.get(path) === pending) jsonCache.delete(path);
    });
  }
  return pending as Promise<T>;
}

export function createDocumentLookup(index: DocumentIndex): DocumentLookup {
  const unitById = new Map<string, UnitSummary>();
  const unitByNumbering = new Map<string, UnitSummary>();
  const unitsByChunkPath = new Map<string, UnitSummary[]>();
  for (const unit of index.units) {
    unitById.set(unit.id, unit);
    unitByNumbering.set(unit.numbering.official.replace(/^C/iu, ""), unit);
    const chunkUnits = unitsByChunkPath.get(unit.chunkPath) ?? [];
    chunkUnits.push(unit);
    unitsByChunkPath.set(unit.chunkPath, chunkUnits);
  }
  const chunkPaths = [...unitsByChunkPath.keys()];
  return {
    unitById,
    unitByNumbering,
    unitsByChunkPath,
    chunkPaths,
    chunkIndexByPath: new Map(chunkPaths.map((path, position) => [path, position])),
  };
}

export function parseNormativeReference(value: string): NormativeReference | null {
  const match = value.normalize("NFKC").trim().match(/^§?\s*(c)?\s*(\d+(?:\.\d+)*)\.?$/iu);
  if (!match) return null;
  return { numbering: match[2], documentHint: match[1] ? "circ2019" : null };
}

export function initialUnitForIndex(index: DocumentIndex, requestedUnitId: string | null) {
  return index.units.find((unit) => unit.id === requestedUnitId)
    ?? index.units.find((unit) => unit.hierarchy.ancestorIds.length === 0)
    ?? index.units[0]
    ?? null;
}

export function adjacentChunkPaths(lookup: DocumentLookup, chunkPath: string) {
  const position = lookup.chunkIndexByPath.get(chunkPath);
  if (position === undefined) return { previous: null, next: null };
  return {
    previous: lookup.chunkPaths[position - 1] ?? null,
    next: lookup.chunkPaths[position + 1] ?? null,
  };
}

/** Read-only instrumentation used by diagnostics and tests. */
export function cachedJsonPaths() {
  return [...jsonCache.keys()];
}

export function documentForMode(mode: ViewerMode): DocumentId {
  return mode === "circ" ? "circ2019" : "ntc2018";
}
export function viewerDocumentSummary(manifest: CorpusManifest, mode: ViewerMode) {
  if (mode === "combined") {
    return { label: "NTC 2018 + Circolare 7/2019", units: manifest.stats.units, chunks: manifest.stats.chunks };
  }
  const document = documentForMode(mode);
  return {
    label: document === "ntc2018" ? "NTC 2018" : "Circolare 7/2019",
    units: manifest.documents[document].units,
    chunks: manifest.chunks.filter((chunk) => chunk.document === document).length,
  };
}
export async function loadManifest(dataBaseUrl = "/data/codes") {
  const manifest = await fetchJson<CorpusManifest>(resolveDataPath("/data/codes/manifest.json", dataBaseUrl));
  if (manifest?.formatVersion !== 2) throw new Error("Formato del manifest del corpus non supportato.");
  return manifest;
}
export async function loadDocumentIndex(manifest: CorpusManifest, document: DocumentId, dataBaseUrl = "/data/codes") {
  const index = await fetchJson<DocumentIndex>(resolveDataPath(manifest.documents[document].indexPath, dataBaseUrl));
  if (index?.formatVersion !== 2 || index.document !== document || index.structuralCodesVersion !== manifest.structuralCodesVersion) {
    throw new Error(`Indice ${document} incompatibile con il manifest del corpus.`);
  }
  return index;
}
export async function loadChunk(path: string, dataBaseUrl = "/data/codes") {
  const chunk = await fetchJson<CorpusChunk>(resolveDataPath(path, dataBaseUrl));
  if (chunk?.formatVersion !== 2 && chunk?.formatVersion !== 3) throw new Error(`Formato del chunk non supportato: ${path}`);
  return chunk;
}
export function loadRelations(manifest: CorpusManifest, dataBaseUrl = "/data/codes") {
  return fetchJson<RelationsIndex>(resolveDataPath(manifest.relationsPath, dataBaseUrl));
}
export function loadSearchIndex(manifest: CorpusManifest, dataBaseUrl = "/data/codes") {
  return fetchJson<SearchIndex>(resolveDataPath(manifest.searchIndexPath, dataBaseUrl));
}
export function loadCrossReferenceIndex(manifest: CorpusManifest, dataBaseUrl = "/data/codes") {
  return fetchJson<CrossReferenceIndex>(resolveDataPath(manifest.crossReferenceIndexPath, dataBaseUrl));
}
