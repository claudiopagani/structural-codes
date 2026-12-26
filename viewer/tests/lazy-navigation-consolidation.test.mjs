import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isChunkNearRenderedWindow, navigationChunkPaths, navigationChunkWindow, primarySummaryForVisibleUnit, progressiveChunkTargetsForVisibleUnit, scrollTopForTarget } from "../shared/chunkNavigation.js";

const viewerSourceUrl = new URL("../shared/NormativeViewer.tsx", import.meta.url);

function lookupFor(paths) {
  return { chunkPaths: paths, chunkIndexByPath: new Map(paths.map((path, index) => [path, index])) };
}

test("un salto distante monta una finestra previous + target + next senza uscire dai bordi", () => {
  const lookup = lookupFor(["/c0.json", "/c1.json", "/c2.json", "/c3.json", "/c4.json"]);
  assert.deepEqual(navigationChunkWindow(lookup, "/c2.json"), { previous: "/c1.json", target: "/c2.json", next: "/c3.json" });
  assert.deepEqual(navigationChunkPaths(lookup, "/c0.json"), ["/c0.json", "/c1.json"]);
  assert.deepEqual(navigationChunkPaths(lookup, "/c4.json"), ["/c3.json", "/c4.json"]);
  assert.equal(isChunkNearRenderedWindow(lookup, "/c2.json", new Set(["/c1.json"])), true);
  assert.equal(isChunkNearRenderedWindow(lookup, "/c2.json", new Set(["/c0.json", "/c4.json"])), false);
});

test("una unità Circolare autonoma conserva l'ancoraggio NTC per caricare il chunk successivo", () => {
  const primary = { id: "ntc:2.6", chunkPath: "/ntc/2.6.json" };
  const lookup = {
    chunkPaths: ["/ntc/2.5.json", "/ntc/2.6.json", "/ntc/3.json"],
    chunkIndexByPath: new Map([["/ntc/2.5.json", 0], ["/ntc/2.6.json", 1], ["/ntc/3.json", 2]]),
    unitById: new Map([[primary.id, primary]]),
    unitsByChunkPath: new Map([[primary.chunkPath, [{ id: "ntc:2.6.1" }, primary]]]),
  };
  const fallbackAnchors = new Map([["circ:c2.7", primary]]);

  assert.equal(primarySummaryForVisibleUnit(lookup, primary.id, fallbackAnchors), primary);
  assert.equal(primarySummaryForVisibleUnit(lookup, "circ:c2.7", fallbackAnchors), primary);
  assert.deepEqual(progressiveChunkTargetsForVisibleUnit(lookup, "circ:c2.7", fallbackAnchors), { previous: "/ntc/2.5.json", next: "/ntc/3.json" });
  assert.equal(primarySummaryForVisibleUnit(lookup, "circ:missing", fallbackAnchors), null);
  assert.deepEqual(progressiveChunkTargetsForVisibleUnit(lookup, "circ:missing", fallbackAnchors), { previous: null, next: null });
});

test("il target viene montato prima dei vicini e prepend/append preservano target e anchor", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  const start = source.indexOf("const mountPrimaryWindow = useCallback");
  const end = source.indexOf("const requiredCombinedCircPaths", start);
  const mounting = source.slice(start, end);
  assert.ok(mounting.indexOf("await mountPrimaryChunk(summary.chunkPath, replace, false, generation)") < mounting.indexOf("if (window.previous)"));
  assert.match(mounting, /mountPrimaryChunk\(window\.previous, false, true, generation\)/);
  assert.match(mounting, /mountPrimaryChunk\(window\.next, false, false, generation\)/);
  assert.match(source, /if \(preserveAnchor\) preserveActiveScrollAnchor\(generation\)/);
  assert.match(source, /if \(generation === navigationGenerationRef\.current\) preserveActiveScrollAnchor\(generation\)/);
  assert.match(source, /root\.scrollTop \+= nextTop - pendingAnchor\.top/);
  assert.match(source, /pendingAnchor\.generation === navigationGenerationRef\.current/);
  assert.match(source, /top: scrollTopForTarget\(root, target\)/);
});

