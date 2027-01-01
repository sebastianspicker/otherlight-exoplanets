/** Wires scenario and product-mode controls. */
import { applyObserverModeContract, readUiMode, syncUiModeVisibility } from "../shell/mode";
import { readProductMode, syncProductModeVisibility } from "../shell/productMode";
import type { UiRefs } from "../shell/refs";
import { runWithErrorHandling } from "../shell/runWithErrorHandling";
import {
  alignPresetWithLesson,
  applyScenarioParams,
  isBinaryModeActive,
  isLabProductModeActive,
  LAB_PRODUCT_MODE_VALUE,
  PRESET_MODE_VALUE,
  SIMULATION_PRODUCT_MODE_VALUE,
  withScenarioApplyGuard,
  type ScenarioApplyGuard,
  type ScenarioFlowDeps,
  type ScenarioFlowState,
} from "./scenarioFlow";
import { uiWarningText } from "../../application/runtime/warnings";

type ScenarioControlState = Pick<ScenarioFlowState, "params" | "didacticsRuntime">;

export type BootstrapScenarioControlsDeps = {
  refs: UiRefs;
  state: ScenarioControlState;
  productModeSelect: HTMLSelectElement;
  uiModeSelect: HTMLSelectElement;
  simModeSelect: HTMLSelectElement | null;
  runtimeModeSelect: HTMLSelectElement | null;
  presetSelect: HTMLSelectElement;
  realSystemSelect: HTMLSelectElement | null;
  realSystemMeta: HTMLElement | null;
  modeSimulationBtn: HTMLButtonElement | null;
  modeLabBtn: HTMLButtonElement | null;
  applyGuard: ScenarioApplyGuard;
  scenarioDeps: ScenarioFlowDeps;
  applyActive: () => Promise<void>;
  rebuildSimulationFromParams: () => Promise<void>;
  resetSimTimeAndLC: (opts?: { resetNoise?: boolean }) => void;
  syncBinaryUi: () => void;
  syncModeNavigation: () => void;
  writeProductHistory: (kind: "push" | "replace") => void;
  setAppStatus: (message: string) => void;
  renderDidacticsSurface: () => void;
  requestContextChange: (action: () => void) => void;
  /** Mutable holder so debug DOM can be wired after these listeners. */
  syncDebugDom: { current: () => void };
  warnEl: HTMLElement | null;
  signal: AbortSignal;
};

