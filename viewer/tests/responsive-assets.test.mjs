import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { BlockContent } from "../package-dist/CorpusContent.js";

test("figure e tabelle conservano una larghezza leggibile nel pannello stretto", async () => {
  const [component, tableScroll, styles] = await Promise.all([
    readFile(new URL("../shared/CorpusContent.tsx", import.meta.url), "utf8"),
    readFile(new URL("../shared/TableScroll.tsx", import.meta.url), "utf8"),
    readFile(new URL("../shared/styles.css", import.meta.url), "utf8"),
  ]);

  assert.match(component, /className="figure-scroll"/);
  assert.match(component, /"--scv-figure-scale": displayScale/);
  assert.match(styles, /\.scv-root \.figure-scroll \{[^}]*overflow-x: auto/);
  assert.match(styles, /\.scv-root \.table-asset table \{ width: max\(100%, 744px\)/);
  assert.match(tableScroll, /compactTable \? "table-scroll-compact" : ""/);
  assert.match(styles, /\.scv-root \.table-scroll-compact table \{ width: 100%; min-width: 0; \}/);
  assert.match(styles, /@media \(max-width: 767\.98px\) \{[^]*?\.scv-root \.figure-asset img \{ width: max\(100%, min\(760px, calc\(480px \* var\(--scv-figure-scale\)\)\)\)/);
});

test("solo le tabelle ammesse si adattano quando tutte le celle entrano nella colonna", async () => {
  const { window } = new JSDOM('<style>.table-asset-5-1-iv table { table-layout: fixed; }</style><div id="root"></div>');
  const observers = new Set();
  const globals = {
    window,
    document: window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    },
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  let width = 700;
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { get() { return this.matches(".table-scroll") ? width : 100; } },
    scrollWidth: { get() {
      if (this.matches(".table-scroll")) return this.matches(".table-scroll-fit") ? Math.max(500, width) : 744;
      if (this.closest(".table-asset-c-3-2-ii") && width < 720) return 125;
      if (this.closest(".table-asset-5-1-iv") && !this.closest(".table-scroll-fit-auto")) return 125;
      return 100;
    } },
  });
  const root = createRoot(window.document.querySelector("#root"));
  const table = (officialNumber) => React.createElement(BlockContent, {
    key: officialNumber,
    block: { assetId: officialNumber },
    assets: { formulas: {}, tables: { [officialNumber]: {
      id: officialNumber, officialNumber, headers: [], notes: [],
      rows: [Array.from({ length: 5 }, () => ({ text: "Dato" }))],
    } } },
  });
  const fitted = () => [...window.document.querySelectorAll(".table-scroll-fit")]
    .map((scroll) => scroll.parentElement.querySelector("figcaption strong").textContent);

  try {
    await act(() => root.render([table("4.2.IX (a)"), table("C.3.2.II"), table("4.2.IX (b)"), table("5.1.IV")]));
    assert.deepEqual(fitted(), ["Tab. 4.2.IX (a)", "Tab. 5.1.IV"]);
    assert.ok(window.document.querySelector(".table-asset-5-1-iv .table-scroll-fit-auto"));
    width = 725;
    observers.forEach((resize) => resize());
    assert.deepEqual(fitted(), ["Tab. 4.2.IX (a)", "Tab. C.3.2.II", "Tab. 5.1.IV"]);
    width = 430;
    observers.forEach((resize) => resize());
    assert.deepEqual(fitted(), []);
  } finally {
    await act(() => root.unmount());
    window.close();
    Object.assign(globalThis, previous);
  }
  assert.equal(observers.size, 0);
});
