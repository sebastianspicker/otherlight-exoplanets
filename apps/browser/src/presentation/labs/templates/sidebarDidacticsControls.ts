/**
 * Renders the didactic controls, navigation, and comparison controls.
 */
export function renderDidacticControls(): string {
  return `
        <div class="lab-setup-grid">
          <div id="didBinaryControls" class="lab-setup-row lab-setup-row--binary">
            <label
              class="inline"
              data-tooltip="In black-box mode, the sky view is hidden. Form your hypothesis about the system geometry based on the light curve alone, then reveal the sky to test it."
            >
              Hypothesis
              <select id="didHypothesisSelect" aria-label="Choose hypothesis">
                <option value="" selected>-- select a hypothesis --</option>
                <option value="primary-eclipse-deepest">Primary deeper, even spacing</option>
                <option value="secondary-eclipse-dominates">Secondary deeper</option>
                <option value="eccentricity-shifts-eclipse-spacing">Primary deeper, uneven spacing</option>
              </select>
            </label>
            <button id="didRevealSkyBtn" type="button">Reveal sky</button>
            <p id="didHypothesisVerdict" class="help" hidden></p>
          </div>
          <details class="lesson-settings">
            <summary>Lesson setup &amp; background</summary>
          <div class="lab-setup-row">
            <label
              class="inline"
              data-tooltip="Select a guided lesson with step-by-step checks. Each step verifies quantitative criteria against your simulation state."
            >
              Lesson
              <select id="didLessonSelect" aria-label="Select lesson"></select>
            </label>
            <label class="inline" for="didHintLevelSelect">
              Guidance level
              <select id="didHintLevelSelect" aria-label="Select guidance level">
                <option value="L1">L1: nudge</option>
                <option value="L2">L2: explanation</option>
                <option value="L3">L3: full hint</option>
              </select>
            </label>
            <label class="inline lab-setup-check" for="didAutoAssess" data-tooltip="Automatically evaluate check criteria on each simulation frame.">
              Auto assess
              <input id="didAutoAssess" type="checkbox" checked />
            </label>
          </div>
          <p id="didLessonSummary" class="help lab-rail__summary"></p>
          <p id="didLessonMeta" class="help lab-rail__meta" aria-label="Lesson vocabulary"></p>
          </details>
        </div>
  `;
}

export function renderDidacticNavigation(): string {
  return `
        <div class="lab-nav" role="group" aria-label="Phase navigation">
          <button id="didPrevBtn" type="button">Previous</button>
          <button id="didNextBtn" type="button" class="lab-nav__primary">Next phase</button>
          <button id="didCheckBtn" type="button">Check step</button>
        </div>
        <details class="lesson-tools">
          <summary>Guidance &amp; event controls</summary>
          <div class="lab-nav" role="group" aria-label="Lesson tools">
          <button id="didHintLessBtn" type="button">Less guidance</button>
          <button id="didHintMoreBtn" type="button">More guidance</button>
          </div>
        <div class="lab-nav lab-nav--event">
          <label class="inline" for="didEventTargetSelect">
            Jump to event
            <select id="didEventTargetSelect" aria-label="Select lesson event"></select>
          </label>
          <button id="didJumpEventBtn" type="button">Jump to event</button>
        </div>
        </details>
        <div class="lesson-report-action">
          <button id="didExportBtn" type="button">Download lesson report</button>
          <p id="didExportStatus" class="help" role="status" aria-live="polite"></p>
        </div>
  `;
}

export function renderComparisonControls(): string {
  return `
        <details class="lab-compare help" data-ui-tier="normal expert">
          <summary>Compare scenarios</summary>
          <p class="help help--compact">
            Compare the current scenario (A) with a variant of it or a preset (B) at a given time to find
            which parameter change causes the flux difference. Leave t empty to compare at the
            mid-transit (or mid-eclipse) of A, or shortly before the secondary eclipse in the phase-curve lesson.
          </p>
          <div class="lab-compare__row">
            <label class="inline">
              Scenario B
              <select id="didComparePreset"></select>
            </label>
            <label class="inline" for="didCompareTime">
              t [s]
              <input id="didCompareTime" type="number" step="1" value="" placeholder="mid-transit" />
            </label>
            <button id="didCompareBtn" type="button">Compare scenarios</button>
          </div>
          <pre id="didCompareOut" class="help mono lab-compare__out"></pre>
        </details>
  `;
}
