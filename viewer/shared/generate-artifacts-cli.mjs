#!/usr/bin/env node
import { parseArgs } from "node:util";
import { generateArtifacts } from "./generate-artifacts.mjs";

const { values } = parseArgs({ options: {
  source: { type: "string" }, output: { type: "string" }, assets: { type: "string" },
  profile: { type: "string" }, versioned: { type: "boolean" }, compress: { type: "boolean" },
} });
const result = await generateArtifacts({
  sourcePackage: values.source,
  outputDirectory: values.output,
  assetOutputDirectory: values.assets,
  profile: values.profile,
  versioned: values.versioned,
  precompress: values.compress,
});
console.log(`generate-artifacts: ${result.units} unità in ${result.chunks} chunk; ${result.relations} relazioni esplicite; artifact sha256 ${result.artifactFingerprintSha256}`);
