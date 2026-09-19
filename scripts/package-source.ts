import assert from "node:assert/strict";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { unzipSync, zipSync } from "fflate";

import { createManifest } from "../src/manifest.ts";
import { repositoryRoot } from "./lib/browser-target.ts";
import { LANGUAGE_SOURCE_FILES, LIBREOFFICE_DIRECTORY } from "./lib/language-corpus.ts";

// Review sources only: never sweep the working directory, local profiles, or secrets.
const files = [
  "package.json", "package-lock.json", "tsconfig.json", "vitest.config.ts", "eslint.config.mjs",
  "README.md", "REVIEWER.md", "RELEASE.md", "CHANGELOG.md", "LICENSE", "CORPUS.md", "PERMISSIONS.md", "PRIVACY.md",
  "archive/typoly-1.0.0.crx",
  "third_party/typos-dict-1.49.0/words.csv", "third_party/typos-dict-1.49.0/LICENSE-MIT",
  "third_party/typos-dict-1.49.0/SOURCE.md",
  ...[...LANGUAGE_SOURCE_FILES, "upstream-license.xml"].map((filename) => `${LIBREOFFICE_DIRECTORY}/${filename}`),
];
const roots = {
  src: /\.(?:ts|tsx|css|html)$/u,
  scripts: /\.ts$/u,
  test: /\.(?:ts|tsx)$/u,
  static: /\.(?:svg|png|txt)$/u,
};

async function collect(directory: string, allowed: RegExp): Promise<void> {
  for (const entry of await readdir(path.join(repositoryRoot, directory), { withFileTypes: true })) {
    const filename = `${directory}/${entry.name}`;
    assert(!entry.isSymbolicLink(), `Refusing source symlink: ${filename}`);
    if (entry.isDirectory()) await collect(filename, allowed);
    else if (entry.isFile() && allowed.test(filename)) files.push(filename);
  }
}
for (const [directory, allowed] of Object.entries(roots)) await collect(directory, allowed);
files.sort();
const entries: Record<string, [Uint8Array, { attrs: number; mtime: Date; os: number }]> = {};
for (const filename of files) {
  const absolute = path.join(repositoryRoot, filename);
  assert((await lstat(absolute)).isFile(), `Not a regular source file: ${filename}`);
  entries[filename] = [await readFile(absolute), { attrs: 0o644 << 16, mtime: new Date(2000, 0, 1), os: 3 }];
}
const archive = zipSync(entries, { level: 9 });
assert.deepEqual(archive, zipSync(entries, { level: 9 }), "Source archive must be deterministic");
const unpacked = unzipSync(archive);
assert.deepEqual(Object.keys(unpacked).sort(), files);
for (const filename of files) assert.deepEqual(Buffer.from(unpacked[filename]!), Buffer.from(entries[filename]![0]));
const destination = path.join(repositoryRoot, "dist", `typoly-${createManifest().version}-source.zip`);
await mkdir(path.dirname(destination), { recursive: true });
await writeFile(destination, archive);
process.stdout.write(`Packaged ${files.length} reviewer source files in ${path.relative(repositoryRoot, destination)}\n`);
