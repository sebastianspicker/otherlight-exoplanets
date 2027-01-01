/** Owns portable workspace documents and URL-history restoration for one bootstrap instance. */

import { downloadBlob } from "../shell/download";
import { toEducationScenarioV4 } from "../../application/browserScenarioAdapter";
import type { BinaryLabConfigV4 } from "../../domain/simulation/v4/types";
import { readBootstrapRuntimeMode } from "../../application/runtime/runtimeArgs";
import { observerLossText, readUiMode, syncUiModeVisibility } from "../shell/mode";
import { readProductMode, syncProductModeVisibility } from "../shell/productMode";
import {
  parseProductViewState,
  type ProductViewState,
  type ProductViewStateParseResult,
} from "../../application/productViewState";
import type { UiRefs } from "../shell/refs";
import {
  encodeWorkspaceDocument,
  workspaceGuidedLabState,
  type WorkspaceDocumentV1,
} from "../../infrastructure/workspace/workspaceDocument";
import {
  applyProductLessonSelection,
  applyProductViewControlState,
  readProductViewStateFromControls,
} from "../shell/productNavigation";
import type { BootstrapProfileController } from "../shell/profileSwitch";
import { runWithErrorHandling } from "../shell/runWithErrorHandling";
import {
  readWorkspace,
  restoreWorkspace,
  workspaceProductControls,
  type ReadWorkspace,
  type WorkspaceSettingsState,
} from "./workspaceRestore";
import { hasUnsavedParameters, scenarioKey, type ScenarioWorkState } from "./scenarioWork";
import { hasProgressOutsideFile, lessonWorkText, wireUnloadGuard } from "./unloadGuard";
import type { BootstrapDirtyGuard } from "../scenario/dirtyGuard";
import {
  isBinaryModeActive,
  type ScenarioApplyGuard,
  type ScenarioFlowDeps,
  type ScenarioFlowState,
} from "../scenario/scenarioFlow";

/** The extension changed with the product name; the workspace-v1 document remains byte-compatible. */
export const WORKSPACE_DOWNLOAD_FILENAME = "otherlight-workspace.otherlight";
/** Matches the dataset import cap; a larger file would freeze the tab in `JSON.parse`. */
const MAX_WORKSPACE_FILE_BYTES = 8 * 1024 * 1024;

type PersistenceState = Pick<ScenarioFlowState, "params" | "didacticsRuntime" | "binaryLabState"> &
  WorkspaceSettingsState &
  ScenarioWorkState;

type BootstrapPersistenceArgs = {
  refs: UiRefs;
  state: PersistenceState;
  fallbackLesson: string;
  applyGuard: ScenarioApplyGuard;
  scenarioDeps: ScenarioFlowDeps;
  profileController: BootstrapProfileController;
  currentLessonSimMode: () => "preset-lab" | "binary-lab";
  setRestoringHistory: (restoring: boolean) => void;
  syncModeNavigation: () => void;
  syncBinaryUi: () => void;
  refreshLessonSignals: () => void;
  renderDidacticsSurface: () => void;
  invalidate: () => void;
  applyActive: () => Promise<void>;
  setAppStatus: (message: string) => void;
  writeProductHistory: (kind: "push" | "replace") => void;
  hasUnappliedEdits: () => boolean;
  setParamsDirty: (dirty: boolean) => void;
  requestContextChange: BootstrapDirtyGuard["requestContextChange"];
  warnEl: HTMLElement | null;
  signal: AbortSignal;
};

/** Opening a workspace replaces Guided Lab work, so unsaved work needs consent like unapplied edits. */
function confirmReplacingLessonWork(): boolean {
  if (typeof window.confirm !== "function") return true;
  return window.confirm(
    "Guided Lab answers or passed steps have not been saved. Opening a workspace may replace them.",
  );
}

function isScientificProfile(args: BootstrapPersistenceArgs): boolean {
  return args.refs.productProfileSelect.value === "scientific";
}

