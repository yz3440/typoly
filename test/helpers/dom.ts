import { JSDOM } from "jsdom";

export function createDom(
  html = "<!doctype html><html><head></head><body></body></html>",
  { url = "https://example.com/page" }: { url?: string } = {},
): JSDOM {
  return new JSDOM(html, { pretendToBeVisual: true, url });
}

export async function settleMutations(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
