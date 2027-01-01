/**
 * Owns the stateful V4 execution lifecycle, mode switching, and reference
 * aggregation while keeping numerical state independent of browser controls.
 */
import { deepClone } from "../../model/clone";
import type { FluxComponents, RenderOcculterGeometry, SimulationFrame } from "../frames";
import {
  nativeFluxSampleAt,
  nativeOcculterGeometryAt,
  stepNativeSimulationV4,
  type NativeFluxSample,
} from "./nativeEngine";
import type {
  ComputeDidacticSignalsFn,
  EducationScenarioV4,
  RuntimeExecutionModeV4,
  RuntimeModeV4,
} from "./types";
import { createScientificBrowserRuntimeError, isScientificBrowserRuntimeError } from "./scientificErrors";
import { assertScientificBrowserConfig } from "./scientificBrowserConfig";
import { detachedBinaryBaselineFlux, displayFluxValueForConfig } from "./binaryBaseline";
import { averageNumericFields } from "./runtimeAggregation";

/** Per-runtime optional integrations; no simulation-wide mutable hook is read. */
export type SimulationRuntimeDependenciesV4 = {
  computeDidacticSignals?: ComputeDidacticSignalsFn;
};

export type SimulationRuntimeV4 = {
  prepare: () => Promise<void>;
  step: (tObsSec: number) => SimulationFrame;
  /** The flux of `step(t)` without its timing and velocity work, where the mode allows it. */
  fluxComponentsAt?: (tObsSec: number) => FluxComponents;
  /** The outlines of `step(t)` alone, for decorations that need no flux and no timing. */
  occulterGeometryAt?: (tObsSec: number) => RenderOcculterGeometry[];
  setMode: (mode: RuntimeModeV4) => void;
  getMode: () => RuntimeModeV4;
  getConfig: () => EducationScenarioV4;
};

const fluxComponentsOfStep = (step: SimulationFrame): FluxComponents => ({
  ...step.renderSignals.fluxComponents,
  total: step.flux.total,
});

const fluxSampleOfStep = (step: SimulationFrame): NativeFluxSample => ({
  flux: step.flux,
  fluxComponents: step.renderSignals.fluxComponents,
});

function meanFluxComponents(samples: FluxComponents[]): FluxComponents {
  if (samples.length === 1) return samples[0]!;
  const mean = { ...samples[0]! };
  for (const key of Object.keys(mean) as Array<keyof FluxComponents>) {
    mean[key] = samples.reduce((sum, sample) => sum + (sample[key] ?? 0), 0) / samples.length;
  }
  return mean;
}

/** One light-curve sample. Whole curves go through here: timing every sample costs several times the flux. */
export function sampleFluxComponents(
  runtime: Pick<SimulationRuntimeV4, "step" | "fluxComponentsAt">,
  tObsSec: number,
): FluxComponents {
  return runtime.fluxComponentsAt?.(tObsSec) ?? fluxComponentsOfStep(runtime.step(tObsSec));
}

/** Reference-mode substeps are clamped to this bound, as in the Swift engine. */
export const MAX_REFERENCE_SUBSTEPS = 25;

function finiteSubsteps(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 5;
  return Math.max(1, Math.min(MAX_REFERENCE_SUBSTEPS, Math.floor(v)));
}

function rethrowScientificBrowserStepFailure(args: {
  error: unknown;
  requestedTimeSec: number;
  attemptedTimeSec: number;
  runtimeMode: RuntimeModeV4;
  executionMode: RuntimeExecutionModeV4;
}): never {
  if (isScientificBrowserRuntimeError(args.error)) {
    throw args.error;
  }
  const message = args.error instanceof Error ? args.error.message : String(args.error);
  throw createScientificBrowserRuntimeError({
    stage: "step",
    code: "SCB_STEP_FAILED",
    summary: "runtime step failed on the scientific-browser path",
    details: [message],
    context: {
      runtimeMode: args.runtimeMode,
      executionMode: args.executionMode,
      requestedTimeSec: args.requestedTimeSec,
      attemptedTimeSec: args.attemptedTimeSec,
    },
    cause: args.error,
  });
}

