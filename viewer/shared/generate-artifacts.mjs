#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { buildSearchIndexPayload } from "./searchEngine.js";
import { buildCrossReferenceIndexPayload } from "./crossReferences.js";

const documentOrder = ["ntc2018", "circ2019"];
const maxInitialChunkBytes = 1_500_000;
const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const documentLabels = {
  ntc2018: { shortLabel: "NTC 2018", label: "Norme Tecniche per le Costruzioni" },
  circ2019: { shortLabel: "Circolare 7/2019", label: "Istruzioni per l’applicazione delle NTC 2018" },
};

function sha256(value) { return createHash("sha256").update(value).digest("hex"); }
async function json(file) { return JSON.parse(await readFile(file, "utf8")); }
function contains(parent, child) {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}
async function resolvedPath(path) {
  try {
    return await realpath(path);
  } catch (error) {
    if (error.code !== "ENOENT" || dirname(path) === path) throw error;
    return resolve(await resolvedPath(dirname(path)), relative(dirname(path), path));
  }
}
async function writeArtifact(root, file, value) {
  if (!contains(root, file) || !contains(root, await resolvedPath(file))) {
    throw new Error(`Percorso artefatto fuori dalla directory di output: ${file}`);
  }
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, value, { flag: "wx" });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
async function writeJson(root, file, value, precompress = false) {
  const serialized = `${JSON.stringify(value)}\n`;
  const bytes = Buffer.byteLength(serialized);
  await writeArtifact(root, file, serialized);
  if (precompress && bytes >= 1024) {
    const [br, gz] = await Promise.all([
      brotli(serialized, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
      gzipAsync(serialized, { level: 8 }),
    ]);
    await Promise.all([br.length < bytes && writeArtifact(root, `${file}.br`, br), gz.length < bytes && writeArtifact(root, `${file}.gz`, gz)]);
  }
  return { bytes, sha256: sha256(serialized) };
}
function assertOutputDirectory(outputDirectory, sourceRoot) {
  const protectedRoots = [join(sourceRoot, "corpus"), join(sourceRoot, "sources")];
  if (contains(outputDirectory, sourceRoot) || protectedRoots.some((directory) => contains(directory, outputDirectory))) {
    throw new Error(`Directory di output sovrapposta alle fonti: ${outputDirectory}`);
  }
}
async function sourceRootFor(sourcePackage) {
  const entry = `${sourcePackage}/package.json`;
  const fromConsumer = createRequire(join(process.cwd(), "package.json"));
  try {
    return dirname(fromConsumer.resolve(entry));
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
  }
  const packageUrl = import.meta.resolve(entry);
  return dirname(fileURLToPath(packageUrl));
}
async function loadUnits(corpusRoot, document) {
  const directory = join(corpusRoot, document);
  const files = (await readdir(directory)).filter((file) => file.endsWith(".json")).sort((left, right) => left.localeCompare(right, "it", { numeric: true }));
  const units = await Promise.all(files.map((file) => json(join(directory, file))));
  return units.sort((left, right) => left.numbering.sortKey.localeCompare(right.numbering.sortKey, "it", { numeric: true }));
}
function baseChunkKey(unit, depth = 2) {
  const components = unit.numbering.official.replace(/^C/iu, "").split(".");
  return components.slice(0, Math.min(depth, components.length)).join(".");
}
function assignChunkKeys(units) {
  const initial = new Map();
  for (const unit of units) {
    const key = baseChunkKey(unit);
    const group = initial.get(key) ?? [];
    group.push(unit);
    initial.set(key, group);
  }
  const assigned = new Map();
  for (const [key, group] of initial) {
    if (Buffer.byteLength(JSON.stringify(group)) <= maxInitialChunkBytes) {
      for (const unit of group) assigned.set(unit.id, key);
      continue;
    }
    for (const unit of group) {
      const refined = baseChunkKey(unit, 3);
      assigned.set(unit.id, refined === key ? `${key}.root` : refined);
    }
  }
  return assigned;
}
function readerBlock({ evidence, text, ...block }) {
  return {
    ...block,
    ...(text && { text: { normalized: text.normalized, inline: text.inline, paragraphs: text.paragraphs } }),
    ...(evidence && { evidence: { sourceId: evidence.sourceId, pdfPage: evidence.pdfPage, printedPage: evidence.printedPage } }),
  };
}

function publicUnit(document, unit, profile = "editorial") {
  return { ...unit, document, blocks: profile === "reader" ? unit.blocks.map(readerBlock) : unit.blocks };
}
function unitSummary(document, unit, chunkPath) {
  return { id: unit.id, document, kind: unit.kind, numbering: unit.numbering, title: unit.title, hierarchy: unit.hierarchy, validity: unit.validity, reviewStatus: unit.review.status, chunkPath };
}

function compactSearchText(parts) {
  const seen = new Set();
  return parts.flatMap((part) => {
    const text = String(part ?? "").replace(/\s+/gu, " ").trim();
    const key = text.normalize("NFKC").toLocaleLowerCase("it");
    if (!text || seen.has(key)) return [];
    seen.add(key);
    return [text];
  }).join(" ");
}

function searchableAssetText(kind, asset) {
  const label = kind === "formula" ? "Formula" : kind === "table" ? "Tabella" : "Figura";
  const identity = asset.officialNumber ? `${label} ${asset.officialNumber}` : label;
  if (kind === "formula") return identity;
  if (kind === "figure") return compactSearchText([identity, asset.caption, asset.alt]);
  const cells = [...asset.headers, ...asset.rows, ...(asset.footerRows ?? [])].flat().map((cell) => cell.text);
  return compactSearchText([identity, asset.caption, ...cells, ...asset.notes]);
}

function searchSegments(unit, assetById) {
  return unit.blocks.flatMap((block) => {
    const segments = [];
    if (block.text?.normalized && block.blockId !== unit.titleBlockId) segments.push({ blockId: block.blockId, text: block.text.normalized });
    if (block.assetId) {
      const found = assetById.get(block.assetId);
      if (found) segments.push({ blockId: block.blockId, assetId: block.assetId, assetKind: found.kind, officialNumber: found.asset.officialNumber, text: searchableAssetText(found.kind, found.asset) });
    }
    return segments;
  });
}

export async function generateArtifacts({
  sourcePackage = "structural-codes",
  outputDirectory = join(process.cwd(), "public", "data", "codes"),
  assetOutputDirectory = join(process.cwd(), "public", "assets"),
  profile = "editorial",
  versioned = false,
  precompress = false,
} = {}) {
  if (profile !== "reader" && profile !== "editorial") throw new Error(`Profilo di generazione sconosciuto: ${profile}`);
  if (precompress && !versioned) throw new Error("La precompressione richiede artefatti versionati.");
  const sourceRoot = await realpath(await sourceRootFor(sourcePackage));
  const [dataOutput, figureOutput] = await Promise.all([resolvedPath(resolve(outputDirectory)), resolvedPath(resolve(assetOutputDirectory))]);
  assertOutputDirectory(dataOutput, sourceRoot);
  assertOutputDirectory(figureOutput, sourceRoot);
  const corpusRoot = join(sourceRoot, "corpus", "units");
  const corpusManifestFile = join(sourceRoot, "corpus", "manifest.json");
  const assetManifestDirectory = join(sourceRoot, "corpus", "assets");
  const sourceRegistryFile = join(sourceRoot, "sources", "registry", "sources.v2.json");
  const packageFile = join(sourceRoot, "package.json");
  const [corpusManifest, sourceRegistry, packageManifest] = await Promise.all([json(corpusManifestFile), json(sourceRegistryFile), json(packageFile)]);
  const assetManifestFiles = (await readdir(assetManifestDirectory, { recursive: true })).filter((file) => file.endsWith(".json")).sort((left, right) => left.localeCompare(right, "it", { numeric: true }));
  const assetManifests = await Promise.all(assetManifestFiles.map((file) => json(join(assetManifestDirectory, file))));
  const assetCollections = { formulas: assetManifests.flatMap(({ formulas }) => formulas), tables: assetManifests.flatMap(({ tables }) => tables), figures: assetManifests.flatMap(({ figures }) => figures) };
  const assetsById = Object.fromEntries(Object.entries(assetCollections).map(([kind, assets]) => [kind, new Map(assets.map((asset) => [asset.id, asset]))]));
  const searchableAssetById = new Map(Object.entries(assetCollections).flatMap(([collection, assets]) => assets.map((asset) => [asset.id, { kind: collection === "formulas" ? "formula" : collection === "tables" ? "table" : "figure", asset }])));
  const unitsByDocument = Object.fromEntries(await Promise.all(documentOrder.map(async (document) => [document, await loadUnits(corpusRoot, document)])));
  const allUnits = documentOrder.flatMap((document) => unitsByDocument[document].map((unit) => publicUnit(document, unit)));
  const corpusFingerprintSha256 = sha256(JSON.stringify({ corpusManifest, unitsByDocument, assetManifests }));
  const generatorFiles = [import.meta.url, new URL("./searchEngine.js", import.meta.url), new URL("./crossReferences.js", import.meta.url)];
  const snapshot = versioned ? sha256(JSON.stringify({
    corpusFingerprintSha256, sourceRegistry, version: packageManifest.version, profile,
    generator: (await Promise.all(generatorFiles.map((file) => readFile(new URL(file))))).map(sha256),
  })) : null;
  const outputBase = snapshot ? join(dataOutput, "snapshots", snapshot) : dataOutput;
  const publicBase = snapshot ? `/data/codes/snapshots/${snapshot}` : "/data/codes";
  const writeData = (file, value) => writeJson(dataOutput, join(outputBase, file), value, precompress);
  const chunkPathByUnit = new Map();
  const documentIndexes = {};
  const chunkInventory = [];
  for (const document of documentOrder) {
    const units = unitsByDocument[document];
    const payload = units.map((unit) => publicUnit(document, unit, profile));
    const keys = assignChunkKeys(payload);
    const groups = new Map();
    for (const unit of payload) {
      const key = keys.get(unit.id);
      const chunkPath = `${publicBase}/${document}/chunks/${key}.json`;
      chunkPathByUnit.set(unit.id, chunkPath);
      const group = groups.get(key) ?? [];
      group.push(unit);
      groups.set(key, group);
    }
    for (const [key, group] of [...groups].sort(([left], [right]) => left.localeCompare(right, "it", { numeric: true }))) {
      const assetIds = new Set(group.flatMap((unit) => [...unit.assets.formulaIds, ...unit.assets.tableIds, ...unit.assets.figureIds, ...unit.blocks.flatMap((block) => block.assetId ? [block.assetId] : [])]));
      const assets = Object.fromEntries(Object.entries(assetsById).map(([kind, lookup]) => [kind, Object.fromEntries([...assetIds].map((id) => lookup.get(id)).filter(Boolean).map((asset) => [asset.id, asset]))]));
      const unitPayload = group;
      const contentFingerprintSha256 = sha256(JSON.stringify({ unitPayload, assets }));
      const chunk = { formatVersion: profile === "reader" ? 3 : 2, structuralCodesVersion: packageManifest.version, schemaVersion: group[0]?.schemaVersion ?? null, document, key, contentFingerprintSha256, units: unitPayload, assets };
      const chunkFile = `${document}/chunks/${key}.json`;
      const written = await writeData(chunkFile, chunk);
      chunkInventory.push({ path: `${publicBase}/${chunkFile}`, document, key, units: group.length, bytes: written.bytes, sha256: written.sha256, contentFingerprintSha256 });
    }
    const summaries = units.map((unit) => unitSummary(document, unit, chunkPathByUnit.get(unit.id)));
    const indexPayload = { formatVersion: 2, structuralCodesVersion: packageManifest.version, document, units: summaries };
    const indexFile = `${document}/index.json`;
    const written = await writeData(indexFile, indexPayload);
    documentIndexes[document] = { ...documentLabels[document], indexPath: `${publicBase}/${indexFile}`, indexFingerprintSha256: written.sha256, units: summaries.length };
  }
  const relations = allUnits.flatMap((unit) => unit.relations.map((relation) => ({ sourceUnitId: unit.id, sourceDocument: unit.document, sourceChunkPath: chunkPathByUnit.get(unit.id), targetUnitId: relation.targetUnitId, targetChunkPath: chunkPathByUnit.get(relation.targetUnitId) ?? null, ...relation })));
  const relationsWritten = await writeData("relations.json", { formatVersion: 2, sourceOfTruth: "explicit-corpus-relations", inferredRelationsIncluded: false, relations });
  const ntcByNumber = new Map(unitsByDocument.ntc2018.map((unit) => [unit.numbering.official, unit]));
  const diagnostics = unitsByDocument.circ2019.flatMap((unit) => { const candidate = ntcByNumber.get(unit.numbering.official.replace(/^C/iu, "")); if (!candidate || unit.relations.some((relation) => relation.targetUnitId === candidate.id)) return []; return [{ kind: "suggested-relation", status: "diagnostic-only-not-canonical", reason: "same-numbering", sourceUnitId: unit.id, targetUnitId: candidate.id, sourceChunkPath: chunkPathByUnit.get(unit.id), targetChunkPath: chunkPathByUnit.get(candidate.id) }]; });
  const diagnosticsWritten = await writeData("relation-diagnostics.json", { formatVersion: 2, warning: "Suggerimenti diagnostici non confermati: non sono usati dalla vista combinata.", suggestions: diagnostics });
  const searchWritten = await writeData("search-index.json", buildSearchIndexPayload(allUnits.map((unit) => ({ id: unit.id, document: unit.document, numbering: unit.numbering.official, title: unit.title, titleBlockId: unit.titleBlockId, chunkPath: chunkPathByUnit.get(unit.id), segments: searchSegments(unit, searchableAssetById) }))));
  const crossReferenceWritten = await writeData("cross-reference-index.json", buildCrossReferenceIndexPayload({ units: allUnits, assetCollections }));
  const manifestationBySourceId = new Map(sourceRegistry.works.flatMap((work) => work.manifestations.map((manifestation) => [manifestation.sourceId, { manifestation, work }])));
  for (const document of documentOrder) {
    const manifestDocument = corpusManifest.documents[document];
    const source = manifestationBySourceId.get(manifestDocument.sourceId);
    if (!source) throw new Error(`sourceId non risolto: ${manifestDocument.sourceId}`);
    Object.assign(documentIndexes[document], { sourceId: manifestDocument.sourceId, sourceUrl: source.manifestation.officialUrl, publicationUrl: source.work.publication.eliUri, localSourcePath: source.manifestation.localFile, sourceSha256: source.manifestation.sha256, pages: manifestDocument.pages, blocks: unitsByDocument[document].reduce((total, unit) => total + unit.blocks.filter((block) => block.text).length, 0) });
  }
  const artifactFingerprintSha256 = sha256(JSON.stringify({ chunkInventory, indexes: documentIndexes, relations: relationsWritten.sha256, diagnostics: diagnosticsWritten.sha256, search: searchWritten.sha256, crossReferences: crossReferenceWritten.sha256 }));
  const manifest = { formatVersion: 2, chunkProfile: profile, generatedAt: corpusManifest.asOf, structuralCodesVersion: packageManifest.version, schemaVersion: allUnits[0]?.schemaVersion ?? null, assetSchemaVersion: assetManifests[0]?.schemaVersion ?? null, status: corpusManifest.status, disclaimer: corpusManifest.disclaimer, corpusFingerprintSha256, generatedArtifactFingerprintSha256: artifactFingerprintSha256, stats: { units: allUnits.length, blocks: allUnits.reduce((total, unit) => total + unit.blocks.filter((block) => block.text).length, 0), explicitRelations: relations.length, proposedRelations: relations.filter((relation) => relation.review.status === "proposed").length, suggestedRelationDiagnostics: diagnostics.length, assetUnits: allUnits.filter((unit) => unit.assets.formulaIds.length > 0 || unit.assets.tableIds.length > 0 || unit.assets.figureIds.length > 0).length, formulas: assetCollections.formulas.length, tables: assetCollections.tables.length, figures: assetCollections.figures.length, chunks: chunkInventory.length }, documents: documentIndexes, relationsPath: `${publicBase}/relations.json`, relationDiagnosticsPath: `${publicBase}/relation-diagnostics.json`, searchIndexPath: `${publicBase}/search-index.json`, crossReferenceIndexPath: `${publicBase}/cross-reference-index.json`, chunks: chunkInventory };
  let copiedFigureBytes = 0;
  const tableCellImages = assetCollections.tables.flatMap((table) => [...table.headers, ...table.rows, ...(table.footerRows ?? [])].flat().flatMap((cell) => cell.image ? [cell.image] : []));
  const imagesByPath = new Map([...assetCollections.figures, ...tableCellImages].map((entry) => [entry.imagePath, entry]));
  for (const image of imagesByPath.values()) {
    const assetRoot = join(sourceRoot, "corpus", "assets");
    const source = await realpath(resolve(assetRoot, image.imagePath));
    if (!contains(assetRoot, source)) throw new Error(`Immagine fuori dagli asset del corpus: ${image.imagePath}`);
    const bytes = await readFile(source);
    await writeArtifact(figureOutput, resolve(figureOutput, image.imagePath), bytes);
    copiedFigureBytes += bytes.length;
  }
  const manifestWritten = await writeJson(dataOutput, join(dataOutput, "manifest.json"), manifest);
  return { manifest, artifactFingerprintSha256, units: allUnits.length, chunks: chunkInventory.length, relations: relations.length, diagnostics: diagnostics.length, manifestBytes: manifestWritten.bytes, figureBytes: copiedFigureBytes };
}

const invokedFile = process.argv[1] ? await realpath(resolve(process.argv[1])).catch(() => null) : null;
if (invokedFile === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    source: { type: "string" }, output: { type: "string" }, assets: { type: "string" },
    profile: { type: "string" }, versioned: { type: "boolean" }, compress: { type: "boolean" },
  } });
  const result = await generateArtifacts({ sourcePackage: values.source, outputDirectory: values.output, assetOutputDirectory: values.assets, profile: values.profile, versioned: values.versioned, precompress: values.compress });
  console.log(`generate-artifacts: ${result.units} unità in ${result.chunks} chunk; ${result.relations} relazioni esplicite; artifact sha256 ${result.artifactFingerprintSha256}`);
}