/**
 * The request the next run would submit: a still-valid restored request, or one compiled from
 * the scenario. When the run form is invalid or the scenario cannot compile to V5, the work is
 * still saved, as an Education workspace (workspace-v1 carries `scientific` exactly when the
 * profile is Scientific), and the reason is reported.
 */
function scientificWorkspaceRequest(args: BootstrapPersistenceArgs) {
  if (!isScientificProfile(args)) return { scientific: undefined, omitted: undefined };
  try {
    return { scientific: { request: args.profileController.currentScientificRequest() }, omitted: undefined };
  } catch (error) {
    return { scientific: undefined, omitted: error instanceof Error ? error.message : String(error) };
  }
}

function workspaceBinaryLabConfig(state: PersistenceState): BinaryLabConfigV4 {
  return {
    enabled: state.workspaceScenarioSettings.binaryLabEnabled ?? true,
    hideSkyUntilReveal: state.binaryLabState.hideSkyUntilReveal,
    requireHypothesis: state.binaryLabState.requireHypothesis,
    lockParamsUntilHypothesis: state.binaryLabState.lockParamsUntilHypothesis,
  };
}

function workspaceEducationScenario(refs: UiRefs, state: PersistenceState) {
  const binaryLab = workspaceBinaryLabConfig(state);
  const scenario = toEducationScenarioV4({
    system: state.params,
    binaryMode: isBinaryModeActive(refs),
    runtimeMode: readBootstrapRuntimeMode(refs.runtimeModeSelect?.value),
    executionMode: state.workspaceScenarioSettings.executionMode,
    referenceSubsteps: state.workspaceScenarioSettings.referenceSubsteps,
    binaryLabDefaults: binaryLab,
  });
  return { ...scenario, binaryLab };
}

function readCurrentProductView({ refs, fallbackLesson }: BootstrapPersistenceArgs): ProductViewState {
  return readProductViewStateFromControls({
    productProfileSelect: refs.productProfileSelect,
    productModeSelect: refs.productModeSelect,
    uiModeSelect: refs.uiModeSelect,
    simModeSelect: refs.simModeSelect,
    runtimeModeSelect: refs.runtimeModeSelect,
    presetSelect: refs.presetSelect,
    realSystemSelect: refs.realSystemSelect,
    lessonSelect: refs.didLessonSelect,
    fallbackLesson,
  });
}

function saveWorkspace(args: BootstrapPersistenceArgs): void {
  const { refs, state } = args;
  const { scientific, omitted } = scientificWorkspaceRequest(args);
  const productContext = readCurrentProductView(args);
  const workspaceDocument: WorkspaceDocumentV1 = {
    schemaVersion: "workspace-v1",
    productContext: omitted === undefined ? productContext : { ...productContext, profile: "education" },
    education: {
      scenario: workspaceEducationScenario(refs, state),
      guidedLab: workspaceGuidedLabState({
        learning: state.didacticsRuntime.learning,
        responses: state.didacticsRuntime.responses,
        hintLevel: state.params.didactics?.hintLevel ?? "L1",
        binaryLab: state.binaryLabState,
      }),
    },
    ...(scientific ? { scientific } : {}),
  };
  const blob = new Blob([encodeWorkspaceDocument(workspaceDocument)], { type: "application/json" });
  downloadBlob(blob, WORKSPACE_DOWNLOAD_FILENAME);
  state.savedParamsKey = scenarioKey(state.params);
  const unapplied = args.hasUnappliedEdits()
    ? " Unapplied parameter edits are not included; apply them and save again."
    : "";
  const otherLessons = hasProgressOutsideFile(state.didacticsRuntime)
    ? " The file holds the passed steps of the current lesson only, and the answers of all lessons."
    : "";
  args.setAppStatus(
    (omitted === undefined
      ? "Workspace saved as a portable .otherlight document."
      : `Workspace saved as an Education workspace because the Scientific request could not be built (${omitted}). The scenario and Guided Lab state are included.`) +
      unapplied +
      otherLessons,
  );
}

