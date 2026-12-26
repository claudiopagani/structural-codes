import type { ViewerMode } from "./corpusData";

export type ViewerTarget =
  | { kind: "unit"; unitId: string }
  | { kind: "block"; unitId: string; blockId: string }
  | { kind: "asset"; unitId: string; assetId: string; assetKind?: "formula" | "table" | "figure" };

export interface ViewerHistoryEntry { session: string; index: number; scrollTop: number; }

export function viewerHistoryEntry(state: unknown): ViewerHistoryEntry | null {
  if (!state || typeof state !== "object" || !("scvNavigation" in state)) return null;
  const entry = state.scvNavigation;
  return entry && typeof entry === "object" && "session" in entry && "index" in entry && "scrollTop" in entry
    && typeof entry.session === "string" && typeof entry.index === "number" && typeof entry.scrollTop === "number" ? entry as ViewerHistoryEntry : null;
}

export function withViewerHistoryEntry(state: unknown, entry: ViewerHistoryEntry) {
  return { ...(state && typeof state === "object" ? state : {}), scvNavigation: entry };
}

export function updateDeepLink(mode: ViewerMode, target: ViewerTarget, defaultMode: ViewerMode, action: "push" | "replace" = "replace", state = window.history.state) {
  const url = urlForViewerTarget(window.location.href, mode, defaultMode, target);
  window.history[`${action}State`](state, "", url);
}

export function targetFromUrl(url: URL): ViewerTarget | null {
  const unitId = url.searchParams.get("unit");
  if (!unitId) return null;
  const assetId = url.searchParams.get("asset");
  if (assetId) {
    const kind = url.searchParams.get("assetKind");
    const assetKind = kind === "formula" || kind === "table" || kind === "figure" ? kind : undefined;
    return { kind: "asset", unitId, assetId, assetKind };
  }
  const blockId = url.searchParams.get("block");
  return blockId ? { kind: "block", unitId, blockId } : { kind: "unit", unitId };
}

export function urlForViewerTarget(currentUrl: string | URL, mode: ViewerMode, defaultMode: ViewerMode, target: ViewerTarget) {
  const url = new URL(currentUrl);
  if (mode === defaultMode) url.searchParams.delete("mode");
  else url.searchParams.set("mode", mode);
  url.searchParams.set("unit", target.unitId);
  url.searchParams.delete("block");
  url.searchParams.delete("asset");
  url.searchParams.delete("assetKind");
  if (target.kind === "block") url.searchParams.set("block", target.blockId);
  if (target.kind === "asset") {
    url.searchParams.set("asset", target.assetId);
    if (target.assetKind) url.searchParams.set("assetKind", target.assetKind);
  }
  return url;
}

export function citationForTarget({ documentLabel, unitNumber, targetLabel, permalink }: { documentLabel: string; unitNumber: string; targetLabel?: string | null; permalink: string }) {
  return `${documentLabel}, § ${unitNumber}${targetLabel ? `, ${targetLabel}` : ""} — ${permalink}`;
}