export function wireBootstrapScenarioControls(deps: BootstrapScenarioControlsDeps): {
  loadLessonScenario: () => void;
} {
  const {
    refs,
    state,
    productModeSelect,
    uiModeSelect,
    simModeSelect,
    runtimeModeSelect,
    presetSelect,
    realSystemSelect,
    realSystemMeta,
    modeSimulationBtn,
    modeLabBtn,
    applyGuard,
    scenarioDeps,
    applyActive,
    rebuildSimulationFromParams,
    resetSimTimeAndLC,
    syncBinaryUi,
    syncModeNavigation,
    writeProductHistory,
    setAppStatus,
    renderDidacticsSurface,
    requestContextChange,
    syncDebugDom,
    warnEl,
    signal,
  } = deps;
  const listenerOptions: AddEventListenerOptions = { signal };

  /** Loads the selected scenario; the apply can still change controls, and the address must name the result. */
  const applySelection = (): void =>
    runWithErrorHandling(
      async () => {
        await applyActive();
        writeProductHistory("replace");
      },
      { statusEl: warnEl, getSuccessMessage: () => uiWarningText(state.params) ?? "" },
    );

  syncProductModeVisibility(readProductMode(productModeSelect.value));
  syncUiModeVisibility(readUiMode(uiModeSelect.value));

  uiModeSelect.addEventListener(
    "change",
    () => {
      const nextMode = readUiMode(uiModeSelect.value);
      syncUiModeVisibility(nextMode);
      syncDebugDom.current();
      if (nextMode === "normal" && runtimeModeSelect) runtimeModeSelect.value = "realtime";
      writeProductHistory("replace");

      if (nextMode !== "normal") return;

      runWithErrorHandling(
        () =>
          withScenarioApplyGuard(applyGuard, refs, warnEl, async () => {
            applyObserverModeContract(state.params, nextMode);
            await applyScenarioParams(scenarioDeps, state.params, { syncUi: true, resetNoise: false });
            syncBinaryUi();
          }),
        { statusEl: warnEl, getSuccessMessage: () => uiWarningText(state.params) ?? "" },
      );
    },
    listenerOptions,
  );

  productModeSelect.addEventListener(
    "change",
    () => {
      const nextProductMode = readProductMode(productModeSelect.value);
      syncProductModeVisibility(nextProductMode);
      if (nextProductMode === LAB_PRODUCT_MODE_VALUE) {
        uiModeSelect.value = "normal";
        syncUiModeVisibility("normal");
        syncDebugDom.current();
        if (runtimeModeSelect) runtimeModeSelect.value = "realtime";
        if (simModeSelect && !simModeSelect.value) simModeSelect.value = PRESET_MODE_VALUE;
      }
      syncModeNavigation();
      writeProductHistory("push");
      setAppStatus(
        nextProductMode === "lab" ? "Guided Labs workspace selected." : "Simulation workspace selected.",
      );
      renderDidacticsSurface();
      applySelection();
    },
    listenerOptions,
  );

  modeSimulationBtn?.addEventListener(
    "click",
    () => {
      if (productModeSelect.value === "simulation") return;
      requestContextChange(() => {
        productModeSelect.value = "simulation";
        productModeSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });
    },
    listenerOptions,
  );

  modeLabBtn?.addEventListener(
    "click",
    () => {
      if (productModeSelect.value === "lab") return;
      requestContextChange(() => {
        productModeSelect.value = "lab";
        productModeSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });
    },
    listenerOptions,
  );

  presetSelect.addEventListener(
    "change",
    () => {
      if (productModeSelect.value !== SIMULATION_PRODUCT_MODE_VALUE) {
        productModeSelect.value = SIMULATION_PRODUCT_MODE_VALUE;
        syncProductModeVisibility("simulation");
      }
      if (realSystemSelect) realSystemSelect.value = "";
      if (realSystemMeta) realSystemMeta.textContent = "";
      syncModeNavigation();
      writeProductHistory("push");
      applySelection();
    },
    listenerOptions,
  );

  if (realSystemSelect) {
    realSystemSelect.addEventListener(
      "change",
      () => {
        if (productModeSelect.value !== SIMULATION_PRODUCT_MODE_VALUE) {
          productModeSelect.value = SIMULATION_PRODUCT_MODE_VALUE;
          syncProductModeVisibility("simulation");
        }
        if (!realSystemSelect.value && realSystemMeta) realSystemMeta.textContent = "";
        syncModeNavigation();
        writeProductHistory("push");
        applySelection();
      },
      listenerOptions,
    );
  }

  if (simModeSelect) {
    simModeSelect.addEventListener(
      "change",
      () => {
        if (!isLabProductModeActive(refs)) {
          productModeSelect.value = LAB_PRODUCT_MODE_VALUE;
          syncProductModeVisibility("lab");
          uiModeSelect.value = "normal";
          syncUiModeVisibility("normal");
        }
        syncModeNavigation();
        writeProductHistory("push");
        applySelection();
      },
      listenerOptions,
    );
  }

  if (runtimeModeSelect) {
    runtimeModeSelect.addEventListener(
      "change",
      () => {
        writeProductHistory("replace");
        runWithErrorHandling(
          () =>
            withScenarioApplyGuard(applyGuard, refs, warnEl, async () => {
              await rebuildSimulationFromParams();
              resetSimTimeAndLC({ resetNoise: false });
            }),
          { statusEl: warnEl, getSuccessMessage: () => uiWarningText(state.params) ?? "" },
        );
      },
      listenerOptions,
    );
  }

  /** Loads the system a newly chosen lesson needs, if the current one cannot serve it. */
  const loadLessonScenario = (): void => {
    if (!isLabProductModeActive(refs) || isBinaryModeActive(refs)) return;
    const previous = presetSelect.value;
    const { lessonId } = state.didacticsRuntime.learning;
    if (!alignPresetWithLesson(refs, lessonId, state.params.moon !== undefined)) return;
    const requested = presetSelect.value;
    // The selection names the loaded scenario until the learner agrees to replace it.
    presetSelect.value = previous;
    requestContextChange(() => {
      presetSelect.value = requested;
      syncModeNavigation();
      const label = presetSelect.selectedOptions[0]?.textContent ?? requested;
      setAppStatus(`This lesson uses its own system: ${label}.`);
      applySelection();
    });
  };
  return { loadLessonScenario };
}
