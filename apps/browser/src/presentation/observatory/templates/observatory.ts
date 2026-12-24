/** Semantic experiment surfaces of the Education workspace: title row, planet comparison, relation. */
export function renderObservatoryHeading(): string {
  return `
    <section class="observatory-heading" aria-labelledby="observatoryTitle">
      <div class="observatory-heading__title">
        <h2 id="observatoryTitle">Planet size and transit depth</h2>
        <p id="observatorySubtitle">Change the radius of planet B and compare its light curve with planet A.</p>
      </div>
      <p class="scenario-now">
        <span>Scenario</span>
        <strong id="scenarioNow">Default</strong>
        <button id="observatoryMoreBtn" class="text-action" type="button">Change scenario</button>
      </p>
      <nav class="experiment-phases" aria-label="Experiment phases">
        <button type="button" data-observatory-phase="predict"><span class="phase-index" aria-hidden="true">1</span>Hypothesis</button>
        <button type="button" data-observatory-phase="observe" aria-current="step"><span class="phase-index" aria-hidden="true">2</span>Experiment</button>
        <button type="button" data-observatory-phase="explain"><span class="phase-index" aria-hidden="true">3</span>Interpretation</button>
      </nav>
    </section>`;
}

export function renderRadiusComparison(): string {
  return `
    <section class="radius-comparison" aria-labelledby="radiusComparisonTitle">
      <h2 id="radiusComparisonTitle">Planet radius</h2>
      <form id="radiusComparisonForm" novalidate>
        <div class="radius-table">
          <p class="radius-table__head" aria-hidden="true"><span></span><span>Radius</span><span>Geometric depth</span></p>
          <div class="radius-input-row">
            <label for="observatoryRadiusA" class="trace-key trace-a"><span class="trace-key__line" aria-hidden="true"></span>A <span class="sr-only">Current planet radius in kilometres</span></label>
            <span class="radius-field"><input id="observatoryRadiusA" type="text" readonly aria-describedby="radiusBaselineHelp" /><span class="unit">km</span></span>
            <span class="radius-depth"><span class="sr-only">Geometric depth of A: </span><span id="observatoryDepthA">—</span></span>
          </div>
          <div class="radius-input-row">
            <label for="observatoryRadiusB" class="trace-key trace-b"><span class="trace-key__line" aria-hidden="true"></span>B <span class="sr-only">Comparison planet radius in kilometres</span></label>
            <span class="radius-field"><input id="observatoryRadiusB" type="number" inputmode="decimal" min="1000" max="200000" step="any" aria-describedby="radiusComparisonHelp radiusComparisonStatus" /><span class="unit">km</span></span>
            <span class="radius-depth"><span class="sr-only">Geometric depth of B: </span><span id="observatoryDepthB">—</span></span>
          </div>
          <input id="observatoryRadiusBRange" class="radius-slider" type="range" min="1000" max="200000" step="any" aria-label="Radius of planet B" />
        </div>
        <p id="observatoryRadiusRatio" class="radius-ratio">Choose a radius for planet B.</p>
        <p id="radiusComparisonStatus" class="comparison-status" role="status" aria-live="polite"></p>
        <div class="radius-actions">
          <button id="observatoryCompareBtn" type="submit">Compare A and B</button>
          <button id="observatoryClearComparisonBtn" class="text-action" type="button" hidden>Hide B</button>
        </div>
      </form>
    </section>`;
}

export function renderRadiusRelationship(): string {
  return `
    <section class="radius-relationship" aria-labelledby="radiusRelationshipTitle">
      <h2 id="radiusRelationshipTitle">Why the depth changes</h2>
      <p class="radius-equation" aria-label="Geometric transit depth is approximately planet radius divided by star radius, squared"><i>δ</i> ≈ (<i>R</i><sub>p</sub> / <i>R</i><sub>★</sub>)<sup>2</sup></p>
      <p id="observatoryComparisonSummary" class="help">Press Compare to compute the curve of model B.</p>
      <button id="observatoryInterpretBtn" class="text-action" type="button">Record your interpretation</button>
      <details class="radius-assumptions">
        <summary>Model assumptions</summary>
        <dl class="radius-conditions">
          <div><dt>Star radius</dt><dd id="observatoryStarRadius">—</dd></div>
          <div><dt>Stellar disk</dt><dd id="observatoryStellarDisk">—</dd></div>
        </dl>
        <p id="radiusBaselineHelp" class="help">A is the accepted model and stays fixed. <a id="observatoryAdjustLink" href="#modelTools">Adjust model A</a></p>
        <p id="radiusComparisonHelp" class="help">Only the radius of planet B changes. The comparison stays in this session.</p>
        <p class="help">The geometric depth assumes an opaque planet fully in front of a uniform star. Limb darkening, grazing geometry, moons and additive light can change the computed signal. All curves here use the Education model.</p>
      </details>
    </section>`;
}

export function renderObservatoryFooter(): string {
  return `
    <footer class="observatory-footer">
      <p class="observatory-footer__imprint">Everything on this page is computed on your device. No account, no upload.</p>
    </footer>`;
}