function stepAtTime(args: {
  config: EducationScenarioV4;
  requestedTimeSec: number;
  attemptedTimeSec: number;
  runtimeMode: RuntimeModeV4;
  executionMode: RuntimeExecutionModeV4;
  conservationBaseline?: { energy?: number; angularMomentum?: number };
  dependencies: SimulationRuntimeDependenciesV4;
}): ReturnType<typeof stepNativeSimulationV4> {
  try {
    return stepNativeSimulationV4({
      config: args.config,
      tObsSec: args.attemptedTimeSec,
      mode: args.runtimeMode,
      executionMode: args.executionMode,
      conservationBaseline: args.conservationBaseline,
      computeDidacticSignals: args.dependencies.computeDidacticSignals,
    });
  } catch (error) {
    if (args.executionMode !== "scientific-browser") throw error;
    rethrowScientificBrowserStepFailure({
      error,
      requestedTimeSec: args.requestedTimeSec,
      attemptedTimeSec: args.attemptedTimeSec,
      runtimeMode: args.runtimeMode,
      executionMode: args.executionMode,
    });
  }
}

/** The centre substep with the flux averaged over all of them. */
function aggregateReferenceStep(
  config: EducationScenarioV4,
  center: SimulationFrame,
  samples: NativeFluxSample[],
  tObsSec: number,
): SimulationFrame {
  const flux = {
    total: samples.reduce((sum, step) => sum + step.flux.total, 0) / samples.length,
    transitFactor: samples.reduce((sum, step) => sum + step.flux.transitFactor, 0) / samples.length,
    stellarPreTransit: samples.reduce((sum, step) => sum + step.flux.stellarPreTransit, 0) / samples.length,
    stellarVariability: samples.reduce((sum, step) => sum + step.flux.stellarVariability, 0) / samples.length,
    planetPhase: samples.reduce((sum, step) => sum + step.flux.planetPhase, 0) / samples.length,
    moonPhase: samples.reduce((sum, step) => sum + step.flux.moonPhase, 0) / samples.length,
    forwardScattering: samples.reduce((sum, step) => sum + step.flux.forwardScattering, 0) / samples.length,
    ringScattering: samples.reduce((sum, step) => sum + step.flux.ringScattering, 0) / samples.length,
    refraction: samples.reduce((sum, step) => sum + (step.flux.refraction ?? 0), 0) / samples.length,
  };
  const decomposition = averageNumericFields(samples.map((step) => step.flux.decomposition));
  const fluxComponents = averageNumericFields(samples.map((step) => step.fluxComponents));
  const baselineFluxUsed = detachedBinaryBaselineFlux(config) ?? center.debug?.baselineFluxUsed;
  const displayFluxValue = displayFluxValueForConfig(config, flux.total);

  // With an even substep count no sample sits at the requested time; the frame still reports it.
  return {
    ...center,
    tObsSec,
    flux: {
      ...center.flux,
      ...flux,
      decomposition: {
        ...(center.flux.decomposition ?? {}),
        ...(decomposition ?? {}),
        total: flux.total,
        transitFactor: flux.transitFactor,
        stellarPreTransit: flux.stellarPreTransit,
        stellarVariability: flux.stellarVariability,
        planetPhase: flux.planetPhase,
        moonPhase: flux.moonPhase,
        forwardScattering: flux.forwardScattering,
        ringScattering: flux.ringScattering,
        refraction: flux.refraction,
      },
    },
    renderSignals: {
      ...center.renderSignals,
      fluxComponents: {
        ...center.renderSignals.fluxComponents,
        ...(fluxComponents ?? {}),
        total: flux.total,
        transitFactor: flux.transitFactor,
        stellarPreTransit: flux.stellarPreTransit,
        stellarVariability: flux.stellarVariability,
        planetPhase: flux.planetPhase,
        moonPhase: flux.moonPhase,
        forwardScattering: flux.forwardScattering,
        ringScattering: flux.ringScattering,
        refraction: flux.refraction,
      },
    },
    debug: center.debug
      ? {
          ...center.debug,
          baselineFluxUsed,
          displayFluxValue,
        }
      : {
          baselineFluxUsed,
          displayFluxValue,
        },
  };
}

