/**
 * Holds the binary-lab hypothesis and reveal state machine.
 */
import type { DidacticResponseStore } from "../model/types";

const BINARY_HYPOTHESES = [
  "primary-eclipse-deepest",
  "secondary-eclipse-dominates",
  "eccentricity-shifts-eclipse-spacing",
] as const;

export type BinaryLabHypothesis = (typeof BINARY_HYPOTHESES)[number];

export const isBinaryHypothesis = (value: string): value is BinaryLabHypothesis =>
  BINARY_HYPOTHESES.some((hypothesis) => hypothesis === value);

export type BinaryLabState = {
  skyVisible: boolean;
  revealed: boolean;
  hypothesis?: BinaryLabHypothesis;
  hideSkyUntilReveal: boolean;
  requireHypothesis: boolean;
  lockParamsUntilHypothesis: boolean;
};

export type BinaryLabStateOptions = {
  hideSkyUntilReveal?: boolean;
  requireHypothesis?: boolean;
  lockParamsUntilHypothesis?: boolean;
};

export function createBinaryLabState(opts: BinaryLabStateOptions = {}): BinaryLabState {
  const hideSkyUntilReveal = Boolean(opts.hideSkyUntilReveal ?? true);
  const requireHypothesis = Boolean(opts.requireHypothesis ?? true);
  const lockParamsUntilHypothesis = Boolean(opts.lockParamsUntilHypothesis ?? true);

  return {
    skyVisible: !hideSkyUntilReveal,
    revealed: !hideSkyUntilReveal,
    hypothesis: undefined,
    hideSkyUntilReveal,
    requireHypothesis,
    lockParamsUntilHypothesis,
  };
}

/** True once a hidden sky has been revealed: the pre-reveal hypothesis can no longer change. */
export function isHypothesisLocked(state: BinaryLabState): boolean {
  return state.revealed && state.hideSkyUntilReveal;
}

/** Commits a pre-reveal hypothesis; once the sky is revealed the hypothesis is frozen. */
export function setHypothesis(state: BinaryLabState, hypothesis: BinaryLabHypothesis): BinaryLabState {
  if (isHypothesisLocked(state)) return state;
  return {
    ...state,
    hypothesis,
  };
}

export function canRevealSky(state: BinaryLabState): boolean {
  if (!state.hideSkyUntilReveal) return true;
  if (!state.requireHypothesis) return true;
  return Boolean(state.hypothesis);
}

export function canEditParams(state: BinaryLabState): boolean {
  if (!state.lockParamsUntilHypothesis) return true;
  return Boolean(state.hypothesis);
}

export function revealSky(state: BinaryLabState): BinaryLabState {
  if (!canRevealSky(state)) return state;

  return {
    ...state,
    skyVisible: true,
    revealed: true,
  };
}

/** A reset lab starts hidden again but keeps the hypothesis that the learner's answers still hold. */
export function resetBinaryLabState(
  options: BinaryLabStateOptions | undefined,
  responses: DidacticResponseStore,
): BinaryLabState {
  const fresh = createBinaryLabState(options);
  const answer = responses["binary-eclipse-lab:hypothesis"]?.primary ?? "";
  return isBinaryHypothesis(answer) ? setHypothesis(fresh, answer) : fresh;
}
