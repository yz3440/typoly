import reactHooks from "eslint-plugin-react-hooks";
import stylex from "@stylexjs/eslint-plugin";
import tseslint from "typescript-eslint";

const browserGlobals = {
  chrome: "readonly", document: "readonly", window: "readonly", globalThis: "readonly",
  MutationObserver: "readonly", Node: "readonly", NodeFilter: "readonly", queueMicrotask: "readonly",
  setTimeout: "readonly", clearTimeout: "readonly", URL: "readonly", TextDecoder: "readonly",
  performance: "readonly", fetch: "readonly", DecompressionStream: "readonly",
};
const nodeGlobals = { Buffer: "readonly", console: "readonly", process: "readonly", URL: "readonly", performance: "readonly" };

export default [
  { ignores: [".generated/**", "archive/**", "coverage/**", "dist/**", "node_modules/**"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaVersion: 2024, sourceType: "module", ecmaFeatures: { jsx: true } }, globals: browserGlobals },
    plugins: { "@stylexjs": stylex, "@typescript-eslint": tseslint.plugin, "react-hooks": reactHooks },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "eqeqeq": "error", "no-eval": "error", "no-implied-eval": "error", "no-new-func": "error", "prefer-const": "error",
      "no-unused-vars": "off", "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@stylexjs/no-unused": "error", "@stylexjs/valid-styles": "error",
      ...reactHooks.configs.flat.recommended.rules,
    },
  },
  {
    files: ["scripts/**/*.ts", "test/**/*.{ts,tsx}", "vitest.config.ts"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaVersion: 2024, sourceType: "module", ecmaFeatures: { jsx: true } }, globals: { ...browserGlobals, ...nodeGlobals } },
    plugins: { "@typescript-eslint": tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "eqeqeq": "error", "no-eval": "error", "no-implied-eval": "error", "no-new-func": "error", "prefer-const": "error",
      "no-unused-vars": "off", "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
];