test("lo scroll tiene conto della ricerca mobile e dei limiti del pannello", () => {
  const mobileSearch = {
    ownerDocument: { defaultView: { getComputedStyle: () => ({ display: "block", visibility: "visible" }) } },
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ bottom: 86 }),
  };
  const pane = {
    parentElement: { querySelectorAll: (selector) => selector === ".scv-mobile-search" ? [mobileSearch] : [] },
    getBoundingClientRect: () => ({ top: 20 }),
    scrollTop: 100, scrollHeight: 500, clientHeight: 200,
  };
  const target = (top) => ({ getBoundingClientRect: () => ({ top }) });
  assert.equal(scrollTopForTarget(pane, target(170)), 174);
  assert.equal(scrollTopForTarget(pane, target(600)), 300);
  assert.equal(scrollTopForTarget(pane, target(-100)), 0);
});

test("il prefetch segue il chunk attivo e non dilata automaticamente la finestra montata", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  const prefetch = source.slice(source.indexOf("if (!lookup || !activeUnitId) return;"), source.indexOf("useLayoutEffect", source.indexOf("if (!lookup || !activeUnitId) return;")));
  assert.match(prefetch, /lookup\.unitById\.get\(activeUnitId\)/);
  assert.match(prefetch, /adjacentChunkPaths\(lookup, active\.chunkPath\)/);
  assert.doesNotMatch(prefetch, /rendered\[0\]|rendered\.at/);
});

test("navigazioni rapide invalidano mount e anchor asincroni precedenti", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  assert.match(source, /const generation = \+\+navigationGenerationRef\.current/);
  assert.match(source, /generation !== navigationGenerationRef\.current/);
  assert.match(source, /pendingScrollAnchorRef\.current = null/);
  assert.doesNotMatch(source, /const generation = replace \? \+\+/);
});

test("anche su viewport strette il testo resta un contenitore scrollabile per il lazy loading", async () => {
  const styles = await readFile(new URL("../shared/styles.css", import.meta.url), "utf8");
  const mobile = styles.slice(styles.indexOf("/* Mobile first"), styles.indexOf("@media (min-width: 992px)"));
  assert.match(styles, /\.scv-text-pane-shell \{[^}]*height: 100%; overflow: hidden;/);
  assert.match(mobile, /\.scv-text-pane \{ height: 100%; min-height: 0; \}/);
  assert.match(styles, /\.scv-root \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(styles, /\.scv-index-pane \{ position: absolute;[^}]*transform: translateX\(-100%\)/);
  assert.match(styles, /\.scv-auxiliary-pane \{ position: absolute;[^}]*transform: translateX\(100%\)/);
  assert.doesNotMatch(styles, /transition: grid-template-columns/);
  assert.doesNotMatch(mobile, /\.scv-(?:index|auxiliary)-pane \{ position: fixed/);
});

test("un capitolo breve alla fine della finestra montata può raggiungere l'inizio del pannello", async () => {
  const [source, styles] = await Promise.all([
    readFile(viewerSourceUrl, "utf8"),
    readFile(new URL("../shared/styles.css", import.meta.url), "utf8"),
  ]);
  assert.match(source, /className=\{`scv-text-flow\$\{hasNext \? " scv-text-flow-has-next" : ""\}`\}/);
  assert.match(styles, /\.scv-text-flow\.scv-text-flow-has-next \{ padding-bottom: 100vh; \}/);
});

test("il lazy loading attiva l’ultima unità quando il viewport è vicino al fondo del chunk", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  const observer = source.slice(source.indexOf("function useVisibleUnitObserver"), source.indexOf("function HighlightedSnippet"));
  assert.match(observer, /root\.scrollTop \+ root\.clientHeight >= root\.scrollHeight/);
  assert.match(observer, /Math\.max\(24, root\.clientHeight \* 0\.5\)/);
  assert.match(observer, /nearEnd\(\) \? positions\[positions\.length - 1\]/);
  assert.match(observer, /root\.addEventListener\("scroll", onScroll, \{ passive: true \}\)/);
  assert.match(observer, /const lastId = orderedIds\[orderedIds\.length - 1\]/);
  assert.doesNotMatch(observer, /scv-structural-anchor/);
});

test("il caricamento progressivo risolve le unità Circolare visibili sul relativo anchor NTC", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  const start = source.indexOf("const navigationRef = useRef");
  const end = source.indexOf("useVisibleUnitObserver", start);
  const progressiveLoading = source.slice(start, end);

  assert.match(progressiveLoading, /primaryAnchorByFallbackId: combinedPlan\.primaryAnchorByFallbackId/);
  assert.match(progressiveLoading, /progressiveChunkTargetsForVisibleUnit\(current\.lookup, unitId, current\.primaryAnchorByFallbackId\)/);
  assert.match(progressiveLoading, /mountPrimaryChunk\(adjacent\.next, false\)/);
});

