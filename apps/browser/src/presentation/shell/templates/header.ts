/**
 * Renders the header, profile navigation, and workspace actions.
 */
import { renderWordmark } from "./wordmark";

/** Browser file-picker compatibility: the current extension, legacy extension, and plain JSON. */
export const WORKSPACE_FILE_ACCEPT = ".otherlight,.transitlab,application/json";

/**
 * Masthead: identity, the visible profile and mode switch, workspace documents,
 * and a running head that states which kind of evidence is on screen.
 */
export function renderHeaderTemplate(
  _baseUrl = import.meta.env.BASE_URL,
  workspaceActions = renderWorkspaceActions(),
): string {
  return `
    <header class="app-header">
      <div class="masthead">
        ${renderWordmark()}

        <div class="workspace-switch">
          <nav class="profile-nav" aria-label="Calculation profile">
            <button id="profileEducationBtn" class="profile-nav__item" type="button" data-profile="education" aria-current="page">
              Education
            </button>
            <button id="profileScientificBtn" class="profile-nav__item" type="button" data-profile="scientific" aria-current="false">
              Scientific
            </button>
            <label class="sr-only" for="productProfileSelect">Calculation profile</label>
            <select id="productProfileSelect" class="sr-only" aria-hidden="true" tabindex="-1">
              <option value="education" selected>Education</option>
              <option value="scientific">Scientific</option>
            </select>
          </nav>

          <nav class="mode-nav" aria-label="Education workspace" data-product-profile="education">
            <button id="modeSimulationBtn" class="mode-nav__item" type="button" data-mode="simulation" aria-current="page">
              Simulation
            </button>
            <button id="modeLabBtn" class="mode-nav__item" type="button" data-mode="lab">
              Guided Labs
            </button>
            <label class="sr-only" for="productModeSelect">Workspace</label>
            <select id="productModeSelect" class="sr-only" aria-hidden="true" tabindex="-1">
              <option value="simulation" selected>Simulation</option>
              <option value="lab">Guided Labs</option>
            </select>
          </nav>
        </div>
        ${workspaceActions}
      </div>

      <p class="running-head">
        <span data-product-profile="education">
          <i class="evidence-mark evidence-mark--preview" aria-hidden="true"></i>
          <strong>Education preview</strong> A teaching model with stated limits, computed on this device.
        </span>
        <span data-product-profile="scientific" hidden>
          <strong>Scientific workspace</strong> This is a strict V5 boundary for loopback execution or a labelled hosted fixture replay. It never substitutes the Education model.
        </span>
      </p>
      <p id="workspaceStatus" class="workspace-status" data-product-profile="scientific" role="status" aria-live="polite" aria-atomic="true" hidden></p>
    </header>
  `;
}

/**
 * Compact workspace document controls in the identity band.
 */
export function renderWorkspaceActions(): string {
  return `
      <div class="workspace-actions">
        <button id="projectorBtn" type="button" aria-pressed="false">Projector<span class="wide-only"> view</span></button>
        <button id="workspaceOpenBtn" type="button" aria-controls="workspaceFileInput">Open…</button>
        <button id="workspaceSaveBtn" type="button">Save<span class="wide-only"> workspace</span></button>
        <input id="workspaceFileInput" type="file" accept="${WORKSPACE_FILE_ACCEPT}" hidden />
      </div>
  `;
}