/**
 * Creates the validated V4 runtime; time is observed seconds and invalid scientific-browser input fails closed.
 * The runtime retains its conservation baseline across steps, so callers must create a fresh instance for a new lifecycle.
 */
export function createSimulationV4(
  input: EducationScenarioV4,
  dependencies: SimulationRuntimeDependenciesV4 = {},
): SimulationRuntimeV4 {
  const config = deepClone(input);
  assertScientificBrowserConfig(config);

  let mode: RuntimeModeV4 = config.runtime?.mode ?? "realtime";
  const executionMode: RuntimeExecutionModeV4 = config.runtime?.executionMode ?? "interactive";
  const substeps = finiteSubsteps(config.runtime?.referenceSubsteps);
  let conservationBaseline: { energy?: number; angularMomentum?: number } | undefined;

  const step = (tObsSec: number): SimulationFrame => {
    if (mode === "realtime") {
      const out = stepAtTime({
        config,
        requestedTimeSec: tObsSec,
        attemptedTimeSec: tObsSec,
        runtimeMode: mode,
        executionMode,
        conservationBaseline,
        dependencies,
      });
      conservationBaseline = out.conservationBaseline;
      return out.step;
    }

    // Only the centre substep needs timing and velocities, which cost many times its flux. The
    // scientific modes still check every substep in full.
    const times = referenceTimes(tObsSec);
    const centerIndex = Math.floor(substeps / 2);
    const baseline = conservationBaseline;
    const fullStep = (attemptedTimeSec: number): ReturnType<typeof stepAtTime> =>
      stepAtTime({
        config,
        requestedTimeSec: tObsSec,
        attemptedTimeSec,
        runtimeMode: mode,
        executionMode,
        conservationBaseline: baseline,
        dependencies,
      });
    const out = fullStep(times[centerIndex]!);
    conservationBaseline = out.conservationBaseline;
    const samples = times.map((t, index) => {
      if (index === centerIndex) return fluxSampleOfStep(out.step);
      return executionMode === "interactive"
        ? nativeFluxSampleAt(config, t, executionMode)
        : fluxSampleOfStep(fullStep(t).step);
    });
    return aggregateReferenceStep(config, out.step, samples, tObsSec);
  };

  // Deterministic supersampling around the observation time. 0.2 s is short against any orbital period.
  const referenceTimes = (tObsSec: number): number[] =>
    Array.from({ length: substeps }, (_, index) => {
      const alpha = substeps <= 1 ? 0.5 : index / (substeps - 1);
      return tObsSec + (alpha - 0.5) * 0.2;
    });

  return {
    prepare: async () => {},
    step,
    fluxComponentsAt: (tObsSec: number): FluxComponents => {
      // Scientific modes check every step, so they take whole ones.
      if (executionMode !== "interactive") return fluxComponentsOfStep(step(tObsSec));
      const times = mode === "realtime" ? [tObsSec] : referenceTimes(tObsSec);
      return meanFluxComponents(
        times.map((t) => nativeFluxSampleAt(config, t, executionMode).fluxComponents),
      );
    },
    occulterGeometryAt: (tObsSec: number): RenderOcculterGeometry[] =>
      nativeOcculterGeometryAt(config, tObsSec, executionMode),
    setMode: (next: RuntimeModeV4): void => {
      mode = next;
    },
    getMode: (): RuntimeModeV4 => mode,
    getConfig: (): EducationScenarioV4 => deepClone(config),
  };
}
