import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";
import stylex from "@stylexjs/unplugin";

export default defineConfig({
  plugins: [
    stylex.rollup({
      dev: false,
      runtimeInjection: false,
      test: true,
      useCSSLayers: false,
    }),
    preact(),
  ],
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
    restoreMocks: true,
    testTimeout: 10_000,
  },
});
