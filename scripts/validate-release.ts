import { browserBuild, parseBrowserTarget } from "./lib/browser-target.ts";
import { LANGUAGE_SOURCE_FILES, LIBREOFFICE_DIRECTORY } from "./lib/language-corpus.ts";
import { LANGUAGES } from "../src/shared/languages.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

import {
  ACTION_INDICATOR_COLORS,
  MONOCHROME_ICON_COLORS,
  STATUS_COLORS,
} from "../src/shared/palette.ts";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = parseBrowserTarget();
const { extensionRoot } = browserBuild(browser);
const expectedCrxHash = "71f1ad018aaf9d83ec04ebd135d1c05735057ddd4e74f8d6af910eafb0a452e5";
const expectedDictionaryHash = "70d79fa82ac3ae174ca05b821cb01bea8d999b0a748c3ad6938787e432525f01";
const expectedLicenseHash = "6efb0476a1cc085077ed49357026d8c173bf33017278ef440f222fb9cbcb66e6";
const allowedNamespaceUrls = new Set([
  "http://www.w3.org/1998/Math/MathML",
  "http://www.w3.org/1999/xhtml",
  "http://www.w3.org/2000/svg",
]);
const dynamicModulePattern = /\bimport\s*\(|\bimport\.meta\b/u;
const moduleDeclarationPattern = /\bimport\s*(?:["'{*]|[$\w]+\s*(?:,|from\b))|\bexport\s*(?:\{|\*|default\b|(?:const|let|var|function|class)\b)/u;
const runtimeStylePattern = /\bcreateElement(?:NS)?\s*\([^)]{0,160}[`"']style[`"']|\bCSSStyleSheet\b|\badoptedStyleSheets\b|\.insertRule\s*\(|\.replaceSync\s*\(|<style\b/iu;
const networkApiPattern = /\b(?:EventSource|RTCPeerConnection|WebSocket|WebTransport|XMLHttpRequest|sendBeacon)\b|\b(?:Audio|Image)\s*\(/u;
const automaticResourceTagPattern = /^(?:audio|embed|iframe|image|img|object|script|source|track|video)$/u;
const actionIconStates = ["active", "inactive", "neutral"] as const;
const actionIconSizes = [16, 24, 32] as const;
const expectedActionIndicatorColors = {
  active: "#00823B",
  inactive: "#D21F2B",
} as const;
const expectedMonochromeIconColors = {
  gradient: ["#444", "#181818", "#080808"],
  selection: "#FFF",
  letter: "#111",
} as const;
const expectedStatusColors = {
  active: "#00823B",
  inactive: "#D21F2B",
  neutral: "#737373",
} as const;

interface DecodedPng {
  height: number;
  pixels: Uint8Array;
  width: number;
}

async function listFiles(directory: string, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(path.join(directory, entry.name), relativePath));
    else if (entry.isFile()) files.push(relativePath);
  }
  return files.sort();
}

const readJson = async <T>(filename: string): Promise<T> =>
  JSON.parse(await readFile(path.join(repositoryRoot, filename), "utf8")) as T;
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

function paeth(left: number, up: number, upperLeft: number): number {
  const estimate = left + up - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= upDistance && leftDistance <= upperLeftDistance) return left;
  return upDistance <= upperLeftDistance ? up : upperLeft;
}

function decodeRgbaPng(bytes: Buffer, filename: string): DecodedPng {
  assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    `${filename} must be a PNG`);
  let offset = 8;
  let width = 0;
  let height = 0;
  const imageData: Buffer[] = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    assert(dataEnd + 4 <= bytes.length, `${filename} contains a truncated ${type} chunk`);
    if (type === "IHDR") {
      width = bytes.readUInt32BE(dataStart);
      height = bytes.readUInt32BE(dataStart + 4);
      assert.equal(bytes[dataStart + 8], 8, `${filename} must use 8-bit channels`);
      assert.equal(bytes[dataStart + 9], 6, `${filename} must use RGBA color`);
      assert.equal(bytes[dataStart + 10], 0, `${filename} uses unsupported compression`);
      assert.equal(bytes[dataStart + 11], 0, `${filename} uses unsupported filtering`);
      assert.equal(bytes[dataStart + 12], 0, `${filename} must not be interlaced`);
    } else if (type === "IDAT") {
      imageData.push(bytes.subarray(dataStart, dataEnd));
    }
    offset = dataEnd + 4;
    if (type === "IEND") break;
  }
  assert(width > 0 && height > 0 && imageData.length > 0, `${filename} is missing required PNG chunks`);

  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const inflated = inflateSync(Buffer.concat(imageData));
  assert.equal(inflated.length, height * (stride + 1), `${filename} has unexpected image data length`);
  const pixels = new Uint8Array(width * height * bytesPerPixel);
  for (let row = 0; row < height; row += 1) {
    const inputStart = row * (stride + 1);
    const outputStart = row * stride;
    const filter = inflated[inputStart];
    assert(filter !== undefined && filter >= 0 && filter <= 4, `${filename} uses unsupported PNG filter ${filter}`);
    for (let column = 0; column < stride; column += 1) {
      const raw = inflated[inputStart + column + 1] ?? 0;
      const left = column >= bytesPerPixel ? pixels[outputStart + column - bytesPerPixel] ?? 0 : 0;
      const up = row > 0 ? pixels[outputStart + column - stride] ?? 0 : 0;
      const upperLeft = row > 0 && column >= bytesPerPixel
        ? pixels[outputStart + column - stride - bytesPerPixel] ?? 0
        : 0;
      const reconstructed = filter === 0 ? raw
        : filter === 1 ? raw + left
          : filter === 2 ? raw + up
            : filter === 3 ? raw + Math.floor((left + up) / 2)
              : raw + paeth(left, up, upperLeft);
      pixels[outputStart + column] = reconstructed & 0xff;
    }
  }
  return { width, height, pixels };
}

