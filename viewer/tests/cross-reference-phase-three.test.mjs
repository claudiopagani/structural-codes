import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { BlockContent, renderInlineSegments } from "../package-dist/CorpusContent.js";
import { createCrossReferenceLookup, findCrossReferences, resolveCrossReference } from "../shared/crossReferences.js";

const viewerSourceUrl = new URL("../shared/NormativeViewer.tsx", import.meta.url);
const contentSourceUrl = new URL("../shared/CorpusContent.tsx", import.meta.url);
const toolsSourceUrl = new URL("../shared/ReferenceTools.tsx", import.meta.url);

async function dataJson(path) {
  return JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), "utf8"));
}

test("C7.3.4.1 collega tutti i riferimenti LaTeX preservando la notazione", async () => {
  const unit = JSON.parse(await readFile(new URL("../../corpus/units/circ2019/c7.3.4.1.json", import.meta.url), "utf8"));
  const markup = unit.blocks.filter((block) => block.blockId !== unit.titleBlockId).map((block) => renderToStaticMarkup(React.createElement(BlockContent, {
    block, assets: null, sourceUnitId: unit.id, sourceDocument: "circ2019",
  }))).join("");
  const document = new JSDOM(markup).window.document;
  const buttons = [...document.querySelectorAll("button.scv-cross-reference")];
  assert.deepEqual(buttons.map((button) => [button.dataset.scvReferenceNumber, button.dataset.scvReferenceDocument]), [
    ["3.2.3.6", ""], ["3.2.3.6", "circ2019"], ["3.2.3.6", "circ2019"], ["7.2.6", ""],
  ]);
  assert.deepEqual(buttons.map((button) => button.querySelector(".inline-math")?.title), [
    "§ 3.2.3.6", "§ C3.2.3.6", "§ C3.2.3.6", "§ 7.2.6",
  ]);
  assert.equal(document.querySelectorAll(".inline-math .katex").length, 4);
  const manifest = await dataJson("/data/codes/manifest.json");
  const lookup = createCrossReferenceLookup(await dataJson(manifest.crossReferenceIndexPath));
  assert.deepEqual(buttons.map((button) => resolveCrossReference(lookup, {
    kind: button.dataset.scvReferenceKind, number: button.dataset.scvReferenceNumber,
    documentHint: button.dataset.scvReferenceDocument || null,
  }, "circ2019")?.unit.id), [
    "urn:structural-codes:it:unit:ntc2018:3.2.3.6", "urn:structural-codes:it:unit:circ2019:c3.2.3.6",
    "urn:structural-codes:it:unit:circ2019:c3.2.3.6", "urn:structural-codes:it:unit:ntc2018:7.2.6",
  ]);
});

test("le espressioni matematiche con riferimenti parziali non diventano link", () => {
  const segments = [
    { kind: "math", value: "q", latex: "q" },
    { kind: "math", value: "fcd", latex: "f_{cd}" },
    { kind: "math", value: "x = 7.2.6", latex: "x=7.2.6" },
  ];
  const context = { sourceUnitId: "test", sourceDocument: "circ2019" };
  const markup = renderToStaticMarkup(React.createElement("p", null, renderInlineSegments(segments, context)));
  assert.doesNotMatch(markup, /scv-cross-reference/);
  const withoutContext = renderToStaticMarkup(React.createElement("p", null, renderInlineSegments([{ kind: "math", value: "§ 7.2.6", latex: "\\S 7.2.6" }])));
  assert.doesNotMatch(withoutContext, /scv-cross-reference/);
});

