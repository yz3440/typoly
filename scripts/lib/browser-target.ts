import path from "node:path";
import { fileURLToPath } from "node:url";

import type { BrowserTarget } from "../../src/manifest.ts";

export const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

export function parseBrowserTarget(args = process.argv.slice(2)): BrowserTarget {
  const flags = args.filter((arg) => arg.startsWith("--browser"));
  if (flags.length === 0) return "chrome";
  if (flags.length !== 1 || !/^--browser=(chrome|firefox)$/u.test(flags[0] ?? "")) {
    throw new Error("Expected one --browser=chrome|firefox argument");
  }
  return flags[0]!.slice("--browser=".length) as BrowserTarget;
}

export function browserBuild(browser: BrowserTarget) {
  return {
    extensionRoot: path.join(repositoryRoot, "dist", browser === "chrome" ? "extension" : "firefox"),
    target: browser === "chrome" ? "chrome111" : "firefox140",
    browserslist: browser === "chrome" ? "Chrome >= 111" : "Firefox >= 140",
    archiveSuffix: browser === "chrome" ? "" : "-firefox",
  };
}
