/** Hands the plot's time scale to the sky view and says in words whether both share it. */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import { sharedTimeAxis, type SkyView } from "../render/sky/timeAlignment";
import type { FrameLoopContext } from "./frameLoopControllerTypes";

type AxisState = { view: SkyView; note: string };
/** `revealing`: the figures show only what has happened up to the current time. */
type PlotState = { trackingMode: string; revealing: boolean };

const NOTES = {
  shared: "Sky view and light curve share one time axis from first to last contact.",
  binary: "The sky view shows both stars on their orbit. It does not share the time axis.",
  tracking: "This plot follows playback, so the sky view keeps its own scale.",
  zoom: "Manual zoom is on, so the sky view keeps its own scale.",
  noTransit: "The planet does not cross the star here, so the sky view keeps its own scale.",
  orbit: "The plot shows a whole orbit, so the sky view keeps its own scale.",
  outside: "The planet is outside the plotted time, so the sky view keeps its own scale.",
  curved: "This orbit bends too much during the transit for one time axis. The sky view keeps its own scale.",
} as const;

function resolveAxisState(
  ctx: FrameLoopContext,
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  { trackingMode, revealing }: PlotState,
): AxisState {
  const window = ctx.state.computedWindow;
  const viewAngle = window?.track?.viewAngle ?? 0;
  const separate = (note: string): AxisState => ({ view: { viewAngle }, note });
  if (ctx.isBinaryModeActive() && !ctx.getBinaryLabState().skyVisible) return separate("");
  if (params.binaryStars?.secondary || ctx.isBinaryModeActive()) return separate(NOTES.binary);
  if (trackingMode !== "fixed") return separate(NOTES.tracking);
  if ((ctx.renderer.getZoomMultiplier?.() ?? 1) !== 1) return separate(NOTES.zoom);
  if (!window?.track) return separate(ctx.state.labScene?.wholeOrbit ? NOTES.orbit : NOTES.noTransit);
  if (step.tObsSec < window.startSec || step.tObsSec > window.endSec) return separate(NOTES.outside);
  const axis = ctx.plot.timeAxis?.();
  const shared = axis && sharedTimeAxis(window.track, axis, step.tObsSec);
  if (!shared) return separate(NOTES.curved);
  // A lesson can ask for the contacts, so its figures show them only once they have passed.
  if (revealing) shared.contactX = shared.contactX.filter((x) => x <= shared.cursorX);
  return { view: { viewAngle, shared }, note: NOTES.shared };
}

/** Call after the plot is drawn: the sky view takes over the scale of that drawing. */
export function alignSkyWithPlot(
  ctx: FrameLoopContext,
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  plotState: PlotState,
): void {
  const { view, note } = resolveAxisState(ctx, params, step, plotState);
  ctx.renderer.setView?.(view);
  const noteElement = ctx.refs.sharedAxisNote;
  if (noteElement && noteElement.textContent !== note) noteElement.textContent = note;
  syncTimeSlider(ctx, step.tObsSec, plotState.trackingMode);
}

/** Lays the slider under the plot frame and moves it with the time. */
function syncTimeSlider(ctx: FrameLoopContext, tSec: number, trackingMode: string): void {
  const slider = ctx.refs.timeScrub;
  if (!slider) return;
  const window = trackingMode === "fixed" ? ctx.state.computedWindow : undefined;
  slider.disabled = !window;
  // A computed curve comes back with the next frame, so there is nothing to clear.
  if (ctx.refs.btnClearLC) ctx.refs.btnClearLC.hidden = window !== undefined;
  if (!window) return;
  const set = (key: "min" | "max" | "value" | "step", value: string): void => {
    if (slider[key] !== value) slider[key] = value;
  };
  // The plot can begin later than the window, for instance after a gap in the measurements.
  const axis = ctx.plot.timeAxis?.();
  const { track } = window;
  const startSec = axis?.tMin ?? window.startSec;
  const endSec = axis?.tMax ?? window.endSec;
  set("step", "any");
  set("min", String(startSec));
  set("max", String(endSec));
  set("value", String(Math.min(endSec, Math.max(startSec, tSec))));
  const hours = (tSec - (track?.centreSec ?? startSec)) / 3600;
  const from = track ? "from mid-transit" : "from the start of the orbit";
  slider.setAttribute("aria-valuetext", `${hours.toFixed(2)} hours ${from}`);
  if (!axis || !slider.parentElement) return;
  const left = axis.xAtZero + axis.tMin * axis.pxPerSec;
  slider.parentElement.style.setProperty("--plot-left", `${left.toFixed(1)}px`);
  slider.parentElement.style.setProperty("--plot-width", `${axis.plotW.toFixed(1)}px`);
}
