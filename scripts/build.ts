import { spawn } from "node:child_process";
import { cp, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { fileURLToPath } from "node:url";

import { createManifest } from "../src/manifest.ts";
import { LANGUAGES } from "../src/shared/languages.ts";
import { LANGUAGE_SOURCE_FILES, LIBREOFFICE_DIRECTORY } from "./lib/language-corpus.ts";
import { browserBuild, parseBrowserTarget } from "./lib/browser-target.ts";

type BuildTarget = "background" | "content" | "popup" | "google-docs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = parseBrowserTarget();
const buildConfig = browserBuild(browser);
const { extensionRoot } = buildConfig;
const manifest = createManifest(browser);
const targetScript = fileURLToPath(new URL("./build-target.ts", import.meta.url));
const sourceRoot = path.join(repositoryRoot, "src");
const watch = process.argv.includes("--watch");
const targets: BuildTarget[] = ["popup", "content", "background", "google-docs"];
const activeChildren = new Set<ReturnType<typeof spawn>>();

await rm(extensionRoot, { recursive: true, force: true });
await mkdir(path.join(extensionRoot, "assets"), { recursive: true });

for (const name of [
  "icon-16.png",
  "icon-32.png",
  "icon-48.png",
  "icon-128.png",
  ...["active", "inactive", "neutral"].flatMap((state) =>
    [16, 24, 32].map((size) => `action-icon-${state}-${size}.png`)),
  "THIRD_PARTY_NOTICES.txt",
]) {
  await cp(path.join(repositoryRoot, "static", name), path.join(extensionRoot, name));
}
await cp(path.join(repositoryRoot, "LICENSE"), path.join(extensionRoot, "LICENSE"));
for (const language of LANGUAGES) {
  await cp(path.join(repositoryRoot, ".generated", path.basename(language.path)), path.join(extensionRoot, language.path));
}
await mkdir(path.join(extensionRoot, "sources", "libreoffice-autocorr"), { recursive: true });
for (const filename of LANGUAGE_SOURCE_FILES) {
  await cp(path.join(repositoryRoot, LIBREOFFICE_DIRECTORY, filename),
    path.join(extensionRoot, "sources", "libreoffice-autocorr", filename));
}
await writeFile(path.join(extensionRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

function startTarget(target: BuildTarget) {
  const child = spawn(process.execPath, [targetScript, target, `--browser=${browser}`], {
    cwd: repositoryRoot,
    env: { ...process.env, BROWSERSLIST: buildConfig.browserslist },
    stdio: "inherit",
  });
  activeChildren.add(child);
  child.once("exit", () => activeChildren.delete(child));
  return child;
}

function waitForTarget(target: BuildTarget, child: ReturnType<typeof startTarget>): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${target} build exited with ${signal ?? `code ${code ?? "unknown"}`}`));
    });
  });
}

async function buildTargets(): Promise<void> {
  const builds = targets.map((target) => ({ target, child: startTarget(target) }));
  try {
    await Promise.all(builds.map(({ target, child }) => waitForTarget(target, child)));
  } catch (error) {
    for (const { child } of builds) child.kill("SIGTERM");
    throw error;
  }
}

async function sourceSnapshot(directory = sourceRoot, prefix = ""): Promise<string> {
  const records: string[] = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name))) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) records.push(await sourceSnapshot(absolutePath, relativePath));
    else if (entry.isFile()) {
      const metadata = await stat(absolutePath);
      records.push(`${relativePath}\0${metadata.size}\0${metadata.mtimeMs}`);
    }
  }
  return records.join("\n");
}

await buildTargets();

if (!watch) {
  process.stdout.write(`Built ${path.relative(repositoryRoot, extensionRoot)}\n`);
} else {
  process.stdout.write(`Watching src/ and rebuilding ${path.relative(repositoryRoot, extensionRoot)}. Reload the extension after changes.\n`);
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let rebuilding = false;
  let rebuildQueued = false;
  let stopping = false;
  let checking = false;
  let snapshot = await sourceSnapshot();

  const rebuild = async (): Promise<void> => {
    if (stopping) return;
    if (rebuilding) {
      rebuildQueued = true;
      return;
    }
    rebuilding = true;
    do {
      rebuildQueued = false;
      try {
        await buildTargets();
      } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      }
    } while (rebuildQueued && !stopping);
    rebuilding = false;
  };

  const pollTimer = setInterval(() => {
    if (checking || stopping) return;
    checking = true;
    void sourceSnapshot().then((nextSnapshot) => {
      if (stopping) return;
      if (nextSnapshot === snapshot) return;
      snapshot = nextSnapshot;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => void rebuild(), 100);
    }).catch((error: unknown) => {
      process.stderr.write(`Source watch failed: ${error instanceof Error ? error.message : String(error)}\n`);
    }).finally(() => {
      checking = false;
    });
  }, 250);

  await new Promise<void>((resolve) => {
    const stopWatching = (): void => {
      if (stopping) return;
      stopping = true;
      clearInterval(pollTimer);
      clearTimeout(debounceTimer);
      for (const child of activeChildren) child.kill("SIGTERM");
    };
    process.once("SIGINT", () => {
      process.exitCode = 130;
      stopWatching();
      resolve();
    });
    process.once("SIGTERM", () => {
      process.exitCode = 143;
      stopWatching();
      resolve();
    });
  });
}