test("indice, ricerca, cross-reference e history convergono sullo stesso caricamento a finestra", async () => {
  const source = await readFile(viewerSourceUrl, "utf8");
  assert.match(source, /revealSummary\(unit, !nearMountedWindow, generation\)/);
  assert.match(source, /selectSearchResult/);
  assert.match(source, /navigateViewerTarget\(viewerTargetForReference\(reference\), "push"\)/);
  assert.match(source, /navigateViewerTarget\(target, "none", nextMode\)/);
  assert.match(source, /mountPrimaryWindow\(summary, replace, generation\)/);
  assert.match(source, /mountPrimaryWindow\(target, replace, generation\)/);
  assert.match(source, /mountPrimaryWindow\(anchor, replace, generation\)/);
  assert.match(source, /matchingPrimarySummary\(requestedCirc, lookup\)/);
  assert.match(source, /scrollRequestRef\.current = \{ kind: "unit", unitId: matchingPrimary\.id \}/);
});

test("finestre sovrapposte non causano doppi fetch nella cache di sessione", async () => {
  const { loadChunk } = await import("../package-dist/corpusData.js");
  const lookup = lookupFor(["/c0.json", "/c1.json", "/c2.json", "/c3.json", "/c4.json"]);
  const originalFetch = globalThis.fetch;
  const requests = new Map();
  globalThis.fetch = async (path) => {
    requests.set(path, (requests.get(path) ?? 0) + 1);
    return new Response(JSON.stringify({ formatVersion: 2, document: "ntc2018", units: [], assets: {} }), { status: 200 });
  };
  try {
    const prefix = `/consolidation-${process.pid}-${Date.now()}`;
    const paths = lookup.chunkPaths.map((path) => `${prefix}${path}`);
    const scopedLookup = lookupFor(paths);
    await Promise.all([
      ...navigationChunkPaths(scopedLookup, paths[2]).map((path) => loadChunk(path, "")),
      ...navigationChunkPaths(scopedLookup, paths[3]).map((path) => loadChunk(path, "")),
    ]);
    assert.equal(requests.size, 4);
    assert.deepEqual([...requests.values()], [1, 1, 1, 1]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("errori locali, permalink malformati e Worker assente degradano senza abbattere il viewer", async () => {
  const [viewer, searchClient] = await Promise.all([
    readFile(viewerSourceUrl, "utf8"),
    readFile(new URL("../shared/searchClient.ts", import.meta.url), "utf8"),
  ]);
  assert.match(viewer, /renderedChunkPathsRef\.current\.size === 0/);
  assert.match(viewer, /Il chunk precedente non è disponibile; il target resta consultabile/);
  assert.match(viewer, /Il target richiesto non esiste nel documento corrente/);
  assert.match(viewer, /Il blocco o asset richiesto non esiste/);
  assert.doesNotMatch(viewer, /mountPrimaryChunk\(adjacent\.previous, false, true\)\.catch\(\(\) => setLoadError/);
  assert.match(searchClient, /typeof Worker === "undefined"/);
  assert.match(searchClient, /try \{\s*worker = new Worker/s);
  assert.match(searchClient, /activeWorker\.terminate\(\)/);
  const { targetFromUrl } = await import("../package-dist/permalinks.js");
  assert.equal(targetFromUrl(new URL("https://example.test/?asset=missing")), null);
  assert.deepEqual(targetFromUrl(new URL("https://example.test/?unit=known&asset=missing&assetKind=invalid")), { kind: "asset", unitId: "known", assetId: "missing", assetKind: undefined });
});
