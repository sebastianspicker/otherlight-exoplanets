/**
 * Holds the scenario apply flow and product-mode helpers.
 */
import type { LessonSimMode, BrowserScenarioDraft } from "../../domain/model/types";
import { getLabSystemByControlValue, getLabSystemById } from "../../domain/model/labs";
import { cloneParams } from "../../domain/model/clone";
import { buildBinaryLabParams, DEFAULT_BINARY_LAB_CONFIG_V4 } from "../../application/catalog/binaryLab";
import { getPresetById } from "../../application/catalog/presets";
import { EXOMOON_LAB_PRESET_ID } from "../../application/catalog/presetsEdgeCasesSurface";
import {
  buildParamsFromRealSystem,
  formatRealSystemMeta,
  getRealSystemById,
} from "../../application/catalog/realSystems";
import type { UiRefs } from "../shell/refs";
import { setHidden } from "../shell/dom";
import { loadParamsIntoUI } from "./params/load";
import { syncAllEnableStates } from "./enable";
import { applyObserverModeContract, readUiMode, type UiMode } from "../shell/mode";
import { readProductMode } from "../shell/productMode";
import { syncQuickControlsFromInputs } from "./quickControls";
import { syncSliderMirrorsFromInputs } from "../playback/actions";
import {
  carryDidacticsRuntime,
  ensureDidacticsConfig,
  renderDidacticComparison,
  switchDidacticsLesson,
  syncDidacticsControlsFromParams,
} from "../labs/didactics";
import { syncNoiseStateFromParams, type NoiseState } from "../../application/runtime/noise";
import {
  canEditParams,
  canRevealSky,
  resetBinaryLabState,
  isHypothesisLocked,
  type BinaryLabState,
} from "../../domain/education/binaryLab";
import type { DidacticsRuntimeState } from "../labs/didactics";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";

const BINARY_MODE_VALUE = getLabSystemById("binary-stars").controlValue;
export const PRESET_MODE_VALUE = getLabSystemById("transit-exomoon").controlValue;
export const LAB_PRODUCT_MODE_VALUE = "lab";
export const SIMULATION_PRODUCT_MODE_VALUE = "simulation";

export type ScenarioFlowState = {
  scenarioDefaults: BrowserScenarioDraft;
  params: BrowserScenarioDraft;
  /** The parameters as last loaded, before any change by the user. */
  loaded?: { params: BrowserScenarioDraft; fromFile: boolean };
  didacticsRuntime: DidacticsRuntimeState;
  noise: NoiseState;
  binaryLabState: BinaryLabState;
  /** Runtime settings restored from a workspace; cleared by any full scenario load that is not a restore. */
  workspaceScenarioSettings?: object;
  comparisonCurveSeries?: LightCurveOverlaySeries[];
  comparisonInset?: LightCurveComparisonInset;
  comparisonGhosts?: SceneGhostGeometry[];
  comparisonBadges?: LightCurveBadge[];
};

export type ScenarioFlowDeps = {
  refs: UiRefs;
  state: ScenarioFlowState;
  getTimeSec: () => number;
  rebuildSimulationFromParams: () => Promise<void>;
  resetSimTimeAndLC: (opts?: { resetNoise?: boolean }) => void;
};

type QueuedScenarioApply = {
  run: () => Promise<void>;
  waiters: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
};

export type ScenarioApplyGuard = {
  applying: boolean;
  pendingApply?: QueuedScenarioApply | null;
};

export type ApplyScenarioParamsOptions = {
  syncUi?: boolean;
  resetNoise?: boolean;
  /**
   * Start a fresh binary-lab hypothesis/reveal state. Defaults to true for a full
   * scenario load (UI sync and noise reset), which covers preset, real-system,
   * and workspace loads; parameter applies and resets keep the learner's state.
   */
  resetBinaryLab?: boolean;
  /** Keep restored workspace runtime settings (used by workspace restore, which sets them first). */
  keepWorkspaceSettings?: boolean;
};

export function isLabProductModeActive(refs: UiRefs): boolean {
  return readProductMode(refs.productModeSelect?.value) === LAB_PRODUCT_MODE_VALUE;
}

export function isBinaryModeActive(refs: UiRefs): boolean {
  return (
    isLabProductModeActive(refs) && (refs.simModeSelect?.value ?? PRESET_MODE_VALUE) === BINARY_MODE_VALUE
  );
}

