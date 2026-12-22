/**
 * Bounds transit grid resolution and smearing subsampling.
 */
import type { BrowserScenarioDraft } from "./types";

/** Hard ceiling shared by every synchronous stellar-disk integrator. */
export const MAX_TRANSIT_GRID_RES = 1024;

/** Grid resolution used when a scenario does not set one (matches scenario.default.json). */
export const DEFAULT_TRANSIT_GRID_RES = 220;

/** Minimum grid resolution accepted by the browser parameter controls. */
export const MIN_TRANSIT_GRID_RES = 60;

/** Maximum spectral samples retained by the transit solver at low grid resolutions. */
const MAX_SPECTRAL_SAMPLES = 256;

/**
 * Upper bound for stellar-disk point evaluations in one synchronous frame sample.
 *
 * This preserves the former 256-band capacity at a 64 x 64 grid while preventing
 * grid resolution, spectral bands, and cadence smearing from multiplying into an
 * unbounded main-thread workload.
 */
const MAX_TRANSIT_POINT_EVALUATIONS = MAX_SPECTRAL_SAMPLES * 64 * 64;

/** Existing scientific cap retained for inexpensive smearing configurations. */
export const MAX_SMEARING_SUBSAMPLES = 512;

function normalizeTransitGridResolution(gridRes: unknown, fallback: number): number {
  const parsed = typeof gridRes === "number" ? gridRes : Number(gridRes);
  const finite = Number.isFinite(parsed) ? parsed : fallback;
  return Math.max(MIN_TRANSIT_GRID_RES, Math.min(MAX_TRANSIT_GRID_RES, Math.floor(finite)));
}

function maxSpectralSamplesForGrid(gridRes: unknown, fallback = DEFAULT_TRANSIT_GRID_RES): number {
  const grid = normalizeTransitGridResolution(gridRes, fallback);
  return Math.max(
    1,
    Math.min(MAX_SPECTRAL_SAMPLES, Math.floor(MAX_TRANSIT_POINT_EVALUATIONS / (grid * grid))),
  );
}

function positiveSpectralSampleCount(values: unknown): number {
  if (!Array.isArray(values)) return 0;

  let count = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) count += 1;
    if (count >= MAX_SPECTRAL_SAMPLES) break;
  }
  return count;
}

function hasTransmissionConfigured(params: BrowserScenarioDraft): boolean {
  const photometry = params.star.photometry;
  return Boolean(photometry?.atmosphereTransmission?.enabled || photometry?.atmosphereRT?.enabled);
}

/** Wavelengths the transit solver evaluates per step, before any limit. */
function configuredSpectralSampleCount(params: BrowserScenarioDraft): number {
  const photometry = params.star.photometry;
  if (!hasTransmissionConfigured(params)) return 1;

  const bandpassSamples = photometry?.spectralBandpass?.enabled
    ? positiveSpectralSampleCount(photometry.spectralBandpass.lambdaNm)
    : 0;
  const configuredSamples =
    bandpassSamples > 0
      ? bandpassSamples
      : positiveSpectralSampleCount(photometry?.atmosphereTransmission?.lambdaNm);
  return Math.max(1, configuredSamples);
}

/** The wavelength count and its limit when a scenario asks for more than one step can hold. */
export function spectralSampleExcess(
  params: BrowserScenarioDraft,
): { count: number; max: number } | undefined {
  const count = configuredSpectralSampleCount(params);
  const max = maxSpectralSamplesForGrid(params.star.photometry?.gridRes);
  return count > max ? { count, max } : undefined;
}

// Spot evolution integrates the patched disk once more per step (the unpatched integral is cached).
function spotPassCount(params: BrowserScenarioDraft): number {
  const photometry = params.star.photometry;
  return photometry?.spotEvolution?.enabled === true && (photometry.brightnessPatches?.length ?? 0) > 0
    ? 1
    : 0;
}

function estimateTransitPointEvaluations(params: BrowserScenarioDraft): number {
  const gridRes = normalizeTransitGridResolution(params.star.photometry?.gridRes, DEFAULT_TRANSIT_GRID_RES);
  return gridRes * gridRes * (configuredSpectralSampleCount(params) + spotPassCount(params));
}

function maxSmearingSubsamplesForWork(workPerStep: number): number {
  const samplesAfterInstantaneousStep = Math.floor(MAX_TRANSIT_POINT_EVALUATIONS / workPerStep) - 1;
  return Math.max(1, Math.min(MAX_SMEARING_SUBSAMPLES, samplesAfterInstantaneousStep));
}

export function maxSmearingSubsamplesForGrid(gridRes: unknown): number {
  const grid = normalizeTransitGridResolution(gridRes, DEFAULT_TRANSIT_GRID_RES);
  return maxSmearingSubsamplesForWork(grid * grid);
}

/**
 * Maximum boxcar samples that fit after the already-computed instantaneous step.
 * A return value of 1 means callers should reuse that instantaneous value and skip
 * a second simulation step.
 */
export function maxSmearingSubsamplesForParams(params: BrowserScenarioDraft): number {
  return maxSmearingSubsamplesForWork(estimateTransitPointEvaluations(params));
}
