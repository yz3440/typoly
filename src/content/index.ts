import { bootstrap } from "./bootstrap.ts";

declare global {
  // Integration tests inspect the isolated extension realm through this hook.
  // It is not exposed to the host page.
  var Typoly: { runtimePromise?: ReturnType<typeof bootstrap> } | undefined;
}

globalThis.Typoly ??= {};
globalThis.Typoly.runtimePromise = bootstrap();
