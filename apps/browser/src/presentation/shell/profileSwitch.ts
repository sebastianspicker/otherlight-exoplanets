/**
 * Wires the Education and Scientific profile switch.
 */
import {
  readProductProfile,
  syncProductProfileNavigation,
  syncProductProfileVisibility,
} from "./productProfile";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { wireScienceWorkspace, type ScienceWorkspaceController } from "../science/scienceWorkspace";
import type { BootstrapDirtyGuard } from "../scenario/dirtyGuard";
import { isGitHubPagesRuntime } from "../../application/deployment";

type BootstrapProfileArgs = {
  select: HTMLSelectElement;
  requestContextChange: BootstrapDirtyGuard["requestContextChange"];
  pauseEducationRuntime: () => void;
  writeHistory: (kind: "push" | "replace") => void;
  setStatus: (message: string) => void;
  getScientificSystem: () => BrowserScenarioDraft;
  getScenarioName: () => string;
  isBinaryMode: () => boolean;
  signal: AbortSignal;
};

export type BootstrapProfileController = {
  syncFromControl: (announce?: boolean) => void;
  restoreScientificRequest: ScienceWorkspaceController["restoreRequest"];
  currentScientificRequest: ScienceWorkspaceController["currentRequest"];
  redraw: () => void;
};

/** Both workspaces use the same parameters, so a switch discards only edits that were never applied. */
const KEEPS_SCENARIO = { keepsScenario: true };

export function wireBootstrapProfile(args: BootstrapProfileArgs): BootstrapProfileController {
  const educationButton = document.getElementById("profileEducationBtn") as HTMLButtonElement | null;
  const scientificButton = document.getElementById("profileScientificBtn") as HTMLButtonElement | null;
  const isGitHubPages = isGitHubPagesRuntime();
  const scienceWorkspace = wireScienceWorkspace({
    getSystem: args.getScientificSystem,
    getScenarioName: args.getScenarioName,
    isBinaryMode: args.isBinaryMode,
    signal: args.signal,
    isGitHubPages,
  });
  const syncFromControl = (announce = false): void => {
    const cancelsRun = scienceWorkspace.hasRunningJob();
    const profile = readProductProfile(args.select.value);
    syncProductProfileVisibility(profile);
    syncProductProfileNavigation(args.select, educationButton, scientificButton);
    if (profile === "scientific") args.pauseEducationRuntime();
    if (profile === "scientific") {
      void scienceWorkspace.refreshCapabilities();
      void scienceWorkspace.refreshDatasets();
    } else void scienceWorkspace.cancelCurrentJob();
    if (!announce) return;
    args.setStatus(
      profile === "scientific"
        ? isGitHubPages
          ? "Scientific workspace selected. V5 jobs are unavailable on GitHub Pages; they need Otherlight and its science service on your own computer."
          : "Scientific workspace selected. V4 education execution is paused; check the local V5 backend."
        : `Education workspace selected. Interactive V4 preview is ready.${cancelsRun ? " The running scientific job was cancelled." : ""}`,
    );
  };

  args.select.addEventListener(
    "change",
    () => {
      syncFromControl(true);
      args.writeHistory("push");
    },
    { signal: args.signal },
  );

  const selectProfile = (profile: "education" | "scientific"): void => {
    if (args.select.value === profile) return;
    args.requestContextChange(() => {
      args.select.value = profile;
      args.select.dispatchEvent(new Event("change", { bubbles: true }));
    }, KEEPS_SCENARIO);
  };
  educationButton?.addEventListener("click", () => selectProfile("education"), {
    signal: args.signal,
  });
  scientificButton?.addEventListener("click", () => selectProfile("scientific"), {
    signal: args.signal,
  });

  syncFromControl();
  return {
    syncFromControl,
    restoreScientificRequest: scienceWorkspace.restoreRequest,
    currentScientificRequest: scienceWorkspace.currentRequest,
    redraw: scienceWorkspace.redraw,
  };
}
