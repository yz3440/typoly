import { browserBuild, parseBrowserTarget } from "./lib/browser-target.ts";
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { unzipSync, zipSync } from "fflate";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = parseBrowserTarget();
const { extensionRoot, archiveSuffix } = browserBuild(browser);
const normalizedDate = new Date(2000, 0, 1, 0, 0, 0);
const normalizedAttributes = 0o644 << 16;

async function listFiles(directory: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = path.join(directory, entry.name);
    assert.equal(entry.isSymbolicLink(), false, `Refusing to package symlink: ${relativePath}`);
    if (entry.isDirectory()) files.push(...await listFiles(absolutePath, relativePath));
    else if (entry.isFile()) files.push(relativePath);
  }
  return files;
}

async function buildArchive(relativePaths: string[]): Promise<Uint8Array> {
  const entries: Record<string, [Uint8Array, { attrs: number; mtime: Date; os: number }]> = {};
  for (const relativePath of relativePaths) {
    entries[relativePath] = [await readFile(path.join(extensionRoot, ...relativePath.split("/"))), {
      attrs: normalizedAttributes,
      mtime: normalizedDate,
      os: 3,
    }];
  }
  return zipSync(entries, { level: 9 });
}

async function verifyArchive(archive: Uint8Array, relativePaths: string[]): Promise<void> {
  const unpacked = unzipSync(archive);
  const archivePaths = Object.keys(unpacked).sort();
  assert.deepEqual(archivePaths, relativePaths, "ZIP entries must exactly match extension files");
  assert(archivePaths.includes("manifest.json"), "manifest.json must be at the ZIP root");
  for (const relativePath of relativePaths) {
    const unpackedBytes = unpacked[relativePath];
    assert(unpackedBytes, `Missing packaged entry: ${relativePath}`);
    assert.deepEqual(Buffer.from(unpackedBytes), await readFile(path.join(extensionRoot, relativePath)),
      `Packaged bytes differ: ${relativePath}`);
  }
}

const manifest = JSON.parse(await readFile(path.join(extensionRoot, "manifest.json"), "utf8")) as { version: string };
assert.match(manifest.version, /^\d+\.\d+\.\d+$/u, "Invalid manifest version");
const outputPath = path.join(repositoryRoot, "dist", `typoly-${manifest.version}${archiveSuffix}.zip`);
const relativePaths = (await listFiles(extensionRoot)).sort();
assert(relativePaths.length > 0, "Extension directory is empty");
const archive = await buildArchive(relativePaths);
assert.deepEqual(archive, await buildArchive(relativePaths), "Repeated packaging must be deterministic");
await verifyArchive(archive, relativePaths);
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, archive);
process.stdout.write(`Packaged ${relativePaths.length} files at ${path.relative(repositoryRoot, outputPath)} (${archive.length} bytes).\n`);