test("riconosce riferimenti a unità, formule, tabelle e figure senza sovrapposizioni", () => {
  const references = findCrossReferences("Vedere §7.3.3.3, C7.3.3.2, Tab. 7.3.III, Fig. 7.3.1 e formula [7.3.4].");
  assert.deepEqual(references.map(({ kind, number, documentHint }) => ({ kind, number, documentHint })), [
    { kind: "unit", number: "7.3.3.3", documentHint: null },
    { kind: "unit", number: "7.3.3.2", documentHint: "circ2019" },
    { kind: "table", number: "7.3.III", documentHint: null },
    { kind: "figure", number: "7.3.1", documentHint: null },
    { kind: "formula", number: "7.3.4", documentHint: null },
  ]);
  assert.deepEqual(findCrossReferences("Confrontare §3.2 e C7.3, ma non il valore 3.2.").map(({ number, documentHint }) => ({ number, documentHint })), [
    { number: "3.2", documentHint: null },
    { number: "7.3", documentHint: "circ2019" },
  ]);
  assert.deepEqual(findCrossReferences("Vedere al paragrafo C.7.11.3.1.2.2.").map(({ text, number, documentHint }) => ({ text, number, documentHint })), [
    { text: "C.7.11.3.1.2.2", number: "7.11.3.1.2.2", documentHint: "circ2019" },
  ]);
  assert.deepEqual(findCrossReferences("espressione C.3.4.1.").map(({ text, kind, number, documentHint }) => ({ text, kind, number, documentHint })), [
    { text: "C.3.4.1", kind: "unit", number: "3.4.1", documentHint: "circ2019" },
  ]);
  assert.deepEqual(findCrossReferences("vedasi la Figura C.3.4.7.").map(({ text, kind, number, documentHint }) => ({ text, kind, number, documentHint })), [
    { text: "Figura C.3.4.7", kind: "figure", number: "3.4.7", documentHint: "circ2019" },
  ]);
  assert.deepEqual(findCrossReferences("Vedere le Tabelle C4.2.XII.a, C4.2.XII.d e C4.2.XVI.b.").map(({ text, kind, number, documentHint }) => ({ text, kind, number, documentHint })), [
    { text: "Tabelle C4.2.XII.a", kind: "table", number: "4.2.XII.a", documentHint: "circ2019" },
    { text: "C4.2.XII.d", kind: "table", number: "4.2.XII.d", documentHint: "circ2019" },
    { text: "C4.2.XVI.b", kind: "table", number: "4.2.XVI.b", documentHint: "circ2019" },
  ]);
  assert.deepEqual(findCrossReferences("Le Tab. 4.5.Ia-b riportano due classificazioni.").map(({ text, kind, number }) => ({ text, kind, number })), [
    { text: "Tab. 4.5.Ia", kind: "table", number: "4.5.Ia" },
    { text: "b", kind: "table", number: "4.5.Ib" },
  ]);
});

test("i rimandi plurali di NTC 4.5.1 collegano anche 11.1", async () => {
  const unit = JSON.parse(await readFile(new URL("../../corpus/units/ntc2018/4.5.1.json", import.meta.url), "utf8"));
  const paragraph = unit.blocks.find((block) => block.text?.normalized?.includes("§§ 4.6 o 11.1"));
  assert.ok(paragraph);
  assert.deepEqual(findCrossReferences(paragraph.text.normalized).map(({ number }) => number), ["4.6", "11.1"]);
  assert.deepEqual(findCrossReferences("Vedere §§ 4.6 e 11.1, ma il valore 2.5 resta un numero.").map(({ number }) => number), ["4.6", "11.1"]);
  const markup = renderToStaticMarkup(React.createElement(BlockContent, {
    block: paragraph, assets: null, sourceUnitId: unit.id, sourceDocument: "ntc2018",
  }));
  const buttons = [...new JSDOM(markup).window.document.querySelectorAll("button.scv-cross-reference")];
  assert.deepEqual(buttons.map((button) => button.dataset.scvReferenceNumber), ["4.6", "11.1"]);
  const manifest = await dataJson("/data/codes/manifest.json");
  const lookup = createCrossReferenceLookup(await dataJson(manifest.crossReferenceIndexPath));
  assert.deepEqual(buttons.map((button) => resolveCrossReference(lookup, {
    kind: button.dataset.scvReferenceKind, number: button.dataset.scvReferenceNumber,
    documentHint: button.dataset.scvReferenceDocument || null,
  }, "ntc2018")?.unit.numbering), ["4.6", "11.1"]);
});

