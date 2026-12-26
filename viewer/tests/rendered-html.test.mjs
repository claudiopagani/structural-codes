import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: handler } = await import(workerUrl.href);
  return handler(new Request("http://localhost/", { headers: { accept: "text/html" } }));
}

async function dataJson(path) {
  return JSON.parse(
    await readFile(new URL(`../public${path}`, import.meta.url), "utf8"),
  );
}

test("renderizza il viewer comparato come unica superficie applicativa", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/iu);
  const html = await response.text();
  assert.match(html, /<title>structural-codes<\/title>/iu);
  assert.match(html, /NTC 2018 \+ Circolare/);
  assert.match(html, /Circolare 7\/2019/);
  assert.match(html, /Solo NTC 2018/);
  assert.match(html, /Solo Circolare 7\/2019/);
  assert.match(html, /NTC 2018 \+ Circolare 7\/2019/);
  assert.match(html, /class=\"scv-mode-button/);
  assert.doesNotMatch(html, /Piano di chiusura|Lettura comparata|Accetta il blocco|Richiede correzione/);
});

test("gli artefatti lazy coincidono con corpus, asset e relazioni canonici", async () => {
  const manifest = await dataJson("/data/codes/manifest.json");
  const core = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.formatVersion, 2);
  assert.equal(manifest.structuralCodesVersion, core.version);
  assert.equal(manifest.chunkProfile, "reader");
  assert.match(manifest.searchIndexPath, /^\/data\/codes\/snapshots\/[a-f0-9]{64}\/search-index\.json$/u);
  assert.equal(manifest.schemaVersion, "2.0.0-alpha.3");
  assert.equal(manifest.stats.units, 1745);
  assert.equal(manifest.stats.blocks, 11057);
  assert.equal(manifest.stats.explicitRelations, 302);
  assert.equal(manifest.stats.suggestedRelationDiagnostics, 233);
  assert.equal(manifest.stats.assetUnits, 436);
  assert.equal(manifest.stats.formulas, 890);
  assert.equal(manifest.stats.tables, 219);
  assert.equal(manifest.stats.figures, 205);
  assert.ok(Buffer.byteLength(JSON.stringify(manifest)) < 75_000);

  const indexes = await Promise.all([
    dataJson(manifest.documents.ntc2018.indexPath),
    dataJson(manifest.documents.circ2019.indexPath),
  ]);
  assert.deepEqual(indexes.map(({ units }) => units.length), [1055, 690]);
  const summaries = indexes.flatMap(({ units }) => units);
  const chunkPaths = [...new Set(summaries.map(({ chunkPath }) => chunkPath))];
  assert.equal(chunkPaths.length, manifest.stats.chunks);

  const chunks = new Map(
    await Promise.all(
      chunkPaths.map(async (path) => {
        const bytes = await readFile(new URL(`../public${path}`, import.meta.url));
        assert.ok(bytes.length <= 1_500_000, `${path} supera la soglia di chunk`);
        const chunk = JSON.parse(bytes.toString("utf8"));
        assert.equal(chunk.formatVersion, 3);
        assert.equal(chunk.units.some((unit) => unit.blocks.some((block) => block.text?.raw !== undefined)), false);
        assert.equal(chunk.units.some((unit) => unit.blocks.some((block) => block.evidence?.transformations !== undefined)), false);
        return [path, chunk];
      }),
    ),
  );
  for (const summary of summaries) {
    const chunk = chunks.get(summary.chunkPath);
    assert.ok(chunk?.units.some((unit) => unit.id === summary.id));
  }
  const c8742Summary = summaries.find((summary) => summary.id === "urn:structural-codes:it:unit:circ2019:c8.7.4.2");
  assert.ok(c8742Summary);
  const c8742 = chunks.get(c8742Summary?.chunkPath)?.units.find((unit) => unit.id === c8742Summary.id);
  assert.equal(c8742?.title, "CRITERI PER GLI INTERVENTI DI CONSOLIDAMENTO DEGLI EDIFICI IN CALCESTRUZZO");
  assert.deepEqual(c8742?.blocks.map((block) => block.kind), ["heading", "paragraph"]);
  assert.ok(c8742.blocks.every((block) => Number.isInteger(block.evidence.pdfPage)));
  const units = [...chunks.values()].flatMap(({ units }) => units);
  assert.equal(units.length, 1745);
  assert.equal(
    units.every((unit) => unit.review.status === (unit.id === "urn:structural-codes:it:unit:circ2019:c8.7.4.2" ? "draft" : "verified")),
    true,
  );

  const assets = { formulas: new Map(), tables: new Map(), figures: new Map() };
  for (const chunk of chunks.values()) {
    for (const kind of Object.keys(assets)) {
      for (const asset of Object.values(chunk.assets[kind])) assets[kind].set(asset.id, asset);
    }
  }
  assert.deepEqual(
    Object.fromEntries(Object.entries(assets).map(([kind, values]) => [kind, values.size])),
    { formulas: 890, tables: 219, figures: 205 },
  );

  const relations = await dataJson(manifest.relationsPath);
  assert.equal(relations.sourceOfTruth, "explicit-corpus-relations");
  assert.equal(relations.inferredRelationsIncluded, false);
  assert.equal(relations.relations.length, 302);
  assert.equal(relations.relations.every(({ review }) => review.status === "proposed"), true);
  const unitIds = new Set(units.map(({ id }) => id));
  assert.equal(relations.relations.every(({ sourceUnitId, targetUnitId }) => unitIds.has(sourceUnitId) && unitIds.has(targetUnitId)), true);

  const diagnostics = await dataJson(manifest.relationDiagnosticsPath);
  assert.equal(diagnostics.suggestions.length, 233);
  assert.equal(diagnostics.suggestions.every(({ status }) => status === "diagnostic-only-not-canonical"), true);

  for (const figure of assets.figures.values()) {
    const image = await readFile(new URL(`../public/assets/${figure.imagePath}`, import.meta.url));
    assert.equal(createHash("sha256").update(image).digest("hex"), figure.sha256);
  }
});

test("l'indice di ricerca ha varianti HTTP lossless Brotli e gzip", async () => {
  const manifest = await dataJson("/data/codes/manifest.json");
  const original = new URL(`../public${manifest.searchIndexPath}`, import.meta.url);
  const [bytes, compressedBr, compressedGzip] = await Promise.all([
    readFile(original), readFile(new URL(`${original.href}.br`)), readFile(new URL(`${original.href}.gz`)),
  ]);
  assert.deepEqual(brotliDecompressSync(compressedBr), bytes);
  assert.deepEqual(gunzipSync(compressedGzip), bytes);
  assert.ok(compressedBr.length < bytes.length && compressedGzip.length < bytes.length);
});
