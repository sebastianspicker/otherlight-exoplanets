/** Shows an accepted Scientific run: its velocity curve, its numbers, its files and its manifest. */
import type { ScienceArtifactSamples } from "../../infrastructure/science";
import { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import { downloadBlob } from "../shell/download";
import { scienceResultText, velocityCsv, velocitySummary, type AcceptedRun } from "./scienceResultText";

export type ScienceResultElements = {
  artifactLink: HTMLAnchorElement;
  result: HTMLElement;
  replay: HTMLElement;
  figure: HTMLElement;
  canvas: HTMLCanvasElement;
  summary: HTMLElement;
  stale: HTMLElement;
  csvButton: HTMLButtonElement;
};

/** The service sends at most 4,097 rows. */
const MAX_POINTS = 4_097;

export function createScienceResultView(elements: ScienceResultElements, signal: AbortSignal) {
  let plot: LightCurvePlot | undefined;
  let accepted: { run: AcceptedRun; samples: ScienceArtifactSamples } | undefined;

  const redraw = (): void => {
    if (accepted && !elements.figure.hidden) plot?.draw();
  };

  const clear = (): void => {
    accepted = undefined;
    elements.figure.hidden = true;
    elements.stale.hidden = true;
    elements.summary.textContent = "";
    elements.artifactLink.hidden = true;
    elements.artifactLink.removeAttribute("href");
    elements.replay.hidden = true;
    elements.result.textContent = "No scientific result has been accepted yet.";
  };

  const showRun = (run: AcceptedRun, baseUrl: string): void => {
    elements.result.textContent = scienceResultText(run.result);
    elements.artifactLink.href = `${baseUrl}/v1/artifacts/${encodeURIComponent(run.result.arrowArtifactId)}`;
    elements.artifactLink.hidden = false;
  };

  const showCurve = (run: AcceptedRun, samples: ScienceArtifactSamples): void => {
    accepted = { run, samples };
    const summary = velocitySummary(run, samples);
    elements.summary.textContent = summary;
    elements.canvas.setAttribute("aria-label", summary);
    elements.figure.hidden = false;
    if (!plot) {
      plot = new LightCurvePlot(elements.canvas, MAX_POINTS, {
        showUnityBaseline: false,
        title: "Radial velocity of the star (m/s)",
        yQuantiles: { lo: 0, hi: 1 },
      });
      plot.onResize = redraw;
      const drawn = plot;
      signal.addEventListener("abort", () => drawn.dispose(), { once: true });
    }
    plot.restoreHistorySnapshot({ timeSec: samples.timeOffsetSec, flux: samples.radialVelocityMps });
    redraw();
  };

  elements.csvButton.addEventListener(
    "click",
    () => {
      if (!accepted) return;
      const { run, samples } = accepted;
      downloadBlob(
        new Blob([velocityCsv(run, samples)], { type: "text/csv;charset=utf-8" }),
        `radial-velocity-${run.result.arrowArtifactId.slice(0, 12)}.csv`,
      );
    },
    { signal },
  );

  return { clear, showRun, showCurve, redraw };
}
