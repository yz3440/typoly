import { access, cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import preact from "@preact/preset-vite";
import stylex from "@stylexjs/unplugin";
import { build } from "vite";
import type { Plugin } from "vite";

import { createManifest } from "../src/manifest.ts";
import { browserBuild, parseBrowserTarget } from "./lib/browser-target.ts";
import { preactNoRawHtmlPlugin } from "./lib/preact-no-raw-html.ts";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = parseBrowserTarget();
const buildConfig = browserBuild(browser);
const { extensionRoot } = buildConfig;
const manifest = createManifest(browser);
process.env.BROWSERSLIST = buildConfig.browserslist;
const target = process.argv[2];

if (target !== "background" && target !== "content" && target !== "popup" && target !== "google-docs") {
  throw new Error(`Unknown build target: ${target ?? "missing"}`);
}

// The StyleX Vite adapter uses assets/stylex.css as a fallback when a styled
// build has no existing CSS asset. Every target builds in a process-unique
// staging directory before publishing its disjoint files to the extension.
// This prevents concurrent builds from sharing output while the process
// boundary isolates StyleX's collected rules for popup and content targets.
const stagingRoot = path.join(repositoryRoot, "dist", `.typoly-${browser}-${target}-${process.pid}`);

const stylexPlugin = () => stylex.vite({
  dev: false,
  devMode: "off",
  runtimeInjection: false,
  useCSSLayers: false,
});

async function exists(filename: string): Promise<boolean> {
  try {
    await access(filename);
    return true;
  } catch {
    return false;
  }
}

function stableStylesheetPlugin(outputFilename: string, htmlFilename?: string): Plugin {
  return {
    name: `typoly-stable-${path.basename(outputFilename)}`,
    enforce: "post",
    async writeBundle(options, bundle) {
      const outputRoot = options.dir;
      if (!outputRoot) this.error(`${target} build output directory is missing`);

      const stylesheets = Object.values(bundle).filter((output) =>
        output.fileName.endsWith(".css") && output.type === "asset");
      if (stylesheets.length > 1) this.error(`Expected at most one ${target} stylesheet, found ${stylesheets.length}`);

      const fallbackFilename = "assets/stylex.css";
      const bundledFilename = stylesheets[0]?.fileName;
      const fallbackPath = path.join(outputRoot, fallbackFilename);
      const sourceFilename = bundledFilename ?? (await exists(fallbackPath) ? fallbackFilename : null);
      const outputPath = path.join(outputRoot, outputFilename);
      await mkdir(path.dirname(outputPath), { recursive: true });

      if (!sourceFilename) this.error(`Expected one non-empty ${target} stylesheet, found none`);
      if (sourceFilename !== outputFilename) {
        await rm(outputPath, { force: true });
        await rename(path.join(outputRoot, sourceFilename), outputPath);
      }

      const stylesheet = await readFile(outputPath, "utf8");
      if (!stylesheet.trim()) this.error(`${outputFilename} must not be empty`);
      if (!/\.x[a-z0-9]{5,}\b/u.test(stylesheet)) {
        this.error(`${outputFilename} does not contain compiled StyleX rules`);
      }

      if (htmlFilename) {
        const htmlPath = path.join(outputRoot, htmlFilename);
        let html = await readFile(htmlPath, "utf8");
        if (sourceFilename !== outputFilename) {
          if (!html.includes(sourceFilename)) this.error(`${htmlFilename} does not reference ${sourceFilename}`);
          html = html.split(sourceFilename).join(outputFilename);
          await writeFile(htmlPath, html, "utf8");
        }
        if (!html.includes(outputFilename)) this.error(`${htmlFilename} does not reference ${outputFilename}`);
      }
    },
  };
}

async function listFiles(directory: string, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(absolutePath, relativePath));
    else if (entry.isFile()) files.push(relativePath);
  }
  return files.sort();
}

async function assertExactStaging(expectedFiles: readonly string[]): Promise<void> {
  const actualFiles = await listFiles(stagingRoot);
  const expected = [...expectedFiles].sort();
  if (actualFiles.length !== expected.length || actualFiles.some((filename, index) => filename !== expected[index])) {
    throw new Error(`${target} build emitted an unexpected asset graph: ${JSON.stringify(actualFiles)}`);
  }
}

async function publish(relativeFilenames: readonly string[]): Promise<void> {
  for (const filename of relativeFilenames) {
    const destination = path.join(extensionRoot, filename);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(path.join(stagingRoot, filename), destination);
  }
}

await rm(stagingRoot, { recursive: true, force: true });

try {
  if (target === "popup") {
    await build({
      root: path.join(repositoryRoot, "src", "popup"),
      base: "./",
      publicDir: false,
      plugins: [preactNoRawHtmlPlugin(), stylexPlugin(), preact(), stableStylesheetPlugin("assets/popup.css", "popup.html")],
      build: {
        outDir: stagingRoot,
        emptyOutDir: true,
        target: buildConfig.target,
        cssTarget: buildConfig.target,
        sourcemap: false,
        minify: true,
        modulePreload: false,
        rollupOptions: {
          input: path.join(repositoryRoot, "src", "popup", "popup.html"),
          output: {
            entryFileNames: "assets/popup.js",
            assetFileNames: "assets/[name][extname]",
          },
        },
      },
      logLevel: "warn",
    });
    await assertExactStaging(["assets/popup.css", "assets/popup.js", "popup.html"]);
    await publish(["assets/popup.css", "assets/popup.js", "popup.html"]);
  } else if (target === "content") {
    await build({
      publicDir: false,
      plugins: [preactNoRawHtmlPlugin(), stylexPlugin(), preact(), stableStylesheetPlugin("assets/editor.css")],
      build: {
        outDir: stagingRoot,
        emptyOutDir: true,
        target: buildConfig.target,
        cssTarget: buildConfig.target,
        sourcemap: false,
        minify: true,
        cssCodeSplit: false,
        lib: {
          entry: path.join(repositoryRoot, "src", "content", "index.ts"),
          name: "TypolyContent",
          formats: ["iife"],
          fileName: () => "content.js",
        },
        rollupOptions: {
          output: { assetFileNames: "assets/[name][extname]" },
        },
      },
      logLevel: "warn",
    });
    await assertExactStaging(["assets/editor.css", "content.js"]);
    await publish(["assets/editor.css", "content.js"]);
    await writeFile(path.join(extensionRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  } else {
    const filename = target === "google-docs" ? "google-docs-main.js" : "background.js";
    await build({
      publicDir: false,
      build: {
        outDir: stagingRoot,
        emptyOutDir: true,
        target: buildConfig.target,
        cssTarget: buildConfig.target,
        sourcemap: false,
        minify: true,
        lib: {
          entry: target === "google-docs" ? path.join(repositoryRoot, "src", "content", "google-docs-main.ts")
            : path.join(repositoryRoot, "src", "background", "index.ts"),
          name: target === "google-docs" ? "TypolyDocs" : "TypolyBackground",
          formats: ["iife"],
          fileName: () => filename,
        },
      },
      logLevel: "warn",
    });
    await assertExactStaging([filename]);
    await publish([filename]);
  }
} finally {
  await rm(stagingRoot, { recursive: true, force: true });
}

process.stdout.write(`Built ${target}\n`);
