/** Measures both eclipses of a binary on its computed light curve and judges the learner's hypothesis. */
import type { BinaryLabHypothesis } from "../../domain/education/binaryLab";
import { sampleFluxComponents } from "../../domain/simulation/v4";
import { displayFluxValueForConfig } from "../../domain/simulation/v4/binaryBaseline";
import type { AppSimulationRuntime } from "./v4Runtime";

export type BinaryEclipses = { primaryDepth: number; secondaryDepth: number; secondaryPhase: number };

const SAMPLES = 720;
/** Further than this from half an orbit the spacing is visibly uneven. */
const EVEN_SPACING_TOLERANCE = 0.01;

/** Depths below the light of both stars, and the orbital phase of the second eclipse after the first. */
export function measureBinaryEclipses(simulation: AppSimulationRuntime): BinaryEclipses | undefined {
  const config = simulation.getConfig();
  const { period } = config.orbits.binary;
  if (!(Number.isFinite(period) && period > 0)) return undefined;
  const start = simulation.step(0).timing?.planetTransitCenterSec ?? 0;
  const depths = Array.from({ length: SAMPLES }, (_, index) => {
    const tSec = start + (index / SAMPLES) * period;
    return 1 - displayFluxValueForConfig(config, sampleFluxComponents(simulation, tSec).total);
  });
  const isNearStart = (index: number): boolean => Math.min(index, SAMPLES - index) < SAMPLES / 8;
  let secondary = -1;
  depths.forEach((depth, index) => {
    if (!isNearStart(index) && (secondary < 0 || depth > depths[secondary]!)) secondary = index;
  });
  const secondaryDepth = depths[secondary]!;
  if (!(depths[0]! > 1e-4) || !(secondaryDepth > 1e-4)) return undefined;
  // A flat bottom has many deepest samples; its middle is the eclipse.
  const bottom = depths.flatMap((depth, index) =>
    !isNearStart(index) && depth > 0.999 * secondaryDepth ? [index] : [],
  );
  const middle = (bottom[0]! + bottom[bottom.length - 1]!) / 2;
  return { primaryDepth: depths[0]!, secondaryDepth, secondaryPhase: middle / SAMPLES };
}

function supportedHypothesis(eclipses: BinaryEclipses): BinaryLabHypothesis {
  if (eclipses.secondaryDepth > eclipses.primaryDepth) return "secondary-eclipse-dominates";
  return Math.abs(eclipses.secondaryPhase - 0.5) > EVEN_SPACING_TOLERANCE
    ? "eccentricity-shifts-eclipse-spacing"
    : "primary-eclipse-deepest";
}

/** The learner's hypothesis against the computed curve, with the numbers that decide it. */
export function binaryVerdictText(
  hypothesis: BinaryLabHypothesis | undefined,
  eclipses: BinaryEclipses | undefined,
): string {
  if (!eclipses) return "The computed curve does not show two eclipses, so it cannot test the hypothesis.";
  const percent = (value: number): string => `${(100 * value).toFixed(1)}%`;
  const numbers =
    `The primary eclipse is ${percent(eclipses.primaryDepth)} deep and the secondary ${percent(eclipses.secondaryDepth)}. ` +
    `The secondary follows at ${eclipses.secondaryPhase.toFixed(3)} of an orbit; evenly spaced eclipses would be at 0.500.`;
  if (!hypothesis) return numbers;
  const agrees = hypothesis === supportedHypothesis(eclipses);
  return `The computed curve ${agrees ? "supports" : "does not support"} your hypothesis. ${numbers}`;
}