function samePixel(left: Uint8Array, right: Uint8Array, index: number): boolean {
  return [0, 1, 2, 3].every((channel) => left[index + channel] === right[index + channel]);
}

function isSemanticPixel(pixels: Uint8Array, index: number, state: "active" | "inactive"): boolean {
  if ((pixels[index + 3] ?? 0) < 192) return false;
  const red = pixels[index] ?? 0;
  const green = pixels[index + 1] ?? 0;
  const blue = pixels[index + 2] ?? 0;
  return state === "active"
    ? green > red + 24 && green > blue + 24
    : red > green + 24 && red > blue + 24;
}

interface PixelBounds {
  height: number;
  maxX: number;
  maxY: number;
  minX: number;
  minY: number;
  width: number;
}

function boundsForPixels(indices: readonly number[], size: number): PixelBounds {
  assert(indices.length > 0, `${size}px action icon must contain a visible state indicator`);
  const xs = indices.map((index) => (index / 4) % size);
  const ys = indices.map((index) => Math.floor(index / 4 / size));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function differingPixelIndices(left: Uint8Array, right: Uint8Array): number[] {
  const indices: number[] = [];
  for (let index = 0; index < left.length; index += 4) {
    if (!samePixel(left, right, index)) indices.push(index);
  }
  return indices;
}

function assertIndicatorPixels(
  pixels: Uint8Array,
  neutral: Uint8Array,
  state: "active" | "inactive",
  size: number,
): PixelBounds {
  const changed = differingPixelIndices(pixels, neutral);
  const bounds = boundsForPixels(changed, size);
  assert(bounds.minX >= Math.floor(size * 0.55) && bounds.minY >= Math.floor(size * 0.55),
    `${size}px ${state} indicator must be confined to the bottom-right corner`);
  assert(bounds.maxX >= Math.floor(size * 0.85) && bounds.maxY >= Math.floor(size * 0.85),
    `${size}px ${state} indicator must reach the bottom-right edge area`);
  assert(Math.abs(bounds.width - bounds.height) <= Math.max(1, Math.ceil(size * 0.04)),
    `${size}px ${state} indicator must have a square footprint`);

  const semantic = changed.filter((index) => isSemanticPixel(pixels, index, state));
  assert(semantic.length >= Math.max(3, Math.floor(bounds.width * bounds.height * 0.2)),
    `${size}px ${state} indicator must use its vivid semantic color`);
  const borderInset = Math.max(1, Math.ceil(bounds.width * 0.15));
  const interior = changed.filter((index) => {
    const x = (index / 4) % size;
    const y = Math.floor(index / 4 / size);
    return x >= bounds.minX + borderInset && x <= bounds.maxX - borderInset
      && y >= bounds.minY + borderInset && y <= bounds.maxY - borderInset;
  });
  assert(interior.length > 0, `${size}px ${state} indicator must have a visible interior`);
  const semanticInterior = interior.filter((index) => isSemanticPixel(pixels, index, state));
  assert(semanticInterior.length / interior.length >= 0.75,
    `${size}px ${state} indicator must be a solid semantic-color square without a glyph`);
  return bounds;
}

async function validateActionIcons(): Promise<void> {
  const compactSources = [
    ["icon-small.svg", "0 0 128 128"],
    ["icon-16.svg", "0 0 16 16"],
  ] as const;
  const actionSources = actionIconStates.flatMap((state) => [
    [`action-icon-${state}.svg`, "0 0 128 128", state],
    [`action-icon-${state}-16.svg`, "0 0 16 16", state],
  ] as const);
  for (const [sourceName, expectedViewBox, state] of [...compactSources.map(([name, viewBox]) =>
    [name, viewBox, "static"] as const), ...actionSources]) {
    const source = (await readFile(path.join(repositoryRoot, "static", sourceName), "utf8")).toLowerCase();
    assert(source.includes(`viewbox="${expectedViewBox}"`), `${sourceName} must retain its fitted geometry`);
    for (const color of MONOCHROME_ICON_COLORS.gradient) {
      assert(source.includes(color.toLowerCase()), `${sourceName} must retain monochrome gradient stop ${color}`);
    }
    const artwork = source.slice(source.lastIndexOf("</defs>") + "</defs>".length);
    assert.match(artwork, /<rect\b[^>]*\bfill="#(?:fff(?:fff)?)"/u,
      `${sourceName} must use a white selection card`);
    const letterPattern = sourceName.endsWith("-16.svg") || sourceName === "icon-16.svg"
      ? /<g\s+fill="#111(?:111)?"/u
      : /<text\b[^>]*\bfill="#111(?:111)?"/u;
    assert.match(artwork, letterPattern, `${sourceName} must use a black p`);

    if (state === "active" || state === "inactive") {
      assert(source.includes(ACTION_INDICATOR_COLORS[state].toLowerCase()),
        `${sourceName} must contain the ${state} indicator color`);
      assert(source.includes(`data-typoly-indicator="${state}"`),
        `${sourceName} must identify its ${state} indicator`);
      assert(!source.includes("data-typoly-indicator-glyph"),
        `${sourceName} must use a solid indicator square without a glyph`);
      const indicatorPattern = new RegExp(
        `<rect\\b(?=[^>]*\\bdata-typoly-indicator="${state}")(?=[^>]*\\bfill="${ACTION_INDICATOR_COLORS[state].toLowerCase()}")[^>]*>`,
        "u",
      );
      assert.match(source, indicatorPattern, `${sourceName} must render its ${state} indicator as a solid square`);
      const otherState = state === "active" ? "inactive" : "active";
      assert(!source.includes(ACTION_INDICATOR_COLORS[otherState].toLowerCase()),
        `${sourceName} must not contain the ${otherState} indicator color`);
    } else {
      assert(!source.includes("data-typoly-indicator"), `${sourceName} must not contain a state indicator`);
      for (const color of Object.values(ACTION_INDICATOR_COLORS)) {
        assert(!source.includes(color.toLowerCase()), `${sourceName} must not contain a state indicator`);
      }
    }
  }

  for (const size of [16, 32, 48, 128] as const) {
    const filename = `icon-${size}.png`;
    const image = decodeRgbaPng(await readFile(path.join(extensionRoot, filename)), filename);
    assert.equal(image.width, size, `${filename} width must match its filename`);
    assert.equal(image.height, size, `${filename} height must match its filename`);
    let lightArtwork = 0;
    let darkArtwork = 0;
    for (let index = 0; index < image.pixels.length; index += 4) {
      if ((image.pixels[index + 3] ?? 0) < 128) continue;
      const channels = [image.pixels[index] ?? 0, image.pixels[index + 1] ?? 0, image.pixels[index + 2] ?? 0];
      if (Math.min(...channels) >= 238) lightArtwork += 1;
      if (Math.max(...channels) <= 80) darkArtwork += 1;
    }
    assert(darkArtwork > lightArtwork,
      `${filename} must retain the original black silhouette, white selection, and black letter`);
  }

  for (const size of actionIconSizes) {
    const decoded = new Map<typeof actionIconStates[number], DecodedPng>();
    const stateHashes = new Set<string>();
    for (const state of actionIconStates) {
      const filename = `action-icon-${state}-${size}.png`;
      const bytes = await readFile(path.join(extensionRoot, filename));
      const image = decodeRgbaPng(bytes, filename);
      assert.equal(image.width, size, `${filename} width must match its filename`);
      assert.equal(image.height, size, `${filename} height must match its filename`);
      assert(image.pixels.some((value, index) => index % 4 === 3 && value === 0), `${filename} must be transparent`);
      assert(image.pixels.some((value, index) => index % 4 === 3 && value === 255), `${filename} must contain opaque artwork`);
      stateHashes.add(hash(bytes));
      decoded.set(state, image);
    }
    assert.equal(stateHashes.size, actionIconStates.length, `${size}px action states must have distinct bytes`);

    const active = decoded.get("active")?.pixels;
    const inactive = decoded.get("inactive")?.pixels;
    const neutral = decoded.get("neutral")?.pixels;
    assert(active && inactive && neutral);
    if (size === 16 || size === 32) {
      const brand = decodeRgbaPng(
        await readFile(path.join(extensionRoot, `icon-${size}.png`)),
        `icon-${size}.png`,
      ).pixels;
      assert.deepEqual(neutral, brand, `${size}px neutral action icon must match the static monochrome icon`);
    }

    const activeBounds = assertIndicatorPixels(active, neutral, "active", size);
    const inactiveBounds = assertIndicatorPixels(inactive, neutral, "inactive", size);
    assert.deepEqual(activeBounds, inactiveBounds,
      `${size}px active and inactive indicators must use the same square footprint`);
  }
}

function literalElementNames(source: string): string[] {
  return [...source.matchAll(/\bcreateElement\s*\(\s*([`"'])([a-z]+)\1/gu)]
    .map((match) => match[2] ?? "");
}

function assertNoUnexpectedRemoteUrls(filename: string, source: string): void {
  const urls = source.match(/https?:\/\/[^\s"'`<>)\\]+/gu) ?? [];
  for (const url of urls) {
    assert(allowedNamespaceUrls.has(url), `Remote URL literal found in ${filename}: ${url}`);
  }
}

function stylesheetUrls(source: string): string[] {
  return [...source.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/giu)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? "");
}

const manifest = await readJson<Record<string, unknown>>(path.relative(repositoryRoot, path.join(extensionRoot, "manifest.json")));
const packageJson = await readJson<{
  version: string;
  license: string;
  private: boolean;
  browserslist: string[];
  allowScripts: Record<string, boolean>;
  devDependencies: Record<string, string>;
}>("package.json");
const extensionFiles = await listFiles(extensionRoot);

assert.deepEqual(ACTION_INDICATOR_COLORS, expectedActionIndicatorColors,
  "Runtime action badges must use the approved vivid active/inactive colors");
assert.deepEqual(MONOCHROME_ICON_COLORS, expectedMonochromeIconColors,
  "Static and runtime action icons must preserve the original monochrome mark");
assert.deepEqual(STATUS_COLORS, expectedStatusColors,
  "Popup status signals must retain vivid active/inactive colors and a gray neutral state");
assert.equal(hash(await readFile(path.join(repositoryRoot, "archive", "typoly-1.0.0.crx"))), expectedCrxHash);
assert.equal(hash(await readFile(path.join(repositoryRoot, "third_party", "typos-dict-1.49.0", "words.csv"))), expectedDictionaryHash);
assert.equal(hash(await readFile(path.join(repositoryRoot, "third_party", "typos-dict-1.49.0", "LICENSE-MIT"))), expectedLicenseHash);
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.version, "2.1.1");
assert.equal(packageJson.version, manifest.version);
assert.equal(packageJson.license, "MIT");
assert.deepEqual(await readFile(path.join(extensionRoot, "LICENSE")),
  await readFile(path.join(repositoryRoot, "LICENSE")), "Packaged license must match the repository license byte-for-byte");
if (browser === "chrome") {
  assert.equal(manifest.minimum_chrome_version, "111");
  assert.equal("browser_specific_settings" in manifest, false);
} else {
  assert.equal("minimum_chrome_version" in manifest, false);
  assert.deepEqual(manifest.browser_specific_settings, { gecko: {
    id: "typoly@yufengzhao.com", strict_min_version: "140.0",
    data_collection_permissions: { required: ["none"] },
  } });
}
assert.deepEqual(manifest.permissions, ["storage"]);
assert.deepEqual(manifest.content_security_policy, { extension_pages: "script-src 'self'; object-src 'self'" });
for (const forbidden of ["host_permissions", "optional_permissions", "update_url", "key"]) {
  assert.equal(forbidden in manifest, false, `Manifest must omit ${forbidden}`);
}
assert.deepEqual(manifest.background, browser === "chrome"
  ? { service_worker: "background.js" } : { scripts: ["background.js"] });

const contentScripts = manifest.content_scripts as Array<Record<string, unknown>>;
assert.equal(contentScripts.length, 2);
assert.deepEqual(contentScripts[0], {
  matches: ["https://docs.google.com/document/*"], js: ["google-docs-main.js"], run_at: "document_start", world: "MAIN",
});
assert.deepEqual(contentScripts[1], {
  matches: ["http://*/*", "https://*/*"], js: ["content.js"], run_at: "document_idle",
});
assert.deepEqual(manifest.web_accessible_resources, [{
  resources: ["assets/corpus.json.gz", "assets/corpus-fr.json.gz", "assets/corpus-es.json.gz", "assets/editor.css"],
  matches: ["http://*/*", "https://*/*"],
  ...(browser === "chrome" ? { use_dynamic_url: true } : {}),
}], "Only the packaged corpus and editor stylesheet may be web accessible");

const action = manifest.action as Record<string, unknown>;
const icons = manifest.icons as Record<string, string>;
const actionIcons = action.default_icon as Record<string, string>;
assert.equal(action.default_title, "Typoly unavailable on this page");
assert.deepEqual(actionIcons, {
  "16": "action-icon-neutral-16.png",
  "24": "action-icon-neutral-24.png",
  "32": "action-icon-neutral-32.png",
});
assert.deepEqual(icons, {
  "16": "icon-16.png",
  "32": "icon-32.png",
  "48": "icon-48.png",
  "128": "icon-128.png",
}, "Static installation and management icons must remain unchanged");
const runtimeActionIcons = actionIconStates.flatMap((state) =>
  actionIconSizes.map((size) => `action-icon-${state}-${size}.png`));
const referencedAssets = new Set<string>([
  ...Object.values(icons), ...Object.values(actionIcons), String(action.default_popup), "content.js", "THIRD_PARTY_NOTICES.txt",
  "assets/corpus.json.gz", "assets/editor.css", "background.js", "LICENSE", ...runtimeActionIcons,
]);
for (const asset of referencedAssets) await access(path.join(extensionRoot, asset));
const languageSourcePaths = LANGUAGE_SOURCE_FILES.map((filename) => `sources/libreoffice-autocorr/${filename}`);
assert.deepEqual(extensionFiles, [
  "LICENSE",
  "THIRD_PARTY_NOTICES.txt",
  "action-icon-active-16.png",
  "action-icon-active-24.png",
  "action-icon-active-32.png",
  "action-icon-inactive-16.png",
  "action-icon-inactive-24.png",
  "action-icon-inactive-32.png",
  "action-icon-neutral-16.png",
  "action-icon-neutral-24.png",
  "action-icon-neutral-32.png",
  "assets/corpus.json.gz",
  "assets/corpus-fr.json.gz",
  "assets/corpus-es.json.gz",
  "assets/editor.css",
  "assets/popup.css",
  "assets/popup.js",
  "background.js",
  "content.js",
  "google-docs-main.js",
  "icon-128.png",
  "icon-16.png",
  "icon-32.png",
  "icon-48.png",
  "manifest.json",
  "popup.html",
  ...languageSourcePaths,
].sort());
for (const filename of LANGUAGE_SOURCE_FILES) {
  assert.deepEqual(await readFile(path.join(extensionRoot, "sources", "libreoffice-autocorr", filename)),
    await readFile(path.join(repositoryRoot, LIBREOFFICE_DIRECTORY, filename)), `Packaged language source differs: ${filename}`);
}
const notices = await readFile(path.join(extensionRoot, "THIRD_PARTY_NOTICES.txt"), "utf8");
assert(notices.includes("MPL-2.0") && notices.includes("sources/libreoffice-autocorr"), "Language source and license notices are required");
await validateActionIcons();

const popupHtml = await readFile(path.join(extensionRoot, "popup.html"), "utf8");
assert.equal(/<script(?![^>]+src=)[^>]*>/iu.test(popupHtml), false, "Popup must not contain inline scripts");
assert.equal(/<style\b|\sstyle\s*=|<base\b|<meta\b[^>]*http-equiv\s*=\s*["']?refresh\b/iu.test(popupHtml), false,
  "Popup HTML must not inject styles, change its base URL, or redirect");
assert.equal(/\b(?:href|src)\s*=\s*(?!["'])/iu.test(popupHtml), false, "Popup resource URLs must be quoted");
assert.equal(/\b(?:action|data|formaction|poster|srcset)\s*=/iu.test(popupHtml), false,
  "Popup HTML must not contain additional resource-loading attributes");
const popupReferences = [...popupHtml.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/giu)]
  .map((match) => match[1] ?? "").sort();
assert.deepEqual(popupReferences, ["./assets/popup.css", "./assets/popup.js"],
  "Popup HTML may reference only its deterministic script and stylesheet");
assert.match(popupHtml, /<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["']\.\/assets\/popup\.js["'])[^>]*><\/script>/iu);
assert.match(popupHtml, /<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["']\.\/assets\/popup\.css["'])[^>]*>/iu);
for (const reference of popupReferences) {
  assert(!/[?#]/u.test(reference), `Popup asset must not have a query or fragment: ${reference}`);
  const resolved = path.resolve(extensionRoot, reference);
  assert(resolved.startsWith(`${extensionRoot}${path.sep}`), `Popup asset escapes the package: ${reference}`);
  await access(path.resolve(extensionRoot, reference));
}

for (const filename of extensionFiles) {
  assert.equal(/(?:^|\/)(?:\.DS_Store|.*\.(?:crx|key|map|p12|pem|zip))$/u.test(filename), false,
    `Forbidden packaged file: ${filename}`);
  assert.equal(filename.split("/").includes("_metadata"), false, `Store metadata must not ship: ${filename}`);
}
for (const forbidden of ["typo.js", "words.csv"]) assert.equal(extensionFiles.includes(forbidden), false);

for (const filename of extensionFiles.filter((name) => /\.(?:css|html|js)$/u.test(name))) {
  const contents = await readFile(path.join(extensionRoot, filename), "utf8");
  assert.equal(/\beval\s*\(|\bnew\s+Function\b|\bimportScripts\s*\(/u.test(contents), false,
    `Dynamic code execution found in ${filename}`);
  assert.equal(/<script[^>]+src=["']https?:\/\//iu.test(contents), false, `Remote script found in ${filename}`);
  assert.equal(/url\(["']?https?:\/\//iu.test(contents), false, `Remote stylesheet asset found in ${filename}`);
  assert.equal(/sourceMappingURL/u.test(contents), false, `Source map reference found in ${filename}`);
  assertNoUnexpectedRemoteUrls(filename, contents);
  if (filename.endsWith(".css")) {
    assert.equal(/@import\b/iu.test(contents), false, `CSS imports must not ship in ${filename}`);
    for (const url of stylesheetUrls(contents)) {
      assert.match(url, /^data:/iu, `Only embedded data URLs are allowed in ${filename}`);
    }
  }
}

assert.deepEqual(extensionFiles.filter((name) => name.endsWith(".css")), ["assets/editor.css", "assets/popup.css"],
  "Popup and editor styles must be emitted as separate deterministic assets");
const editorCss = await readFile(path.join(extensionRoot, "assets", "editor.css"), "utf8");
const popupCss = await readFile(path.join(extensionRoot, "assets", "popup.css"), "utf8");
const backgroundSource = await readFile(path.join(extensionRoot, "background.js"), "utf8");
const popupSource = await readFile(path.join(extensionRoot, "assets", "popup.js"), "utf8");
const contentSource = await readFile(path.join(extensionRoot, "content.js"), "utf8");
const docsSource = await readFile(path.join(extensionRoot, "google-docs-main.js"), "utf8");
assert.equal(moduleDeclarationPattern.test(docsSource), false, "Docs bridge must remain a classic IIFE");
assert.equal(networkApiPattern.test(docsSource), false, "Docs bridge must not use network APIs");
assert.equal(dynamicModulePattern.test(docsSource), false, "Docs bridge must not load code dynamically");
assert.equal(runtimeStylePattern.test(docsSource), false, "Docs bridge must not inject stylesheets");
assert.equal(/\b(?:chrome|browser|fetch)\b/u.test(docsSource), false, "Docs bridge must not access extension APIs or fetch");
assert.deepEqual(literalElementNames(docsSource), [], "Docs bridge must not create page elements");
assert((await stat(path.join(extensionRoot, "google-docs-main.js"))).size <= 15 * 1024, "Docs bridge exceeds 15 KiB");
assert(editorCss.trim().length > 0, "Editor stylesheet must not be empty");
assert(popupCss.trim().length > 0, "Popup stylesheet must not be empty");
for (const color of Object.values(STATUS_COLORS)) {
  assert(popupCss.toLowerCase().includes(color.toLowerCase()),
    `Popup stylesheet must contain semantic signal color ${color}`);
}
for (const [name, css] of [["editor", editorCss], ["popup", popupCss]] as const) {
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/u,
    `${name} stylesheet must preserve forced-colors support`);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u,
    `${name} stylesheet must disable motion when requested`);
}
assert.match(editorCss, /@keyframes\b/u, "Editor stylesheet must contain the restrained menu reveal");
for (const [name, css, source] of [
  ["editor", editorCss, contentSource],
  ["popup", popupCss, popupSource],
] as const) {
  const selectors = [...new Set([...css.matchAll(/\.x[a-z0-9]{5,}\b/gu)].map((match) => match[0].slice(1)))];
  assert(selectors.length > 0, `${name} stylesheet must contain compiled StyleX selectors`);
  assert(selectors.every((selector) => source.includes(selector)),
    `${name} stylesheet contains StyleX selectors not referenced by its JavaScript`);
}
assert.equal(/@layer\b/u.test(`${editorCss}\n${popupCss}`), false,
  "Keep compiled styles independent of CSS cascade layers");
assert.equal(/virtual:stylex/u.test(`${editorCss}\n${popupCss}\n${popupSource}\n${contentSource}\n${backgroundSource}`), false,
  "StyleX development modules must not ship in the extension");
assert.equal(runtimeStylePattern.test(`${popupSource}\n${contentSource}\n${backgroundSource}`), false,
  "StyleX runtime stylesheet injection must stay disabled");
assert.equal(/\.innerHTML\s*=(?!=)/u.test(`${popupSource}\n${contentSource}\n${backgroundSource}\n${docsSource}`), false,
  "Extension bundles must not contain raw HTML assignments");
assert.equal(/(?:^|[\s"'])tailwind(?:css)?(?:[\s"'/:.-]|$)/iu
  .test(`${editorCss}\n${popupCss}\n${popupSource}\n${contentSource}\n${backgroundSource}`), false,
"Tailwind artifacts must not ship in the extension");
assert.equal(dynamicModulePattern.test(`${popupSource}\n${contentSource}\n${backgroundSource}`), false,
  "Dynamic imports and import.meta must not ship in extension JavaScript");
assert.equal(moduleDeclarationPattern.test(contentSource), false,
  "Content script must remain a classic IIFE");
assert.equal(moduleDeclarationPattern.test(backgroundSource), false,
  "Background service worker must remain a classic IIFE");
assert.equal(networkApiPattern.test(`${popupSource}\n${contentSource}\n${backgroundSource}`), false,
  "Network-capable browser APIs must not ship in extension JavaScript");
const popupElements = literalElementNames(popupSource);
const contentElements = literalElementNames(contentSource);
const backgroundElements = literalElementNames(backgroundSource);
assert.deepEqual(popupElements.filter((name) => name === "link" || automaticResourceTagPattern.test(name)), [],
  "Popup JavaScript must not create network-capable resource elements");
assert.deepEqual(contentElements.filter((name) => name === "link"), ["link"],
  "Content JavaScript may create only its one packaged editor stylesheet link");
assert.deepEqual(contentElements.filter((name) => automaticResourceTagPattern.test(name)), [],
  "Content JavaScript must not create network-capable resource elements");
assert.deepEqual(backgroundElements.filter((name) => name === "link" || automaticResourceTagPattern.test(name)), [],
  "Background JavaScript must not create resource elements");
assert.equal(/\b(?:setInterval|setTimeout)\s*\(/u.test(backgroundSource), false,
  "Background service worker must remain event driven without timers");
assert.equal(/\.storage\b/u.test(backgroundSource), false,
  "Background service worker must not read or persist extension settings");
assert.match(backgroundSource, /\.runtime\.onMessage/u,
  "Background service worker must listen for content-script state reports");
assert.match(backgroundSource, /\.tabs\.onUpdated/u,
  "Background service worker must reset action state during navigation");
assert.match(backgroundSource, /\.tabs\.onReplaced/u,
  "Background service worker must reset replaced tabs");

const popupBytes = await Promise.all(["assets/popup.js", "assets/popup.css"]
  .map(async (name) => (await stat(path.join(extensionRoot, name))).size));
assert(popupBytes.reduce((total, size) => total + size, 0) <= 75 * 1024, "Popup assets exceed 75 KiB");
const contentBytes = await Promise.all(["content.js", "assets/editor.css"]
  .map(async (name) => (await stat(path.join(extensionRoot, name))).size));
assert(contentBytes.reduce((total, size) => total + size, 0) <= 100 * 1024,
  "Content script and editor stylesheet exceed 100 KiB");
assert((await stat(path.join(extensionRoot, "background.js"))).size <= 5 * 1024,
  "Background service worker exceeds 5 KiB");
assert((await stat(path.join(extensionRoot, "assets", "corpus.json.gz"))).size <= 450 * 1024,
  "Compressed corpus exceeds 450 KiB");
assert.deepEqual(extensionFiles.filter((name) => name.endsWith(".gz")), LANGUAGES.map(({ path }) => path).sort());
for (const language of LANGUAGES) {
  const bytes = await readFile(path.join(extensionRoot, language.path));
  assert.deepEqual(bytes, await readFile(path.join(repositoryRoot, ".generated", path.basename(language.path))),
    `Packaged ${language.id} dictionary must match generated data`);
  assert(bytes.length <= (language.id === "en" ? 450 : 20) * 1024, `${language.id} dictionary exceeds its size budget`);
}
assert.match(contentSource, /assets\/corpus\.json\.gz/u, "Content bridge must load the packaged corpus path");
assert.match(contentSource, /assets\/editor\.css/u, "Content bridge must load the packaged editor stylesheet path");
assert.equal((popupSource.match(/\bfetch\b/gu) ?? []).length, 0, "Popup must not contain fetch");
assert.equal((contentSource.match(/\bfetch\b/gu) ?? []).length, 1, "Only the packaged corpus fetch is allowed");
assert.equal((backgroundSource.match(/\bfetch\b/gu) ?? []).length, 0, "Background service worker must not contain fetch");
assert.equal((popupSource.match(/\bgetURL\b/gu) ?? []).length, 0, "Popup must not load packaged resources dynamically");
assert.equal((contentSource.match(/\bgetURL\b/gu) ?? []).length, 2,
  "Content bridge may resolve only the packaged corpus and editor stylesheet URLs");
assert.equal((backgroundSource.match(/\bgetURL\b/gu) ?? []).length, 0,
  "Background service worker must not resolve or load packaged resources dynamically");
assert.equal(packageJson.private, true);
assert.equal("dependencies" in packageJson, false, "Extension libraries must be bundled from devDependencies");
assert.deepEqual(packageJson.browserslist, ["Chrome >= 111", "Firefox >= 140"]);
assert.deepEqual(packageJson.allowScripts, {
  "fsevents@2.3.3": true,
  "puppeteer@25.9.0": true,
}, "Only reviewed, pinned development install scripts may run");
assert.equal(packageJson.devDependencies.fflate, "0.8.3");
assert.equal(packageJson.devDependencies.obscenity, "0.4.6");
assert.equal(packageJson.devDependencies.preact, "10.29.8");
assert.equal(packageJson.devDependencies["@stylexjs/eslint-plugin"], "0.19.0");
assert.equal(packageJson.devDependencies["@stylexjs/stylex"], "0.19.0");
assert.equal(packageJson.devDependencies["@stylexjs/unplugin"], "0.19.0");
assert.equal("@tailwindcss/vite" in packageJson.devDependencies, false);
assert.equal("tailwindcss" in packageJson.devDependencies, false);
process.stdout.write(`Validated ${browser} MV3 manifest, ${extensionFiles.length} packaged files, size budgets, and archived v1 integrity.\n`);
