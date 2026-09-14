import type { TypoOpportunity } from "../core/analyzer.ts";
import type { OverlayIssue, OverlayRectangle } from "./editor-overlay.tsx";
import { DOCS_EDITOR_SELECTOR } from "./google-docs-protocol.ts";

export interface DocsRun {
  text: string;
  font: string;
  rect: OverlayRectangle;
  visible: boolean;
}
export interface MappedDocsRun extends DocsRun { start: number; end: number }

function searchable(text: string): string { return text.replace(/\u00a0/gu, " "); }

/** Keep only positions that are unique in an ordered chain of rendered runs.
 * Never guess the first occurrence of repeated text in a virtualized document.
 */
export function mapDocsRuns(text: string, runs: readonly DocsRun[]): MappedDocsRun[] {
  const source = searchable(text);
  const groups = runs.map((run) => {
    const label = searchable(run.text);
    const candidates: number[] = [];
    if (label.trim()) {
      let start = source.indexOf(label);
      while (start !== -1 && candidates.length <= 128) {
        candidates.push(start);
        start = source.indexOf(label, start + 1);
      }
    }
    return { run, candidates: candidates.length > 128 ? [] : candidates };
  }).filter(({ candidates }) => candidates.length > 0);
  let earliestEnd = 0;
  for (const group of groups) {
    group.candidates = group.candidates.filter((start) => start >= earliestEnd);
    if (!group.candidates.length) return [];
    earliestEnd = (group.candidates[0] ?? 0) + group.run.text.length;
  }
  let latestStart = source.length;
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index];
    if (!group) continue;
    group.candidates = group.candidates.filter((start) => start + group.run.text.length <= latestStart);
    if (!group.candidates.length) return [];
    latestStart = group.candidates[group.candidates.length - 1] ?? 0;
  }
  return groups.flatMap(({ run, candidates }) => candidates.length === 1
    ? [{ ...run, start: candidates[0] as number, end: (candidates[0] as number) + run.text.length }]
    : []);
}

export function readDocsRuns(document: Document): DocsRun[] {
  const editor = document.querySelector(DOCS_EDITOR_SELECTOR);
  const window = document.defaultView;
  if (!editor || !window) return [];
  const clip = editor.getBoundingClientRect();
  const runs: DocsRun[] = [];
  const seen = new Set<string>();
  for (const element of editor.querySelectorAll<SVGRectElement>("svg rect[aria-label]")) {
    if (runs.length >= 4000) break;
    const text = element.getAttribute("aria-label") ?? "";
    const font = element.getAttribute("data-font-css") ?? element.closest("[data-font-css]")?.getAttribute("data-font-css") ?? "";
    const bounds = element.getBoundingClientRect();
    const transform = element.getScreenCTM?.();
    if (!text || !font || !bounds.width || !bounds.height || (transform && (Math.abs(transform.b) > 0.01
      || Math.abs(transform.c) > 0.01 || transform.a <= 0 || transform.d <= 0))) continue;
    if (window.getComputedStyle(element).direction === "rtl") continue;
    const key = `${text}:${bounds.left}:${bounds.top}:${bounds.width}:${bounds.height}`;
    if (seen.has(key)) continue;
    seen.add(key);
    runs.push({
      text, font,
      rect: { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height },
      visible: bounds.right > Math.max(0, clip.left) && bounds.left < Math.min(window.innerWidth, clip.right)
        && bounds.top >= Math.max(0, clip.top) && bounds.bottom <= Math.min(window.innerHeight, clip.bottom),
    });
  }
  return runs;
}

export type MeasureDocsText = (font: string, text: string) => number;
export function docsIssues(
  opportunities: readonly TypoOpportunity[], runs: readonly MappedDocsRun[], measure: MeasureDocsText,
): OverlayIssue[] {
  const issues: OverlayIssue[] = [];
  for (const opportunity of opportunities) {
    const parts = runs.filter((run) => run.visible && run.end > opportunity.start && run.start < opportunity.end);
    let covered = opportunity.start;
    const rects: OverlayRectangle[] = [];
    for (const run of parts) {
      const start = Math.max(opportunity.start, run.start);
      const end = Math.min(opportunity.end, run.end);
      if (start !== covered) break;
      const fullWidth = measure(run.font, run.text);
      const prefixWidth = measure(run.font, run.text.slice(0, start - run.start));
      const endWidth = measure(run.font, run.text.slice(0, end - run.start));
      const scale = run.rect.width / fullWidth;
      if (!Number.isFinite(scale) || scale <= 0 || endWidth <= prefixWidth) break;
      rects.push({ left: run.rect.left + prefixWidth * scale, top: run.rect.top,
        width: (endWidth - prefixWidth) * scale, height: run.rect.height });
      covered = end;
    }
    if (covered === opportunity.end && rects.length) {
      issues.push({ id: `docs-${opportunity.start}-${opportunity.end}`, opportunity, rects });
    }
  }
  return issues;
}
