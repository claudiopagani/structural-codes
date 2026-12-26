import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyInventory } from "../../scripts/lib/release-inventory.mjs";

const testsRoot = dirname(fileURLToPath(import.meta.url));
const viewerRoot = dirname(testsRoot);
const repositoryRoot = dirname(viewerRoot);
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

function packPreview(cwd) {
  const npmExecPath = process.env.npm_execpath;
  const result = spawnSync(npmExecPath ? process.execPath : npmCommand,
    npmExecPath ? [npmExecPath, "pack", "--dry-run", "--json"] : ["pack", "--dry-run", "--json"],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `npm pack ha restituito ${result.status}`);
  return JSON.parse(result.stdout)[0].files.map(({ path }) => path);
}

test("i tarball rispettano il boundary core/viewer", async () => {
  const [rootPackage, viewerPackage] = await Promise.all([
    readFile(join(repositoryRoot, "package.json"), "utf8").then(JSON.parse),
    readFile(join(viewerRoot, "package.json"), "utf8").then(JSON.parse),
  ]);
  const rootFiles = packPreview(repositoryRoot);
  const viewerFiles = packPreview(viewerRoot);
  const requiredViewerFiles = [
    "LICENSE", "NOTICE",
    "package-dist/NormativeViewer.js", "package-dist/NormativeViewer.d.ts",
    "package-dist/annotations/index.js", "package-dist/annotations/index.d.ts",
    "package-dist/corpusData.js", "package-dist/corpusData.d.ts",
    "package-dist/styles.css", "package-dist/generate-artifacts.mjs", "package-dist/generate-artifacts-cli.mjs",
  ];

  assert.equal(rootFiles.some((path) => path.startsWith("viewer/")), false);
  assert.equal(rootFiles.some((path) => path.startsWith("dist/solvers/")), false);
  assert.equal(Object.keys(rootPackage.exports).some((path) => path.startsWith("./solvers/")), false);
  for (const path of requiredViewerFiles) assert.equal(viewerFiles.includes(path), true, `file pubblico assente: ${path}`);
  assert.equal(viewerPackage.bin["structural-codes-viewer"], "./package-dist/generate-artifacts-cli.mjs");
  assert.equal(viewerPackage.exports["./generate-artifacts"], "./package-dist/generate-artifacts.mjs");
  assert.equal(viewerFiles.some((path) => path.includes("corpus/units/") || path.includes("corpus/assets/")), false);
  assert.equal(viewerFiles.some((path) => path.includes("pdfjs-dist") || path.startsWith("worker/") || path.startsWith("app/")), false);
  assert.equal(viewerFiles.some((path) => /server\/|chatntc|embedding|semantic|AISettings|LocalAIConfiguration|LocalChatTransport|providerRegistry/iu.test(path)), false);
  assert.equal(Object.keys(viewerPackage.exports).some((path) => /chatntc|ai|semantic/iu.test(path)), false);
  assert.deepEqual(viewerPackage.peerDependencies, { react: "^19.0.0", "react-dom": "^19.0.0" });
  assert.equal(Object.prototype.hasOwnProperty.call(viewerPackage.dependencies, "pdfjs-dist"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(viewerPackage.dependencies, "next"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(viewerPackage.dependencies, "vinext"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(viewerPackage.dependencies, "@cloudflare/vite-plugin"), false);
  assert.equal(rootPackage.dependencies.react, undefined);
});

test("l'inventario accetta stable e RC e richiede la versione corrispondente", () => {
  for (const version of ["1.0.0", "1.0.0-rc.1"]) {
    const manifest = { name: "structural-codes", version };
    const record = { ...manifest, files: [{ path: "dist/index.js" }] };
    assert.deepEqual(verifyInventory(record, "pack", manifest, ["dist/index.js"]), ["dist/index.js"]);
    assert.throws(() => verifyInventory(record, "pack", { ...manifest, version: "0.1.0" }, []), /package inatteso/);
    assert.throws(() => verifyInventory({ ...record, files: [{ path: "dist/solvers/index.js" }] }, "pack", manifest, []), /file vietati/);
  }
});

test("il core React-free non è una dipendenza inversa del package viewer", async () => {
  const [rootPackage, generator, viewerSource, viewerStyles] = await Promise.all([
    readFile(join(repositoryRoot, "package.json"), "utf8").then(JSON.parse),
    readFile(join(viewerRoot, "shared", "generate-artifacts.mjs"), "utf8"),
    readFile(join(viewerRoot, "shared", "NormativeViewer.tsx"), "utf8"),
    readFile(join(viewerRoot, "package-dist", "styles.css"), "utf8"),
  ]);
  assert.equal(rootPackage.dependencies["structural-codes-viewer"], undefined);
  assert.doesNotMatch(generator, /\.\.\/strutture-normative|\.\.\/structural-codes/iu);
  assert.doesNotMatch(viewerSource, /pdfjs-dist|source-pdf|vinext|cloudflare/iu);
  assert.match(viewerSource, /export interface AuxiliaryPanelContext/);
  assert.match(viewerSource, /auxiliaryPanel\?: AuxiliaryPanel/);
  assert.match(viewerSource, /annotationStore\?: AnnotationStore/);
  assert.doesNotMatch(viewerSource, /ChatNTC|AISettings|LocalChatTransport|DeepSeekAdapter|OpenAIAdapter|AnthropicAdapter|GeminiAdapter/u);
  assert.match(viewerStyles, /^@import "katex\/dist\/katex\.min\.css";/u);
});
