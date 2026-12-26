import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { generateArtifacts } from "../shared/generate-artifacts.mjs";

test("il generatore conserva i file del consumer e le due rappresentazioni del corpus", async () => {
  const root = await mkdtemp(join(tmpdir(), "scv-artifact-test-"));
  const data = join(root, "data");
  const assets = join(root, "assets");
  try {
    await mkdir(data);
    await mkdir(assets);
    await writeFile(join(data, "consumer.json"), "{}");
    await writeFile(join(assets, "consumer.svg"), "<svg/>");
    const options = { outputDirectory: data, assetOutputDirectory: assets, versioned: true };
    const { manifest: editorial } = await generateArtifacts(options);
    const { manifest: reader } = await generateArtifacts({ ...options, profile: "reader" });
    const openChunk = async (manifest) => {
      const { path } = manifest.chunks.find(({ document, key }) => document === "ntc2018" && key === "1");
      return JSON.parse(await readFile(join(data, path.slice("/data/codes/".length)), "utf8"));
    };
    const [fullChunk, readerChunk] = await Promise.all([openChunk(editorial), openChunk(reader)]);
    assert.equal(fullChunk.formatVersion, 2);
    assert.equal(readerChunk.formatVersion, 3);
    const fullBlock = fullChunk.units[0].blocks[0];
    const readerBlock = readerChunk.units[0].blocks[0];
    assert.equal(typeof fullBlock.text.raw, "string");
    assert.equal(typeof fullBlock.evidence.rawSha256, "string");
    assert.equal(readerBlock.text.raw, undefined);
    assert.equal(readerBlock.text.normalized, fullBlock.text.normalized);
    assert.deepEqual(readerBlock.evidence, {
      sourceId: fullBlock.evidence.sourceId, pdfPage: fullBlock.evidence.pdfPage, printedPage: fullBlock.evidence.printedPage,
    });
    assert.equal(await readFile(join(data, "consumer.json"), "utf8"), "{}");
    assert.equal(await readFile(join(assets, "consumer.svg"), "utf8"), "<svg/>");
    assert.deepEqual(JSON.parse(await readFile(join(data, "manifest.json"), "utf8")), reader);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