test("l'indice derivato risolve target e backlink senza caricare chunk", async () => {
  const manifest = await dataJson("/data/codes/manifest.json");
  const index = await dataJson(manifest.crossReferenceIndexPath);
  const lookup = createCrossReferenceLookup(index);
  assert.equal(index.formatVersion, 1);
  assert.equal(index.units.length, 1745);
  assert.ok(index.assets.length > 100);
  assert.ok(index.backlinks.length > 500);
  // Includes every officially numbered asset so exact canonical lookup does
  // not depend on whether corpus prose happens to create a backlink.
  assert.ok((await stat(new URL(`../public${manifest.crossReferenceIndexPath}`, import.meta.url))).size < 1_200_000);
  const unit = resolveCrossReference(lookup, { kind: "unit", number: "7.3.3.3", documentHint: null }, "ntc2018");
  assert.equal(unit?.unit.numbering, "7.3.3.3");
  assert.ok([...lookup.backlinksByTarget.keys()].some((key) => key.startsWith("unit:")));
  const asset = index.assets[0];
  const resolvedAsset = resolveCrossReference(lookup, { kind: asset.kind, number: asset.officialNumber.replace(/^C/iu, ""), documentHint: asset.officialNumber.startsWith("C") ? "circ2019" : null }, lookup.unitById.get(asset.unitId).document);
  assert.equal(resolvedAsset?.asset?.id, asset.id);
});

