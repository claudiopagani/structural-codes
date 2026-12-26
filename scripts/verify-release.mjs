import { spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { verifyInventory } from "./lib/release-inventory.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const viewerRoot = join(repositoryRoot, "viewer");
const { values: options } = parseArgs({ options: {
  "core-only": { type: "boolean" },
  "viewer-built": { type: "boolean" },
  "pack-destination": { type: "string" },
} });
const packageManifest = JSON.parse(
  await readFile(join(repositoryRoot, "package.json"), "utf8"),
);
const sourceCorpusManifest = JSON.parse(
  await readFile(join(repositoryRoot, "corpus", "manifest.json"), "utf8"),
);

function fail(message) {
  throw new Error(`release package: ${message}`);
}

const sourceCorpusManifestStatus = sourceCorpusManifest.status;
if (typeof sourceCorpusManifestStatus !== "string") {
  fail("corpus/manifest.json sorgente privo di uno status stringa");
}

const temporaryRoot = await mkdtemp(join(tmpdir(), "structural-codes-release-"));

function run(command, arguments_, options = {}) {
  const result = spawnSync(command, arguments_, {
    cwd: options.cwd ?? repositoryRoot,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    stdio: options.capture === false ? "inherit" : "pipe",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    fail(`${command} ${arguments_.join(" ")} ha restituito ${result.status}`);
  }
  return result.stdout ?? "";
}

function runNpm(arguments_, options = {}) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath) {
    return run(process.execPath, [npmExecPath, ...arguments_], options);
  }
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  return run(npmCommand, arguments_, options);
}

function parsePackJson(raw, label) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    fail(`${label}: output npm non JSON (${String(error)})`);
  }
  const record = parsed[0];
  if (!record || !Array.isArray(record.files)) {
    fail(`${label}: inventario file npm mancante`);
  }
  return record;
}

const coreFiles = [
  "LICENSE",
  "NOTICE",
  "README.md",
  "package.json",
  "dist/index.js",
  "dist/index.d.ts",
  "dist/corpus/index.js",
  "dist/corpus/index.d.ts",
  "dist/schema/index.js",
  "dist/schema/index.d.ts",
  "dist/lib/index.js",
  "dist/lib/index.d.ts",
  "schemas/corpus-v2.schema.json",
  "schemas/corpus-assets-v2.schema.json",
  "corpus/manifest.json",
  "corpus/units/ntc2018/4.1.json",
  "corpus/units/circ2019/c4.1.json",
  "sources/registry/sources.v2.json",
];
const viewerFiles = [
  "LICENSE", "NOTICE", "README.md", "package.json",
  "package-dist/NormativeViewer.js", "package-dist/NormativeViewer.d.ts",
  "package-dist/annotations/index.js", "package-dist/annotations/index.d.ts",
  "package-dist/corpusData.js", "package-dist/corpusData.d.ts",
  "package-dist/styles.css", "package-dist/generate-artifacts.mjs", "package-dist/generate-artifacts-cli.mjs",
];

