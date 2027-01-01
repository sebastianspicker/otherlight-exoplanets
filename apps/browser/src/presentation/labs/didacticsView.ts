/** Owns didactics view orchestration and its stable controller exports. */
import { downloadBlob } from "../shell/download";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { buildLessonReportMarkdown, stepCredit } from "../../domain/education";
import {
  renderLessonHeader,
  renderLessonPostResponseContent,
  renderLessonPreResponseContent,
  renderPhaseProgress,
  resolveHintsForLevel,
  selectedHintLevel,
} from "./didacticsViewLessonContent";
import { renderLessonNavigation, type DidacticsViewRuntimeState } from "./didacticsViewNavigation";
import { renderResponseComposer } from "./didacticsViewResponseComposer";
import type { UiRefs } from "../shell/refs";

export type { DidacticsViewRuntimeState } from "./didacticsViewNavigation";

export function renderDidacticSignalsView(refs: UiRefs, runtime: DidacticsViewRuntimeState): void {
  const signals = runtime.latestSignals;
  const credit = stepCredit(runtime.learning, runtime.responses);
  // Hints are chosen from the checks, so they too would say whether the scenario already fits.
  const visibleHints = credit.attempted ? resolveHintsForLevel(signals, selectedHintLevel(refs)) : [];

  renderLessonHeader(refs, signals, credit);
  renderPhaseProgress(runtime, signals);
  renderLessonPreResponseContent(refs, signals, credit.attempted);
  renderResponseComposer(refs, runtime, signals);
  renderLessonPostResponseContent(refs, signals, visibleHints, credit.attempted);
  renderLessonNavigation(refs, runtime, signals);
}

export function exportDidacticReportView(
  system: BrowserScenarioDraft,
  runtime: DidacticsViewRuntimeState,
  provenance: readonly string[],
): void {
  const md = buildLessonReportMarkdown({
    courseTitle: "Exoplanet/Exomoon Guided Lab Report",
    state: runtime.learning,
    latestSignals: runtime.latestSignals,
    responses: runtime.responses,
    latestComparison: runtime.latestComparison,
    latestComparisonText: runtime.latestComparisonText,
    hintLevel: system.didactics?.hintLevel,
    provenance,
    attempted: stepCredit(runtime.learning, runtime.responses).attempted,
  });
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  downloadBlob(blob, `lesson-report-${system.didactics?.activeLessonId ?? "default"}.md`);
}

export function renderDidacticComparisonView(refs: UiRefs, text: string): void {
  if (refs.didCompareOut) refs.didCompareOut.textContent = text;
}