/** Runs one step of opening a file; a failure replaces the status line's earlier success. */
async function openingWorkspace<T>(args: BootstrapPersistenceArgs, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    // The reason goes next to the control.
    args.setAppStatus("The workspace file could not be opened. The current workspace is unchanged.");
    throw error;
  }
}

/** Reads and checks a file before anything is asked or replaced, so a damaged one costs no edits. */
async function readWorkspaceFile(file: File): Promise<ReadWorkspace> {
  if (file.size > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error("Workspace files larger than 8 MiB are not supported.");
  }
  return readWorkspace(await file.text());
}

/** The part of a shared context that decides which parameters are loaded. */
const scenarioContext = ({ mode, lab, source, scenario }: ProductViewState): string =>
  JSON.stringify([mode, mode === "lab" ? lab : "", source, scenario]);

/**
 * Follows Back and Forward. The URL names a scenario, never the edits applied to it, so the
 * parameters are reloaded only when the entry names another scenario; otherwise just the changed
 * controls follow. An anchor such as the skip link changes nothing.
 */
function restoreBrowserHistory(args: BootstrapPersistenceArgs): void {
  const parsed = parseProductViewState(new URLSearchParams(window.location.search));
  const current = readCurrentProductView(args);
  if (scenarioContext(current) !== scenarioContext(parsed.state)) {
    // If the learner keeps their changes, the address must keep naming this scenario.
    if (args.hasUnappliedEdits() || hasUnsavedParameters(args.state)) args.writeProductHistory("replace");
    args.requestContextChange(() => restoreHistoryEntry(args, parsed, true));
    return;
  }
  const { profile, ui, runtime, lesson } = parsed.state;
  const unchanged =
    current.profile === profile &&
    current.ui === ui &&
    current.runtime === runtime &&
    current.lesson === lesson;
  if (unchanged) return;
  const loses = (): string | undefined => observerLossText(args.state.params, readUiMode(ui));
  if (current.ui === ui || !(args.hasUnappliedEdits() || loses())) {
    restoreHistoryEntry(args, parsed, false);
    return;
  }
  // Another parameter depth hides the form that holds the unapplied edits and can reset the observer. The address names this view
  // while the learner decides, and the restored one after they discard.
  args.writeProductHistory("replace");
  args.requestContextChange(() => restoreHistoryEntry(args, parsed, false, true), {
    keepsScenario: true,
    loses,
  });
}

function restoreHistoryEntry(
  args: BootstrapPersistenceArgs,
  parsed: ProductViewStateParseResult,
  reloadScenario: boolean,
  rewriteAddress = reloadScenario,
): void {
  const { refs } = args;
  args.setRestoringHistory(true);
  runWithErrorHandling(
    async () => {
      try {
        const before = readCurrentProductView(args);
        applyProductViewControlState(workspaceProductControls(refs), parsed);
        args.profileController.syncFromControl();
        syncProductModeVisibility(readProductMode(refs.productModeSelect.value));
        syncUiModeVisibility(readUiMode(refs.uiModeSelect.value));
        args.syncModeNavigation();
        if (reloadScenario) {
          await args.applyActive();
          // The apply reloaded the form, so edits made before Back/Forward no longer exist.
          args.setParamsDirty(false);
        } else {
          // These selects apply their own change to the parameters that are already loaded.
          if (before.ui !== parsed.state.ui) refs.uiModeSelect.dispatchEvent(new Event("change"));
          if (before.runtime !== parsed.state.runtime)
            refs.runtimeModeSelect?.dispatchEvent(new Event("change"));
        }
        const previousLesson = refs.didLessonSelect?.value;
        if (
          applyProductLessonSelection(refs.didLessonSelect, parsed.state.lesson, parsed.corrections) &&
          refs.didLessonSelect?.value !== previousLesson
        ) {
          refs.didLessonSelect?.dispatchEvent(new Event("change", { bubbles: true }));
        }
        args.setAppStatus(
          parsed.corrections.length > 0
            ? `History restored with corrections. ${parsed.corrections.join(" ")}`
            : "Shared context restored from browser history.",
        );
      } finally {
        args.setRestoringHistory(false);
        if (rewriteAddress || parsed.corrections.length > 0) args.writeProductHistory("replace");
      }
    },
    { statusEl: args.warnEl, errorPrefix: "Could not restore shared context: " },
  );
}

