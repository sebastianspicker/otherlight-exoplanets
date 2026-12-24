/**
 * Renders the visualization template.
 */
import { renderReadouts, renderRuntimeToolbar } from "./sidebarRuntime";

export function renderVisualizationTemplate(): string {
  return `
    <section class="panel vizStack" aria-label="Education simulation figures">
      <div class="stage">
        <figure class="scientific-figure sky-figure">
          <h3 class="sr-only">Sky view</h3>
          <canvas id="skyCanvas" width="960" height="300" role="img" aria-label="Sky-plane geometry" aria-describedby="skySummary"></canvas>
        </figure>
        <figure class="scientific-figure light-curve-figure">
          <h3 class="sr-only">Light curve</h3>
          <canvas id="lcCanvas" width="960" height="300" role="img" aria-label="Light curve plot" aria-describedby="lcSummary"></canvas>
        </figure>
        <div class="time-scrub">
          <input id="timeScrub" type="range" min="0" max="1" step="any" value="0" aria-label="Time" />
        </div>
      </div>
      ${renderRuntimeToolbar()}
    </section>
  `;
}

/** What the figures show in words, model limits, readouts and the export. */
export function renderFigureNotes(): string {
  return `
    <section class="stage-notes" aria-label="About the figures">
      <p id="sharedAxisNote" class="figure-note"></p>
      <div class="runtime-notes">
        <p id="warnVal" class="runtime-warning" role="status" aria-live="polite" aria-atomic="true"></p>
        <details id="warnDetails" class="runtime-warning-detail" hidden>
          <summary>Technical detail</summary>
          <p id="warnDetailText" class="help"></p>
        </details>
      </div>
      <div class="figure-words">
        <p id="skySummary">The star is centered. Geometry details will appear when the scenario is ready.</p>
        <p id="lcSummary">No plotted samples yet. Start the simulation or jump to an event.</p>
        <button id="lcExportBtn" class="text-action" type="button">Export CSV<span class="sr-only"> of the light curve</span></button>
      </div>
      <details class="figure-diagnostics"><summary>Simulation details</summary>
        ${renderReadouts()}
        <p id="skyBlackboxHint" class="help" hidden>
          Black-box mode active: only the light curve is visible. Select a hypothesis and click “Reveal sky”
          to see the orbital geometry.
        </p>

        <details class="help" data-ui-tier="expert">
          <summary>Debug overlay</summary>
          <div class="grid">
            <label class="inline" for="dbgEnabled">Enabled <input id="dbgEnabled" type="checkbox" /></label>
            <label class="inline" for="dbgShowObserverDir"
              >Observer dir <input id="dbgShowObserverDir" type="checkbox" checked
            /></label>
            <label class="inline" for="dbgShowOcculters"
              >Occulters <input id="dbgShowOcculters" type="checkbox" checked
            /></label>
            <label class="inline" for="dbgShowImpactParams"
              >Impact params <input id="dbgShowImpactParams" type="checkbox" checked
            /></label>
            <label class="inline" for="dbgShowTDV"
              >TDV diagnostics <input id="dbgShowTDV" type="checkbox" checked
            /></label>
            <label class="inline" for="dbgShowFluxDecomposition"
              >Flux decomposition <input id="dbgShowFluxDecomposition" type="checkbox"
            /></label>
          </div>

          <p class="help">
            Note: the debug overlay is purely visual and does not affect the physics or photometry calculations.
          </p>
        </details>
      </details>
    </section>
  `;
}
