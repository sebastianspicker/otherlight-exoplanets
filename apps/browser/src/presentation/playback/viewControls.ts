/**
 * Wires the view and display controls.
 */
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type { UiRefs } from "../shell/refs";
import { readTimeSpeed } from "./actions";

type BootstrapViewControlDeps = {
  refs: UiRefs;
  renderer: Canvas2DRenderer;
  plot: LightCurvePlot;
  /** Requests a repaint; a paused view draws no frame of its own. */
  invalidate: () => void;
  signal?: AbortSignal;
};

type ListenerOptions = AddEventListenerOptions | undefined;

export function wireBootstrapViewControls(deps: BootstrapViewControlDeps): void {
  const { refs, renderer, plot, invalidate, signal } = deps;
  const listenerOptions = signal ? { signal } : undefined;

  wireTimeSpeedControls(refs, listenerOptions);
  wirePlotTrackingMode(refs, plot, listenerOptions);
  wireManualZoomControls(refs, renderer, listenerOptions);
  wireZoomButtons(refs, renderer, invalidate, listenerOptions);
  wireAutoFitControl(refs, renderer, listenerOptions);
}

function setZoomControlsEnabled(refs: UiRefs, enabled: boolean): void {
  if (refs.btnZoomOut) refs.btnZoomOut.disabled = !enabled;
  if (refs.btnZoomIn) refs.btnZoomIn.disabled = !enabled;
  if (refs.btnZoomReset) refs.btnZoomReset.disabled = !enabled;
}

function syncZoomReadout(refs: UiRefs, renderer: Canvas2DRenderer): void {
  if (refs.zoomVal) refs.zoomVal.textContent = `${renderer.getZoomMultiplier().toFixed(1)}x`;
}

function applyZoomMultiplier(refs: UiRefs, renderer: Canvas2DRenderer, next: number): void {
  // The multiplier scales the current fit; refitting here would jump to the bodies' present extent.
  renderer.setZoomMultiplier(next);
  syncZoomReadout(refs, renderer);
}

function wireTimeSpeedControls(refs: UiRefs, listenerOptions: ListenerOptions): void {
  const syncTimeSpeed = () => void readTimeSpeed(refs.timeSpeed, refs.timeSpeedVal, refs.timeSpeedMultiplier);
  refs.timeSpeed.addEventListener("input", syncTimeSpeed, listenerOptions);
  refs.timeSpeedMultiplier.value = "1";
  refs.timeSpeedMultiplier.addEventListener(
    "change",
    () => {
      refs.timeSpeedMultiplier.dataset.chosen = "";
      syncTimeSpeed();
    },
    listenerOptions,
  );
  syncTimeSpeed();
}

function plotTrackingModeValue(value: string): "fixed" | "dynamic" | "live" {
  if (value === "live") return "live";
  if (value === "dynamic") return "dynamic";
  return "fixed";
}

function wirePlotTrackingMode(refs: UiRefs, plot: LightCurvePlot, listenerOptions: ListenerOptions): void {
  const control = refs.plotTrackingMode;
  if (control) {
    control.value = "fixed";
    control.addEventListener(
      "change",
      () => {
        plot.setOptions({ trackingMode: plotTrackingModeValue(control.value) });
        // The boost was offered for the computed window; the other modes play at the plain speed.
        const boost = refs.timeSpeedMultiplier;
        if (control.value !== "fixed" && boost?.dataset.chosen === undefined) {
          boost.value = "1";
          readTimeSpeed(refs.timeSpeed, refs.timeSpeedVal, boost);
        }
      },
      listenerOptions,
    );
  }
}

function wireManualZoomControls(
  refs: UiRefs,
  renderer: Canvas2DRenderer,
  listenerOptions: ListenerOptions,
): void {
  const control = refs.viewZoomEnabled;
  if (control) {
    control.checked = false;
    setZoomControlsEnabled(refs, false);
    renderer.resetZoom();
    syncZoomReadout(refs, renderer);
    control.addEventListener(
      "change",
      () => {
        const enabled = control.checked;
        setZoomControlsEnabled(refs, enabled);
        if (!enabled) {
          renderer.resetZoom();
          renderer.invalidateSceneScale();
          syncZoomReadout(refs, renderer);
        }
      },
      listenerOptions,
    );
  } else {
    syncZoomReadout(refs, renderer);
  }
}

function wireZoomButtons(
  refs: UiRefs,
  renderer: Canvas2DRenderer,
  invalidate: () => void,
  listenerOptions: ListenerOptions,
): void {
  const zoomTo = (next: () => number) => (): void => {
    if (!refs.viewZoomEnabled?.checked) return;
    applyZoomMultiplier(refs, renderer, next());
    invalidate();
  };
  refs.btnZoomOut?.addEventListener(
    "click",
    zoomTo(() => renderer.getZoomMultiplier() / 1.5),
    listenerOptions,
  );
  refs.btnZoomIn?.addEventListener(
    "click",
    zoomTo(() => renderer.getZoomMultiplier() * 1.5),
    listenerOptions,
  );
  refs.btnZoomReset?.addEventListener(
    "click",
    zoomTo(() => 1),
    listenerOptions,
  );
}

function wireAutoFitControl(
  refs: UiRefs,
  renderer: Canvas2DRenderer,
  listenerOptions: ListenerOptions,
): void {
  const control = refs.viewAutoFit;
  if (control) {
    control.checked = false;
    renderer.setAutoFitScene(false);
    control.addEventListener(
      "change",
      () => {
        renderer.setAutoFitScene(control.checked);
        renderer.invalidateSceneScale();
      },
      listenerOptions,
    );
  }
}
