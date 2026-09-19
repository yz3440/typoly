import type { Language } from "./languages.ts";

export interface Settings {
  schemaVersion: 4;
  languages: Language[];
  enabled: boolean;
  intensity: number;
  writingIntensity: number;
  excludedHosts: string[];
  writingSuggestions: boolean;
}

export type PageStatus =
  | "initializing"
  | "active"
  | "restored"
  | "inactive"
  | "unsupported";

export interface PageState {
  writingSupport?: "initializing" | "available" | "unavailable" | "read-only";
  supported: boolean;
  hostname: string | null;
  status: PageStatus;
  ready: boolean;
  replacementCount: number;
  reason?: string;
}

export type ActionVisualState = "active" | "inactive" | "neutral";

export const messages = Object.freeze({
  GET_PAGE_STATE: "typoly:get-page-state",
  RESTORE_PAGE: "typoly:restore-page",
  REAPPLY_PAGE: "typoly:reapply-page",
  REPORT_ACTION_STATE: "typoly:report-action-state",
} as const);

export type PageMessage = {
  type:
    | typeof messages.GET_PAGE_STATE
    | typeof messages.RESTORE_PAGE
    | typeof messages.REAPPLY_PAGE;
};

export interface ActionStateReport {
  type: typeof messages.REPORT_ACTION_STATE;
  state: ActionVisualState;
}

export type TypolyMessage = PageMessage | ActionStateReport;

function isExactMessageShape(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actualKeys = Object.keys(value).sort();
  const expectedKeys = [...keys].sort();
  return actualKeys.length === expectedKeys.length
    && actualKeys.every((key, index) => key === expectedKeys[index]);
}

export function isPageMessage(value: unknown): value is PageMessage {
  if (!isExactMessageShape(value, ["type"])) return false;
  return value.type === messages.GET_PAGE_STATE
    || value.type === messages.RESTORE_PAGE
    || value.type === messages.REAPPLY_PAGE;
}

export function isActionStateReport(value: unknown): value is ActionStateReport {
  if (!isExactMessageShape(value, ["state", "type"])) return false;
  return value.type === messages.REPORT_ACTION_STATE
    && (value.state === "active" || value.state === "inactive" || value.state === "neutral");
}

export function pageStateToActionVisualState(state: Pick<PageState, "status">): ActionVisualState {
  if (state.status === "initializing" || state.status === "active") return "active";
  if (state.status === "inactive" || state.status === "restored") return "inactive";
  return "neutral";
}

export type WeightedCandidate = readonly [candidate: string, weight: number];
export type LegacyCorpusEntry = readonly [
  source: string,
  totalWeight: number,
  candidates: readonly WeightedCandidate[],
];
export type LegacyCorpus = readonly LegacyCorpusEntry[];

export interface CorpusRecord {
  totalWeight: number;
  candidates: readonly WeightedCandidate[];
}

export type CorpusIndex = Readonly<Record<string, CorpusRecord>>;

export type CompactCorpusRecord = readonly [
  totalWeight: number,
  ...candidateWeightPairs: Array<string | number>,
];
export type CompactCorpus = Readonly<Record<string, CompactCorpusRecord>>;
