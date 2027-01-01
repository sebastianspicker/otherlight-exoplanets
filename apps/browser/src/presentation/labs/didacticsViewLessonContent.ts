/** Renders lesson text, feedback, and supporting teaching content. */
import type { DidacticSignals, LessonFocusControl } from "../../domain/model/types";
import { toFiniteNumber } from "../../domain/model/units";
import {
  DEFAULT_LESSON_ID,
  getLessonById,
  getLessonStepPhases,
  LESSON_FAMILY_LABELS,
  LESSON_FOCUS_CONTROL_LABELS,
  signalText,
} from "../../domain/education";
import type { UiRefs } from "../shell/refs";
import { rebuildIfChanged, setTextIfChanged } from "./didacticsViewRebuild";
import type { DidacticsViewRuntimeState } from "./didacticsViewNavigation";

type HintLevel = "L1" | "L2" | "L3";

export const selectedHintLevel = (refs: UiRefs): HintLevel => {
  const value = refs.didHintLevelSelect?.value;
  if (value === "L1" || value === "L2" || value === "L3") return value;
  return "L1";
};

export const resolveHintsForLevel = (signals: DidacticSignals | undefined, level: HintLevel): string[] =>
  signals?.hintLevels?.[level] ?? [];

type Credit = { attempted: boolean; missing: string[]; blockedBy?: string };

export const renderLessonHeader = (
  refs: UiRefs,
  signals: DidacticSignals | undefined,
  credit: Credit,
): void => {
  if (refs.didLessonStatus) setTextIfChanged(refs.didLessonStatus, lessonStatusText(signals, credit));
  if (refs.didLessonSummary) setTextIfChanged(refs.didLessonSummary, lessonSummaryText(signals));
  if (refs.didLessonMeta) renderLessonVocabulary(refs.didLessonMeta, signals);
};

export const renderPhaseProgress = (
  runtime: DidacticsViewRuntimeState,
  signals: DidacticSignals | undefined,
): void => {
  const progress = typeof document === "undefined" ? null : document.getElementById("didProgress");
  if (!progress) return;
  const lesson = getLessonById(runtime.learning.lessonId) ?? getLessonById(DEFAULT_LESSON_ID)!;
  const phases = getLessonStepPhases(lesson, runtime.learning.stepIndex);
  const phaseIndex = Math.max(0, Math.min(runtime.learning.phaseIndex ?? 0, Math.max(phases.length - 1, 0)));
  const stepNumber = Math.max(0, runtime.learning.stepIndex) + 1;
  setTextIfChanged(
    progress,
    signals
      ? `Step ${stepNumber} of ${lesson.steps.length}, phase ${phaseIndex + 1} of ${Math.max(phases.length, 1)}`
      : "Choose a lesson to begin.",
  );
};

export const renderLessonPreResponseContent = (
  refs: UiRefs,
  signals: DidacticSignals | undefined,
  attempted: boolean,
): void => {
  renderPhaseText(refs, signals);
  // The result would answer the prediction that the learner has not made yet.
  renderInterpretation(refs, attempted ? signals : undefined);
  renderWorkedExample(refs, signals);
  renderObservationList(refs, signals);
};

export const renderLessonPostResponseContent = (
  refs: UiRefs,
  signals: DidacticSignals | undefined,
  visibleHints: string[],
  attempted: boolean,
): void => {
  renderFocusList(refs, signals);
  syncQuickControlFocusUi(refs, signals?.focusControls ?? []);
  renderHintList(refs, visibleHints);
  renderMisconceptionList(refs, signals);
  // Observed values and results answer the prediction, like the interpretation.
  const result = attempted ? signals : undefined;
  renderCheckList(refs, result);
  renderFormulaList(refs, result);
};

const lessonStatusText = (
  signals: DidacticSignals | undefined,
  { attempted, missing, blockedBy }: Credit,
): string => {
  if (!signals) return "Didactics disabled.";
  const rubric = signals.rubricV2 ? ` · rubric ${(signals.rubricV2.score * 100).toFixed(0)}%` : "";
  const score = attempted
    ? `criteria met ${(toFiniteNumber(signals.score, 0) * 100).toFixed(0)}%${rubric}`
    : "not attempted yet";
  const open = missing.length > 0 ? ` · still to answer: ${missing.join(", ")}` : "";
  const blocked = blockedBy ? ` · counts after: ${blockedBy}` : "";
  const family = signals.lessonFamily ? LESSON_FAMILY_LABELS[signals.lessonFamily] : "Lesson";
  return `${family} · ${signals.lessonTitle ?? "Lesson"} · ${signals.stepTitle ?? ""} · ${signals.phaseTitle ?? ""} · ${score}${open}${blocked}`;
};

const lessonSummaryText = (signals: DidacticSignals | undefined): string => {
  return signals
    ? `${signals.lessonSummary ?? ""} Goal: ${signals.teachingGoal ?? ""}`
    : "No active lesson summary.";
};

