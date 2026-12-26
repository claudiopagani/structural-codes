import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const viewerRoot = new URL("../", import.meta.url);
const repositoryRoot = new URL("../../", import.meta.url);
const repositoryDirectory = fileURLToPath(repositoryRoot);
const { devDependencies } = JSON.parse(await readFile(new URL("package.json", viewerRoot), "utf8"));
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

function npm(args, cwd) {
  const npmExecPath = process.env.npm_execpath;
  const result = spawnSync(npmExecPath ? process.execPath : npmCommand, npmExecPath ? [npmExecPath, ...args] : args,
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(`npm ${args.join(" ")} ha restituito ${result.status}`);
  }
  return result.stdout;
}

const [, , corePack, viewerPack] = process.argv;
if (!corePack && !viewerPack) {
  console.log(npm(["run", "release:verify:packages"], repositoryDirectory));
  process.exit(0);
}
if (!corePack || !viewerPack) throw new Error("Specificare entrambi i tarball, core e viewer.");

const temporaryRoot = await mkdtemp(join(await realpath(tmpdir()), "structural-codes-viewer-consumer-"));
let server;
try {
  const consumer = join(temporaryRoot, "consumer");
  await mkdir(join(consumer, "app"), { recursive: true });
  await writeFile(join(consumer, "package.json"), JSON.stringify({
    name: "scv-clean-consumer",
    private: true,
    scripts: {
      build: "next build",
      "generate:corpus": "structural-codes-viewer --profile reader --versioned",
    },
    dependencies: {
      "structural-codes": `file:${resolve(corePack)}`,
      "structural-codes-viewer": `file:${resolve(viewerPack)}`,
      next: devDependencies.next,
      react: devDependencies.react,
      "react-dom": devDependencies["react-dom"],
    },
    devDependencies: Object.fromEntries(["typescript", "@types/node", "@types/react", "@types/react-dom"].map((name) => [name, devDependencies[name]])),
  }, null, 2));
  await writeFile(join(consumer, "app", "layout.tsx"), `import "structural-codes-viewer/styles.css";\nexport default function RootLayout({ children }: { children: React.ReactNode }) { return <html lang="it"><body>{children}</body></html>; }\n`);
  await writeFile(join(consumer, "app", "viewer-client.tsx"), `"use client";
import { NormativeViewer, type AuxiliaryPanelContext } from "structural-codes-viewer";
import { IndexedDbAnnotationStore, type AnnotationStore } from "structural-codes-viewer/annotations";
const annotationStore: AnnotationStore = new IndexedDbAnnotationStore({ name: "consumer-smoke" });
function Tools({ context }: { context: AuxiliaryPanelContext }) { return <aside><button onClick={context.close}>Chiudi</button><span>{context.currentUnit?.numbering}</span></aside>; }
export function PublicViewerApiSmoke() { return <NormativeViewer defaultMode="combined" dataBaseUrl="/data/codes" annotationStore={annotationStore} auxiliaryPanel={(context) => <Tools context={context} />} auxiliaryPanelModes={["ntc", "circ", "combined"]} />; }
`);
  await writeFile(join(consumer, "app", "page.tsx"), `import { PublicViewerApiSmoke } from "./viewer-client";
export default function Page() { return <PublicViewerApiSmoke />; }
`);
  await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, jsx: "preserve", module: "esnext", moduleResolution: "bundler", noEmit: true, allowJs: false }, include: ["**/*.ts", "**/*.tsx"] }, null, 2));
  await writeFile(join(consumer, "next.config.mjs"), "export default {};\n");
  npm(["install", "--ignore-scripts", "--no-audit", "--no-fund"], consumer);
  const consumerAsset = join(consumer, "public", "assets", "consumer.txt");
  await mkdir(join(consumer, "public", "assets"), { recursive: true });
  await writeFile(consumerAsset, "Risorsa del consumer");
  const generationOutput = npm(["run", "generate:corpus"], consumer);
  const manifestPath = join(consumer, "public", "data", "codes", "manifest.json");
  const generatedManifest = await readFile(manifestPath, "utf8").then(JSON.parse).catch((cause) => {
    throw new Error(`Manifest assente o illeggibile dopo generate:corpus: ${manifestPath}\n${generationOutput}`, { cause });
  });
  assert.equal(generatedManifest.formatVersion, 2);
  assert.equal(generatedManifest.chunkProfile, "reader");
  assert.equal(await readFile(consumerAsset, "utf8"), "Risorsa del consumer");
  npm(["run", "build"], consumer);
  server = spawn(process.execPath, [join(consumer, "node_modules", "next", "dist", "bin", "next"), "start", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: consumer, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  let serverOutput = "";
  let serverError;
  server.stdout.on("data", (data) => { serverOutput += data; });
  server.stderr.on("data", (data) => { serverOutput += data; });
  server.on("error", (error) => { serverError = error; });
  let baseUrl;
  for (let attempt = 0; attempt < 150 && server.exitCode === null && !serverError; attempt += 1) {
    baseUrl = serverOutput.match(/http:\/\/127\.0\.0\.1:[1-9]\d*/u)?.[0];
    if (baseUrl && /Ready in/u.test(serverOutput)) break;
    await delay(100);
  }
  if (!baseUrl || !/Ready in/u.test(serverOutput)) throw new Error(`Avvio del consumer fallito: ${serverError ?? serverOutput}`);
  await writeFile(join(consumer, "consumer.mjs"), `
import assert from "node:assert/strict";
import { IndexedDbAnnotationStore } from "structural-codes-viewer/annotations";
import { loadManifest, loadDocumentIndex, loadChunk } from "structural-codes-viewer/corpus-data";
assert.equal(typeof new IndexedDbAnnotationStore().listAnnotations, "function");
const baseUrl = process.argv[2];
const dataUrl = baseUrl + "/data/codes";
const manifest = await loadManifest(dataUrl);
const index = await loadDocumentIndex(manifest, "ntc2018", dataUrl);
const target = index.units.find((unit) => unit.numbering.official === "4.1");
assert.ok(target);
const chunk = await loadChunk(target.chunkPath, dataUrl);
assert.ok(chunk.units.find((unit) => unit.id === target.id)?.blocks.length);
const page = await fetch(baseUrl + "/?unit=" + encodeURIComponent(target.id));
assert.equal(page.status, 200);
assert.match(await page.text(), /scv-root/);
assert.equal(await (await fetch(baseUrl + "/assets/consumer.txt")).text(), "Risorsa del consumer");
`);
  const runtime = spawnSync(process.execPath, ["consumer.mjs", baseUrl], { cwd: consumer, encoding: "utf8", stdio: "inherit", timeout: 30_000 });
  if (runtime.error) throw runtime.error;
  if (runtime.status !== 0) throw new Error(`consumer runtime ha restituito ${runtime.status}`);
  const installedPackage = JSON.parse(await readFile(join(consumer, "node_modules", "structural-codes-viewer", "package.json"), "utf8"));
  if (installedPackage.dependencies?.react || installedPackage.dependencies?.["react-dom"] || installedPackage.dependencies?.["pdfjs-dist"]) throw new Error("consumer ha ricevuto React o PDF runtime dal package viewer");
  console.log(JSON.stringify({ consumer, viewerPack, corePack, status: "ok", react: "peer", pdfjs: "absent from runtime dependencies" }, null, 2));
} finally {
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const closed = once(server, "close");
    server.kill();
    await closed;
  }
  await rm(temporaryRoot, { recursive: true, force: true });
}
