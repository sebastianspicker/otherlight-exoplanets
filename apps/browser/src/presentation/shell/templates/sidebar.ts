/**
 * Renders the side column and the model tools.
 */
import { renderRadiusComparison, renderRadiusRelationship } from "../../observatory/templates/observatory";
import { renderDidacticSection } from "../../labs/templates/sidebarDidactics";
import { renderParametersTemplate } from "../../scenario/templates/parameters";
import { renderOcSection, renderPlotControls } from "../../playback/templates/sidebarRuntime";

export function renderSidebarTemplate(): string {
  return [
    `
    <aside id="modelControls" class="sidebar" aria-label="Lesson and planet comparison" tabindex="-1">
      `,
    renderDidacticSection(),
    renderRadiusComparison(),
    renderRadiusRelationship(),
    `
    </aside>
  `,
  ].join("");
}

/** Parameters, display settings and history, below the figures. */
export function renderModelTools(): string {
  return [
    `
        <section class="model-toolbox" id="experimentTools" aria-label="Model tools">
        <details class="model-tools" id="modelTools"><summary>System parameters &amp; quick controls</summary>
        `,
    renderParametersTemplate(),
    `
        </details>
        <details class="model-tools"><summary>Display, history &amp; model limits</summary>
        <section class="panel display-controls" aria-labelledby="displayControlsTitle">
          <h2 id="displayControlsTitle">Display</h2>
          `,
    renderPlotControls(),
    `
        </section>
        <section class="panel model-boundary" data-product-mode="simulation" aria-labelledby="modelBoundaryTitle">
          <h2 id="modelBoundaryTitle">Limits of the V4 teaching model</h2>
          <p class="help">Designed for learning and exploration. Scientific execution remains a separate, explicit workspace.</p>
          <a href="https://github.com/sebastianspicker/otherlight-exoplanets/blob/main/docs/physics/model-status.md">
            View model limits
          </a>
        </section>
        <div class="sidebar-events">`,
    renderOcSection(),
    `</div>
        </details>
        </section>
  `,
  ].join("");
}
