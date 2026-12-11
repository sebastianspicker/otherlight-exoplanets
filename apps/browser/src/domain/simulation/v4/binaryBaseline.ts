/**
 * Computes the detached-binary baseline and display flux.
 */
import { resolveDetachedBinaryLuminosities } from "../../photometry/stellarBandFlux";
import type { PassbandId } from "../../model/types";
import type { EducationScenarioV4 } from "./types";

function isDetachedBinaryLab(config: EducationScenarioV4): boolean {
  return config.mode === "detached-binary-lab";
}

function isScientificBrowser(config: EducationScenarioV4): boolean {
  return config.runtime?.executionMode === "scientific-browser";
}

function detachedBinaryFallbackPassband(config: EducationScenarioV4): PassbandId | undefined {
  return isScientificBrowser(config) ? undefined : config.photometry?.limbDarkeningModel?.bandpass;
}

function secondaryFallbackLuminosityScale(config: EducationScenarioV4): number {
  return !isScientificBrowser(config) && isDetachedBinaryLab(config) ? 0.3 : 0;
}

type BinaryLuminosities = ReturnType<typeof resolveDetachedBinaryLuminosities>;
const luminosityCache = new WeakMap<EducationScenarioV4, BinaryLuminosities>();

/**
 * Passband luminosities of the two configured stars. They depend on the config only, and the
 * timing samplers rebuild snapshots hundreds of times per frame, so they are resolved once per config object.
 */
export function configuredBinaryLuminosities(config: EducationScenarioV4): BinaryLuminosities {
  const cached = luminosityCache.get(config);
  if (cached) return cached;
  const [primary, secondary] = config.bodies.stars;
  const resolved = resolveDetachedBinaryLuminosities({
    primary,
    secondary,
    fallbackPassband: detachedBinaryFallbackPassband(config),
    secondaryFallbackLuminosityScale: secondaryFallbackLuminosityScale(config),
  });
  luminosityCache.set(config, resolved);
  return resolved;
}

function canUseDetachedBinaryLuminositySource(config: EducationScenarioV4, source: string): boolean {
  return !isScientificBrowser(config) || source === "physical-bandpass";
}

function positiveOrUndefined(value: number): number | undefined {
  return value > 0 ? value : undefined;
}

export function detachedBinaryBaselineFlux(config: EducationScenarioV4): number | undefined {
  if (!isDetachedBinaryLab(config) || config.bodies.stars.length < 2) return undefined;
  const resolved = configuredBinaryLuminosities(config);

  if (!canUseDetachedBinaryLuminositySource(config, resolved.source)) {
    return undefined;
  }

  return positiveOrUndefined(resolved.primary + resolved.secondary);
}

export function displayFluxValueForConfig(config: EducationScenarioV4, flux: number): number {
  if (!Number.isFinite(flux)) return flux;
  const baseline = detachedBinaryBaselineFlux(config);
  return baseline !== undefined && Number.isFinite(baseline) && baseline > 0 ? flux / baseline : flux;
}