function packAndVerify(cwd, manifest, requiredFiles) {
  if (manifest.private === true || manifest.publishConfig?.access !== "public") {
    fail(`${manifest.name}: configurazione di pubblicazione non pubblica`);
  }
  const dryRun = parsePackJson(
    runNpm(["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd }),
    "dry-run",
  );
  const dryPaths = verifyInventory(dryRun, "dry-run", manifest, requiredFiles);

  const packed = parsePackJson(
    runNpm([
      "pack",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      temporaryRoot,
    ], { cwd }),
    "tarball",
  );
  const packedPaths = verifyInventory(packed, "tarball", manifest, requiredFiles);
  const tarball = resolve(temporaryRoot, packed.filename);
  const tarEntries = run("tar", ["-tf", tarball])
    .split(/\r?\n/u)
    .filter(Boolean);
  const actualFiles = tarEntries
    .filter((entry) => !entry.endsWith("/"))
    .map((entry) => entry.replace(/^package\//u, ""));
  const inventory = JSON.stringify(packedPaths.sort());
  if (JSON.stringify(dryPaths.sort()) !== inventory || JSON.stringify(actualFiles.sort()) !== inventory) {
    fail(`${manifest.name}: dry-run e tarball reale hanno inventari diversi`);
  }
  return { packed, packedPaths, tarball };
}

try {
  if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== `v${packageManifest.version}`) {
    fail(`il tag ${process.env.GITHUB_REF_NAME} deve coincidere con v${packageManifest.version}`);
  }
  runNpm(["run", "build:package"], { capture: false });
  const { CANONICAL_UNIT_SCHEMA_VERSION: sourceCanonicalUnitSchemaVersion } = await import("../dist/index.js");
  const { packed, packedPaths, tarball } = packAndVerify(repositoryRoot, packageManifest, coreFiles);

  const consumerRoot = join(temporaryRoot, "consumer");
  await mkdir(consumerRoot, { recursive: true });
  await writeFile(
    join(consumerRoot, "package.json"),
    `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`,
    "utf8",
  );
  runNpm(
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
    { cwd: consumerRoot },
  );

  const runtimeConsumer = `
import assert from "node:assert/strict";
import {
  CANONICAL_UNIT_SCHEMA_VERSION,
  compareCanonicalUnits,
  createUnitIndex,
  documentIdFromUnitId,
  findIncomingRelations,
  sourceRegistryV2Schema,
} from "structural-codes";
import { sha256OfText } from "structural-codes/lib";
import corpusManifest from "structural-codes/corpus/manifest.json" with { type: "json" };
import ntcUnit from "structural-codes/corpus/units/ntc2018/4.1.json" with { type: "json" };
import circUnit from "structural-codes/corpus/units/circ2019/c4.1.json" with { type: "json" };
import registry from "structural-codes/sources/registry" with { type: "json" };

assert.equal(
  CANONICAL_UNIT_SCHEMA_VERSION,
  ${JSON.stringify(sourceCanonicalUnitSchemaVersion)},
);
assert.equal(corpusManifest.status, ${JSON.stringify(sourceCorpusManifestStatus)});
assert.equal(documentIdFromUnitId(ntcUnit.id), "ntc2018");
assert.equal(createUnitIndex([ntcUnit, circUnit]).size, 2);
assert.equal(compareCanonicalUnits(ntcUnit, ntcUnit), 0);
assert.equal(findIncomingRelations([ntcUnit, circUnit], ntcUnit.id).length, 1);
assert.equal(sourceRegistryV2Schema.parse(registry).registryVersion, 2);
assert.equal(sha256OfText("structural-codes").length, 64);
`;
  await writeFile(join(consumerRoot, "consumer.mjs"), runtimeConsumer, "utf8");
  run(process.execPath, ["consumer.mjs"], { cwd: consumerRoot, capture: false });

  const typeConsumer = `
import {
  createUnitIndex,
  type CanonicalUnitLike,
  type StructuralCodesDocumentId,
} from "structural-codes";
import { sha256OfText } from "structural-codes/lib";

declare const units: CanonicalUnitLike[];
const index: ReadonlyMap<string, CanonicalUnitLike> = createUnitIndex(units);
const document: StructuralCodesDocumentId = "ntc2018";
void index;
void document;
void sha256OfText("types");
`;
  await writeFile(join(consumerRoot, "consumer.ts"), typeConsumer, "utf8");
  const tsc = join(repositoryRoot, "node_modules", "typescript", "bin", "tsc");
  run(
    process.execPath,
    [
      tsc,
      "--noEmit",
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "consumer.ts",
    ],
    { cwd: consumerRoot, capture: false },
  );

  console.log(
    `release-package: ${packedPaths.length} file, ${packed.size} byte packed, ${packed.unpackedSize} byte unpacked; consumer runtime e tipi validi`,
  );
  const verifiedTarballs = [packed.filename];
  if (!options["core-only"]) {
    const viewerManifest = JSON.parse(await readFile(join(viewerRoot, "package.json"), "utf8"));
    if (viewerManifest.version !== packageManifest.version) fail("le versioni core e viewer devono coincidere");
    if (!options["viewer-built"]) runNpm(["run", "build:library"], { cwd: viewerRoot, capture: false });
    const viewerPack = packAndVerify(viewerRoot, viewerManifest, viewerFiles);
    runNpm(["run", "test:consumer", "--", tarball, viewerPack.tarball], { cwd: viewerRoot, capture: false });
    verifiedTarballs.push(viewerPack.packed.filename);
  }
  if (options["pack-destination"]) {
    const destination = resolve(options["pack-destination"]);
    await mkdir(destination, { recursive: true });
    for (const filename of verifiedTarballs) {
      await copyFile(join(temporaryRoot, filename), join(destination, filename), constants.COPYFILE_EXCL);
    }
    console.log(`Tarball verificati in ${destination}`);
  }
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
