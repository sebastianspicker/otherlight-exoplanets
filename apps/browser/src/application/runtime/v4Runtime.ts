/**
 * Creates the V4 Education simulation runtime from authoring parameters.
 */
import { createSimulationV4, MAX_REFERENCE_SUBSTEPS, sampleFluxComponents } from "../../domain/simulation/v4";
import type { SimulationRuntimeDependenciesV4, SimulationRuntimeV4 } from "../../domain/simulation/v4";
import {
  toEducationScenarioV4,
  unsupportedEducationScenarioFeatures,
  type BrowserScenarioAuthoringInput,
} from "../browserScenarioAdapter";

export type AppSimulationRuntime = SimulationRuntimeV4 & {
  dispose: () => void;
  takeStatusMessage: () => string | undefined;
};

export function createSimulationRuntimeV4FromParams(
  args: BrowserScenarioAuthoringInput & { dependencies?: SimulationRuntimeDependenciesV4 },
): AppSimulationRuntime {
  // All UI paths enter the runtime through this adapter. It is the only runtime
  // ingress that validates BrowserScenarioDraft authoring state into V4.
  const cfg = toEducationScenarioV4(args);
  const unsupportedFeatures = unsupportedEducationScenarioFeatures(cfg);
  const requestedSubsteps = cfg.runtime?.referenceSubsteps ?? 0;
  const notices = [
    ...(unsupportedFeatures.length > 0
      ? [`V4 runtime does not support: ${unsupportedFeatures.join(", ")}.`]
      : []),
    ...(requestedSubsteps > MAX_REFERENCE_SUBSTEPS
      ? [
          `Reference mode uses at most ${MAX_REFERENCE_SUBSTEPS} substeps; this scenario asks for ${requestedSubsteps}.`,
        ]
      : []),
  ];
  let pendingStatusMessage = notices.length > 0 ? notices.join(" ") : undefined;

  // Realtime and reference mode share one runtime; the mode travels in cfg.runtime.mode.
  const rt = createSimulationV4(cfg, args.dependencies);
  let disposed = false;
  const assertLive = (): void => {
    if (disposed) throw new Error("Simulation runtime disposed.");
  };
  return {
    ...rt,
    step: (tObsSec) => {
      assertLive();
      return rt.step(tObsSec);
    },
    fluxComponentsAt: (tObsSec) => {
      assertLive();
      return sampleFluxComponents(rt, tObsSec);
    },
    occulterGeometryAt: (tObsSec) => {
      assertLive();
      return rt.occulterGeometryAt?.(tObsSec) ?? rt.step(tObsSec).renderSignals.occulterGeometry;
    },
    dispose: () => {
      disposed = true;
    },
    takeStatusMessage: () => {
      const message = pendingStatusMessage;
      pendingStatusMessage = undefined;
      return message;
    },
  };
}