type BinaryLabUiStatus = {
  active: boolean;
  hypothesis: string;
  hypothesisLocked: boolean;
  skyVisible: boolean;
  canEdit: boolean;
  canReveal: boolean;
};

function activeLessonSimMode(refs: UiRefs): LessonSimMode {
  return isBinaryModeActive(refs) ? "binary-lab" : "preset-lab";
}

function lockParameterPanel(locked: boolean): void {
  const form = document.getElementById("paramForm");
  if (!form) return;
  const controls = form.querySelectorAll<
    HTMLInputElement | HTMLSelectElement | HTMLButtonElement | HTMLTextAreaElement
  >("input, select, button, textarea");
  for (const ctrl of controls) ctrl.disabled = locked;
}

function syncBinaryModeSurfaceVisibility(active: boolean): void {
  const paramForm = document.getElementById("paramForm");
  const binaryLabParamNotice = document.getElementById("binaryLabParamNotice");
  const ocSection = document.getElementById("ocSection");

  if (paramForm) setHidden(paramForm, active);
  if (binaryLabParamNotice) setHidden(binaryLabParamNotice, !active);
  if (ocSection) setHidden(ocSection, active);
}

export function syncBinaryLabUiState(refs: UiRefs, binaryLabState: BinaryLabState): void {
  const status = resolveBinaryLabUiStatus(refs, binaryLabState);
  syncBinaryModeSurfaceVisibility(status.active);
  syncBinaryLabControls(refs, status);
  syncBinaryLabSky(refs, status);
  lockParameterPanel(!status.canEdit);
  // After unlocking, re-apply feature toggle states so that controls disabled
  // by their parent feature (e.g. moon inputs when moon is off) stay disabled.
  if (status.canEdit) {
    syncAllEnableStates(refs);
    syncQuickControlsFromInputs(refs);
  }
}

function resolveBinaryLabUiStatus(refs: UiRefs, binaryLabState: BinaryLabState): BinaryLabUiStatus {
  const active = isBinaryModeActive(refs);
  return {
    active,
    hypothesis: binaryLabState.hypothesis ?? "",
    hypothesisLocked: isHypothesisLocked(binaryLabState),
    skyVisible: !active || binaryLabState.skyVisible,
    canEdit: !active || canEditParams(binaryLabState),
    canReveal: active && canRevealSky(binaryLabState) && !binaryLabState.revealed,
  };
}

const syncBinaryLabControls = (refs: UiRefs, status: BinaryLabUiStatus): void => {
  setOptionalHidden(refs.didBinaryControls, !status.active);
  // Mirror the state so a stale hypothesis never stays selected after a reset.
  if (refs.didHypothesisSelect) refs.didHypothesisSelect.value = status.hypothesis;
  setOptionalDisabled(refs.didHypothesisSelect, !status.active || status.hypothesisLocked);
  setOptionalDisabled(refs.didRevealSkyBtn, !status.canReveal);
};

function setOptionalHidden(el: HTMLElement | null | undefined, hidden: boolean): void {
  if (el) el.hidden = hidden;
}

function setOptionalDisabled(
  el: HTMLButtonElement | HTMLSelectElement | null | undefined,
  disabled: boolean,
): void {
  if (el) el.disabled = disabled;
}

let focusBeforeApply: HTMLElement | null = null;

function setScenarioApplyBusy(refs: UiRefs, busy: boolean, statusEl?: HTMLElement | null): void {
  const controls: Array<HTMLElement | null> = [
    refs.simModeSelect,
    refs.runtimeModeSelect,
    refs.presetSelect,
    refs.realSystemSelect,
    refs.btnApplyParams,
    refs.btnResetParams,
    refs.btnStart,
    refs.btnReset,
    refs.btnClearLC,
  ];
  if (busy) focusBeforeApply = document.activeElement as HTMLElement | null;
  for (const el of controls) {
    if (!el) continue;
    if ("disabled" in el) (el as HTMLButtonElement | HTMLInputElement | HTMLSelectElement).disabled = busy;
  }
  const main = document.getElementById("main");
  if (main) main.setAttribute("aria-busy", busy ? "true" : "false");
  // Disabling the focused control drops the focus to the page; give it back unless the user moved on.
  if (!busy && focusBeforeApply?.isConnected && document.activeElement === document.body) {
    focusBeforeApply.focus({ preventScroll: true });
  }
  if (busy && statusEl) statusEl.textContent = "Applying scenario...";
}