test("linkificazione, preview e navigazione lazy restano fuori dal documento memoizzato", async () => {
  const [viewer, content, tools, styles] = await Promise.all([readFile(viewerSourceUrl, "utf8"), readFile(contentSourceUrl, "utf8"), readFile(toolsSourceUrl, "utf8"), readFile(new URL("../shared/styles.css", import.meta.url), "utf8")]);
  assert.match(content, /findCrossReferences\(value\)/);
  assert.match(content, /className="scv-cross-reference"/);
  assert.match(viewer, /onPointerOver=\{handleDocumentPointerOver\}/);
  assert.match(viewer, /const referencePreviewRequestRef = useRef\(0\)/);
  assert.match(viewer, /if \(requestId !== referencePreviewRequestRef\.current\) return/);
  assert.match(viewer, /const clearReferencePreview = useCallback/);
  assert.match(viewer, /clearReferencePreview\(\)/);
  assert.match(viewer, /<ReferencePreview preview=\{referencePreview\}/);
  assert.match(tools, /data-scv-reference-preview/);
  assert.match(tools, /preview\.interactive \? "dialog" : "tooltip"/);
  assert.match(viewer, /lastPointerTypeRef\.current === "touch"/);
  assert.match(viewer, /showReferencePreview\(element, true\)/);
  assert.match(viewer, /const spaceBelow = Math\.max\(0, window\.innerHeight - bounds\.bottom - 19\)/);
  assert.match(viewer, /const placement(?:\s*:\s*"above" \| "below")? = spaceBelow >= spaceAbove \? "below" : "above"/);
  assert.match(viewer, /const top = placement === "below" \? bounds\.bottom \+ 7 : bounds\.top - 7/);
  assert.match(tools, /preview\.placement === "above" \? "is-above"/);
  assert.match(styles, /\.scv-reference-preview \{ position: fixed;/);
  assert.match(styles, /\.scv-reference-preview\.is-above \{ transform: translateY\(-100%\); \}/);
  assert.doesNotMatch(styles, /\.scv-reference-preview \{ top: auto !important/);
  assert.match(viewer, /scrollViewerTarget\(textPaneRef\.current, target\)/);
  assert.match(viewer, /await revealSummary\(summary/);
  assert.match(viewer, /loadDocumentIndex\(manifest, targetDocument, dataBaseUrl\)/);
  const documentComponent = viewer.slice(viewer.indexOf("const DocumentContent = memo"), viewer.indexOf("interface GlobalScrollEntry"));
  assert.doesNotMatch(documentComponent, /activeUnitId|citationSelection|referencePreview/);
});

test("la barra azioni e il pannello backlink non sono montati nel viewer", async () => {
  const viewer = await readFile(viewerSourceUrl, "utf8");
  assert.doesNotMatch(viewer, /<CitationActions|<BacklinkPanel|toggleBacklinks/);
  assert.doesNotMatch(viewer, /backlinksByTarget\.get\(`unit:\$\{activeUnitId\}`\)/);
  assert.match(viewer, /data-scv-copy-link/);
  assert.match(viewer, /Link copiato negli appunti/);
});

test("permalink granulari e citazioni sono stabili", async () => {
  const { citationForTarget, targetFromUrl, urlForViewerTarget } = await import("../package-dist/permalinks.js");
  const unitId = "urn:structural-codes:it:unit:ntc2018:7.3.3.3";
  const block = { kind: "block", unitId, blockId: "ntc2018-7.3.3.3-p1" };
  const blockUrl = urlForViewerTarget("https://example.test/viewer?mode=circ", "ntc", "combined", block);
  assert.deepEqual(targetFromUrl(blockUrl), block);
  for (const assetKind of ["formula", "table", "figure"]) {
    const asset = { kind: "asset", unitId, assetId: `${assetKind}:7.3.1`, assetKind };
    const assetUrl = urlForViewerTarget(blockUrl, "combined", "combined", asset);
    assert.deepEqual(targetFromUrl(assetUrl), asset);
    assert.equal(assetUrl.searchParams.has("mode"), false);
  }
  const formulaUrl = urlForViewerTarget(blockUrl, "combined", "combined", { kind: "asset", unitId, assetId: "formula:7.3.1", assetKind: "formula" });
  assert.match(citationForTarget({ documentLabel: "NTC 2018", unitNumber: "7.3.3.3", targetLabel: "Formula 7.3.1", permalink: formulaUrl.href }), /NTC 2018, § 7\.3\.3\.3, Formula 7\.3\.1 — https:/u);
});

test("history, permalink copiabili e modalità usano il percorso di navigazione condiviso", async () => {
  const viewer = await readFile(viewerSourceUrl, "utf8");
  const permalinks = await readFile(new URL("../shared/permalinks.ts", import.meta.url), "utf8");
  assert.match(permalinks, /window\.history\[`\$\{action\}State`\]/);
  assert.match(viewer, /window\.addEventListener\("popstate", onPopState\)/);
  assert.match(viewer, /navigateViewerTarget\(viewerTargetForReference\(reference\), "push"\)/);
  assert.match(viewer, /navigator\.clipboard\?\.writeText/);
  assert.match(viewer, /urlForViewerTarget\(window\.location\.href, linkMode, defaultMode, target\)\.href/);
  assert.match(viewer, /Link copiato negli appunti/);
  assert.match(viewer, /mode === "combined" \|\| documentForMode\(mode\) === targetDocument/);
  assert.match(viewer, /targetDocument === "ntc2018" \? "ntc" : "circ"/);
});

test("l'indice cross-reference resta lazy e indipendente dal worker di ricerca", async () => {
  const viewer = await readFile(viewerSourceUrl, "utf8");
  const startup = viewer.slice(viewer.indexOf("loadManifest(dataBaseUrl)"), viewer.indexOf("const ensureRelations"));
  assert.doesNotMatch(startup, /loadCrossReferenceIndex/);
  assert.match(viewer, /const ensureCrossReferenceIndex = useCallback/);
  assert.match(viewer, /resolveReferenceElement/);
  assert.match(viewer, /showReferencePreview/);
  assert.match(await readFile(new URL("../shared/searchWorker.js", import.meta.url), "utf8"), /createSearchEngine/);
});