export function wireBootstrapPersistence(args: BootstrapPersistenceArgs): void {
  const workspaceOpenBtn = document.getElementById("workspaceOpenBtn") as HTMLButtonElement | null;
  const workspaceSaveBtn = document.getElementById("workspaceSaveBtn") as HTMLButtonElement | null;
  const workspaceFileInput = document.getElementById("workspaceFileInput") as HTMLInputElement | null;
  const listenerOptions: AddEventListenerOptions = { signal: args.signal };
  // The Education status line and warning sit in the Education-only page, so in the Scientific
  // profile save and open report through the profile-neutral workspace status line instead.
  const workspaceStatus = document.getElementById("workspaceStatus");
  const showWorkspaceStatus = (message: string): void => {
    if (workspaceStatus) workspaceStatus.textContent = isScientificProfile(args) ? message : "";
  };
  // Overlapping restores (quick Back clicks) must keep the flag set until the last one finishes.
  let restoringDepth = 0;
  const countedArgs: BootstrapPersistenceArgs = {
    ...args,
    setRestoringHistory: (restoring) => {
      restoringDepth = Math.max(0, restoringDepth + (restoring ? 1 : -1));
      args.setRestoringHistory(restoringDepth > 0);
    },
  };
  const reportingArgs: BootstrapPersistenceArgs = {
    ...countedArgs,
    setAppStatus: (message) => {
      args.setAppStatus(message);
      showWorkspaceStatus(message);
    },
  };
  const errorTarget = (): HTMLElement | null => (isScientificProfile(args) ? workspaceStatus : args.warnEl);
  const unloadGuard = wireUnloadGuard({
    lessonWork: () => args.state.didacticsRuntime,
    hasUnappliedEdits: args.hasUnappliedEdits,
    hasUnsavedParameters: () => hasUnsavedParameters(args.state),
    signal: args.signal,
  });

  workspaceSaveBtn?.addEventListener(
    "click",
    () =>
      runWithErrorHandling(
        () => {
          saveWorkspace(reportingArgs);
          unloadGuard.markSaved();
        },
        {
          statusEl: errorTarget(),
          errorPrefix: "Workspace save failed: ",
        },
      ),
    listenerOptions,
  );
  workspaceOpenBtn?.addEventListener("click", () => workspaceFileInput?.click(), listenerOptions);
  workspaceFileInput?.addEventListener(
    "change",
    () => {
      const file = workspaceFileInput.files?.[0];
      workspaceFileInput.value = "";
      if (!file) return;
      const importErrors = { statusEl: errorTarget(), errorPrefix: "Workspace import failed: " };
      const restore = async (read: ReadWorkspace, unsavedText: string | undefined): Promise<void> => {
        if (!(await openingWorkspace(reportingArgs, () => restoreWorkspace(reportingArgs, read)))) return;
        // A file without Guided Lab progress keeps the unsaved answers, so they stay unsaved.
        if (unsavedText !== lessonWorkText(args.state.didacticsRuntime)) unloadGuard.markSaved();
      };
      runWithErrorHandling(async () => {
        const read = await openingWorkspace(reportingArgs, () => readWorkspaceFile(file));
        const unsavedText = unloadGuard.hasUnsavedLessonWork()
          ? lessonWorkText(args.state.didacticsRuntime)
          : undefined;
        if (unsavedText !== undefined && !confirmReplacingLessonWork()) return;
        // Restoring reloads the form, so unapplied edits need the same confirmation as a preset change.
        args.requestContextChange(() => runWithErrorHandling(() => restore(read, unsavedText), importErrors));
      }, importErrors);
    },
    listenerOptions,
  );
  window.addEventListener("popstate", () => restoreBrowserHistory(countedArgs), listenerOptions);
}