type ScenarioApplyOutcome = { ok: true } | { ok: false; error: unknown };

async function runScenarioApply(run: () => Promise<void>): Promise<ScenarioApplyOutcome> {
  try {
    await run();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

function settleScenarioApply(request: QueuedScenarioApply, outcome: ScenarioApplyOutcome): void {
  for (const waiter of request.waiters) {
    if (outcome.ok) waiter.resolve();
    else waiter.reject(outcome.error);
  }
}

async function drainScenarioApplyQueue(
  guard: ScenarioApplyGuard,
  refs: UiRefs,
  first: QueuedScenarioApply,
): Promise<void> {
  let request: QueuedScenarioApply | null = first;
  while (request) {
    guard.pendingApply = null;
    const outcome = await runScenarioApply(request.run);
    const next: QueuedScenarioApply | null = guard.pendingApply ?? null;
    if (!next) {
      guard.applying = false;
      setScenarioApplyBusy(refs, false);
    }
    settleScenarioApply(request, outcome);
    request = next;
  }
}

export function withScenarioApplyGuard(
  guard: ScenarioApplyGuard,
  refs: UiRefs,
  statusEl: HTMLElement | null | undefined,
  run: () => Promise<void>,
): Promise<void> {
  // UI changes can arrive while a runtime rebuild is still preparing. Keep the
  // rebuilds serialized and run only the latest requested follow-up. Every
  // caller settles with the outcome of the run that served its request: a
  // superseded request shares the outcome of the run that replaced it, and a
  // queued run still runs after the current run fails.
  return new Promise<void>((resolve, reject) => {
    const request: QueuedScenarioApply = { run, waiters: [{ resolve, reject }] };
    if (guard.applying) {
      const superseded = guard.pendingApply;
      if (superseded) request.waiters.unshift(...superseded.waiters);
      guard.pendingApply = request;
      return;
    }
    guard.applying = true;
    setScenarioApplyBusy(refs, true, statusEl ?? null);
    void drainScenarioApplyQueue(guard, refs, request);
  });
}

async function applyPresetById(deps: ScenarioFlowDeps, id: string): Promise<void> {
  const { state, refs } = deps;
  const preset = getPresetById(id);
  const previousDefaults = state.scenarioDefaults;
  const previousDescription = refs.presetDesc.textContent;
  state.scenarioDefaults = cloneParams(preset.params);
  refs.presetDesc.textContent = preset.description;
  try {
    await applyScenarioParams(deps, state.scenarioDefaults);
  } catch (error) {
    state.scenarioDefaults = previousDefaults;
    refs.presetDesc.textContent = previousDescription;
    throw error;
  }
}

async function applyRealSystemById(deps: ScenarioFlowDeps, id: string): Promise<void> {
  const { state, refs } = deps;
  const entry = getRealSystemById(id);
  if (!entry) return;
  const previousDefaults = state.scenarioDefaults;
  const previousMeta = refs.realSystemMeta?.textContent ?? "";
  state.scenarioDefaults = cloneParams(buildParamsFromRealSystem(id));
  if (refs.realSystemMeta) refs.realSystemMeta.textContent = formatRealSystemMeta(entry);
  try {
    await applyScenarioParams(deps, state.scenarioDefaults);
  } catch (error) {
    state.scenarioDefaults = previousDefaults;
    if (refs.realSystemMeta) refs.realSystemMeta.textContent = previousMeta;
    throw error;
  }
}

async function applyBinaryLabScenario(deps: ScenarioFlowDeps): Promise<void> {
  const { state, refs } = deps;
  const previousDefaults = state.scenarioDefaults;
  const previousDescription = refs.presetDesc.textContent;
  adoptSelectedScenarioDefaults(deps);
  if (refs.realSystemSelect) refs.realSystemSelect.value = "";
  if (refs.realSystemMeta) refs.realSystemMeta.textContent = "";
  try {
    await applyScenarioParams(deps, state.scenarioDefaults);
  } catch (error) {
    state.scenarioDefaults = previousDefaults;
    refs.presetDesc.textContent = previousDescription;
    throw error;
  }
}

/**
 * Points "Reset parameters" and the scenario texts at the scenario the controls name, without
 * loading it: an opened workspace brings its own parameters.
 */
export function adoptSelectedScenarioDefaults(deps: Pick<ScenarioFlowDeps, "refs" | "state">): void {
  const { state, refs } = deps;
  if (isBinaryModeActive(refs)) {
    state.scenarioDefaults = cloneParams(buildBinaryLabParams(DEFAULT_BINARY_LAB_CONFIG_V4));
    refs.presetDesc.textContent = getLabSystemByControlValue(BINARY_MODE_VALUE).description;
    return;
  }
  const realId = isLabProductModeActive(refs) ? "" : (refs.realSystemSelect?.value ?? "");
  const realSystem = realId ? getRealSystemById(realId) : undefined;
  if (refs.realSystemMeta)
    refs.realSystemMeta.textContent = realSystem ? formatRealSystemMeta(realSystem) : "";
  if (realSystem) {
    state.scenarioDefaults = cloneParams(buildParamsFromRealSystem(realId));
    return;
  }
  const preset = getPresetById(refs.presetSelect.value);
  state.scenarioDefaults = cloneParams(preset.params);
  refs.presetDesc.textContent = preset.description;
}

/** Shows a draft in every parameter control: fields, enable states, quick controls and sliders. */
export function loadFormFromParams(refs: UiRefs, params: BrowserScenarioDraft): void {
  loadParamsIntoUI(params, refs);
  syncAllEnableStates(refs);
  syncQuickControlsFromInputs(refs);
  syncSliderMirrorsFromInputs();
}

function shouldResetBinaryLab(options: ApplyScenarioParamsOptions): boolean {
  if (options.resetBinaryLab !== undefined) return options.resetBinaryLab;
  return options.syncUi !== false && options.resetNoise !== false;
}

/** Form applies and a change of detail keep the user's parameters; everything else loads new ones. */
const shouldRecordAsLoaded = (options: ApplyScenarioParamsOptions): boolean =>
  options.syncUi !== false && options.resetNoise !== false;

/** The lesson, its progress and the answers outlive any apply; a workspace restore overwrites them later. */
function didacticsRuntimeAfterApply(
  { state, refs, getTimeSec }: ScenarioFlowDeps,
  previous: Pick<ScenarioFlowState, "params" | "didacticsRuntime">,
  keepWorkspaceSettings: boolean | undefined,
): ScenarioFlowState["didacticsRuntime"] {
  const lessonMode = activeLessonSimMode(refs);
  if (!keepWorkspaceSettings) {
    return carryDidacticsRuntime(
      state.params,
      previous.params,
      previous.didacticsRuntime,
      getTimeSec(),
      lessonMode,
    );
  }
  const lessonId = state.params.didactics?.activeLessonId ?? previous.didacticsRuntime.learning.lessonId;
  return switchDidacticsLesson(state.params, previous.didacticsRuntime, lessonId, getTimeSec(), lessonMode);
}

/** Runs together with the new parameters: a rebuild takes time, and meanwhile they must not count as changed. */
function recordLoaded(state: ScenarioFlowState, options: ApplyScenarioParamsOptions, mode: UiMode): void {
  applyObserverModeContract(state.params, mode);
  if (shouldRecordAsLoaded(options)) {
    state.loaded = { params: cloneParams(state.params), fromFile: options.keepWorkspaceSettings === true };
  } else if (state.loaded) {
    // The detail level decides the observer on both sides, so that it does not count as a change.
    state.loaded = { ...state.loaded, params: cloneParams(state.loaded.params) };
    applyObserverModeContract(state.loaded.params, mode);
  }
}

export async function applyScenarioParams(
  deps: ScenarioFlowDeps,
  nextParams: BrowserScenarioDraft,
  options: ApplyScenarioParamsOptions = {},
): Promise<void> {
  const { state, refs } = deps;
  const previous = {
    params: state.params,
    loaded: state.loaded,
    didacticsRuntime: state.didacticsRuntime,
    noise: state.noise,
    binaryLabState: state.binaryLabState,
    workspaceScenarioSettings: state.workspaceScenarioSettings,
    comparisonCurveSeries: state.comparisonCurveSeries,
    comparisonInset: state.comparisonInset,
    comparisonGhosts: state.comparisonGhosts,
    comparisonBadges: state.comparisonBadges,
  };
  state.params = ensureDidacticsConfig(cloneParams(nextParams));
  state.comparisonCurveSeries = undefined;
  state.comparisonInset = undefined;
  state.comparisonGhosts = undefined;
  state.comparisonBadges = undefined;
  recordLoaded(state, options, readUiMode(refs.uiModeSelect.value));
  state.didacticsRuntime = didacticsRuntimeAfterApply(deps, previous, options.keepWorkspaceSettings);
  renderDidacticComparison(refs, "");
  if (shouldResetBinaryLab(options)) {
    state.binaryLabState = resetBinaryLabState(
      DEFAULT_BINARY_LAB_CONFIG_V4.binaryLab,
      state.didacticsRuntime.responses,
    );
    if (!options.keepWorkspaceSettings && state.workspaceScenarioSettings)
      state.workspaceScenarioSettings = {};
  }
  if (options.syncUi !== false) {
    loadFormFromParams(refs, state.params);
  } else {
    syncAllEnableStates(refs);
    syncQuickControlsFromInputs(refs);
  }
  syncDidacticsControlsFromParams(state.params, refs, activeLessonSimMode(refs));
  state.noise = syncNoiseStateFromParams(state.noise, state.params);
  try {
    await deps.rebuildSimulationFromParams();
    deps.resetSimTimeAndLC({ resetNoise: options.resetNoise ?? true });
    syncBinaryLabUiState(refs, state.binaryLabState);
  } catch (error) {
    Object.assign(state, previous);
    renderDidacticComparison(refs, previous.didacticsRuntime.latestComparisonText ?? "");
    // A form apply (syncUi false) keeps the user's typed values so they can correct and retry.
    if (options.syncUi !== false) loadFormFromParams(refs, state.params);
    syncDidacticsControlsFromParams(state.params, refs, activeLessonSimMode(refs));
    syncBinaryLabUiState(refs, state.binaryLabState);
    throw error;
  }
}

export async function applyActiveScenarioForMode(deps: ScenarioFlowDeps): Promise<void> {
  const { refs } = deps;
  if (!isLabProductModeActive(refs)) {
    const realId = refs.realSystemSelect?.value ?? "";
    if (realId) {
      await applyRealSystemById(deps, realId);
      return;
    }
    await applyPresetById(deps, refs.presetSelect.value);
    return;
  }
  if (isBinaryModeActive(refs)) {
    await applyBinaryLabScenario(deps);
    return;
  }
  if (refs.realSystemSelect) refs.realSystemSelect.value = "";
  if (refs.realSystemMeta) refs.realSystemMeta.textContent = "";
  const hasMoon = getPresetById(refs.presetSelect.value).params.moon !== undefined;
  alignPresetWithLesson(refs, deps.state.didacticsRuntime.learning.lessonId, hasMoon);
  await applyPresetById(deps, refs.presetSelect.value);
}

const EXOMOON_LESSON_ID = "exomoon-transit-lab";

/**
 * The exomoon lesson needs a moon, which the default scenario leaves out; the other lessons go back
 * to that scenario when the exomoon system is still selected. True when another scenario is now selected.
 */
export function alignPresetWithLesson(refs: UiRefs, lessonId: string, hasMoon: boolean): boolean {
  const selected = refs.presetSelect.value;
  let next = selected;
  if (lessonId === EXOMOON_LESSON_ID) next = hasMoon ? selected : EXOMOON_LAB_PRESET_ID;
  else if (selected === EXOMOON_LAB_PRESET_ID) next = "default";
  refs.presetSelect.value = next;
  return next !== selected;
}

function syncBinaryLabSky(refs: UiRefs, status: BinaryLabUiStatus): void {
  if (refs.skyBlackboxHint) refs.skyBlackboxHint.hidden = status.skyVisible;
  refs.skyCanvas.classList.toggle("skyCanvas--hidden", !status.skyVisible);
  const skySummary = document.getElementById("skySummary");
  if (status.active && skySummary) {
    skySummary.textContent = status.skyVisible
      ? "Detached-binary sky-plane geometry revealed; the current component positions are shown above."
      : "Detached-binary sky-plane geometry is hidden until a hypothesis is selected and the learner reveals the sky.";
  }
}