const renderLessonVocabulary = (container: HTMLElement, signals: DidacticSignals | undefined): void => {
  const vocabulary = signals?.learnerVocabulary ?? [];
  container.hidden = vocabulary.length === 0;
  rebuildIfChanged(container, vocabulary, () => {
    for (const term of vocabulary) {
      const tag = document.createElement("span");
      tag.className = "lab-vocab-tag";
      tag.textContent = term;
      container.append(tag);
    }
  });
};

const renderPhaseText = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  if (refs.didPhaseTitle)
    setTextIfChanged(refs.didPhaseTitle, signals?.phaseTitle ?? "No active lesson phase.");
  if (refs.didPhasePrompt) {
    setTextIfChanged(
      refs.didPhasePrompt,
      signals?.phasePrompt ?? signals?.prompt ?? "No active lesson prompt.",
    );
  }
};

const renderInterpretation = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  if (!refs.didInterpretation) return;
  if (!signals?.interpretation) {
    setTextIfChanged(refs.didInterpretation, "");
    refs.didInterpretation.hidden = true;
    return;
  }
  refs.didInterpretation.hidden = false;
  setTextIfChanged(
    refs.didInterpretation,
    `What happened: ${signals.interpretation.headline} What it means: ${signals.interpretation.observation} Next action: ${signals.interpretation.nextAction}`,
  );
};

const renderWorkedExample = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didWorkedExample;
  if (!container) return;
  const example = signals?.workedExample;
  container.hidden = !example;
  rebuildIfChanged(container, example ?? null, () => {
    if (!example) return;
    const title = document.createElement("strong");
    title.textContent = example.title;
    const body = document.createElement("div");
    body.textContent = example.body;
    const takeaway = document.createElement("div");
    takeaway.className = "help";
    takeaway.textContent = `Takeaway: ${example.takeaway}`;
    container.append(title, body, takeaway);
  });
};

const renderObservationList = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didObservationList;
  if (!container) return;
  const checklist = signals?.phaseChecklist ?? [];
  container.hidden = checklist.length === 0;
  renderPlainRows(
    container,
    checklist.map((item) => `Observe: ${item}`),
  );
};

const renderFocusList = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didFocusList;
  if (!container) return;
  const focusControls = signals?.focusControls ?? [];
  container.hidden = focusControls.length === 0;
  renderPlainRows(
    container,
    focusControls.map((controlId) => `Focus control: ${LESSON_FOCUS_CONTROL_LABELS[controlId] ?? controlId}`),
  );
};

const syncQuickControlFocusUi = (refs: UiRefs, focusControls: LessonFocusControl[]): void => {
  const root = refs.quickControlsRootEl;
  if (!root) return;
  const focus = new Set(focusControls);
  for (const card of Array.from(root.querySelectorAll<HTMLElement>("[data-quick-control]"))) {
    const controlId = card.dataset.quickControl as LessonFocusControl | undefined;
    const focused = controlId ? focus.has(controlId) : false;
    card.classList.toggle("quickControl--focus", focused);
    card.classList.toggle("quickControl--dimmed", focus.size > 0 && !focused);
  }
};

const renderHintList = (refs: UiRefs, visibleHints: string[]): void => {
  if (!refs.didHintList) return;
  refs.didHintList.hidden = visibleHints.length === 0;
  renderPlainRows(refs.didHintList, visibleHints);
};

const renderMisconceptionList = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didMisconceptionList;
  if (!container) return;
  const misconceptions = signals?.misconceptions ?? [];
  container.hidden = misconceptions.length === 0;
  renderPlainRows(
    container,
    misconceptions.map((item) => `Watch out: ${item.message}`),
  );
};

const renderPlainRows = (container: HTMLElement, rows: string[]): void => {
  rebuildIfChanged(container, rows, () => {
    for (const text of rows) {
      const row = document.createElement("div");
      row.textContent = text;
      container.appendChild(row);
    }
  });
};

const renderCheckList = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didCheckList;
  if (!container) return;
  const checks = signals?.checks ?? [];
  container.hidden = checks.length === 0;
  rebuildIfChanged(container, checks, () => {
    for (const check of checks) appendCheckRows(container, check);
  });
};

const appendCheckRows = (
  container: HTMLElement,
  check: NonNullable<DidacticSignals["checks"]>[number],
): void => {
  const row = document.createElement("div");
  row.className = `check-item ${check.passed ? "check-pass" : "check-fail"}`;
  row.textContent = `${check.passed ? "On target" : "Still adjusting"}: ${check.statusText ?? check.label}`;
  container.appendChild(row);
  const detail = document.createElement("div");
  detail.className = "help";
  detail.textContent = `Observed ${signalText(check.observed)}; expected ${check.expected ?? "not stated"}`;
  container.appendChild(detail);
};

const renderFormulaList = (refs: UiRefs, signals: DidacticSignals | undefined): void => {
  const container = refs.didFormulaList;
  if (!container) return;
  const formulas = (signals?.formulas ?? []).filter((formula) => Number.isFinite(formula.value));
  container.hidden = formulas.length === 0;
  rebuildIfChanged(container, formulas, () => {
    for (const formula of formulas) {
      const row = document.createElement("div");
      row.textContent = `${formula.title} (${formula.relation}): ${signalText(formula.value, formula.unit)}`;
      container.appendChild(row);
    }
  });
};
