/** Offers the scenarios a lesson can compare the current one with. */
import { cloneParams } from "../../domain/model/clone";
import type { BrowserScenarioDraft, LessonSimMode } from "../../domain/model/types";
import { PRESETS, getPresetById } from "./presets";

type Variant = {
  id: string;
  label: string;
  isOffered: (params: BrowserScenarioDraft, binary: boolean) => boolean;
  apply: (params: BrowserScenarioDraft) => void;
};

/** The current scenario with one thing changed, so a difference has one cause. */
const VARIANTS: readonly Variant[] = [
  {
    id: "current-without-moon",
    label: "Current scenario without its moon",
    isOffered: (params, binary) => !binary && params.moon !== undefined,
    apply: (params) => {
      delete params.moon;
    },
  },
  {
    id: "current-uniform-star",
    label: "Current scenario with a uniformly bright star",
    isOffered: (_params, binary) => !binary,
    apply: removeLimbDarkening,
  },
  {
    id: "current-without-planet-light",
    label: "Current scenario without the light of its planet",
    isOffered: (params, binary) => !binary && params.star.photometry?.phaseCurve?.enabled === true,
    apply: (params) => {
      if (params.star.photometry) delete params.star.photometry.phaseCurve;
    },
  },
  {
    id: "current-uniform-binary",
    label: "Current binary with uniformly bright stars",
    isOffered: (_params, binary) => binary,
    apply: removeLimbDarkening,
  },
  {
    id: "current-equal-brightness",
    label: "Current binary with equal surface brightness",
    isOffered: (_params, binary) => binary,
    apply: (params) => {
      const { primary, secondary } = params.binaryStars ?? {};
      if (!secondary) return;
      secondary.teffK = primary?.teffK;
      // Without temperatures the luminosities decide; at equal brightness they scale with the area.
      secondary.luminosityScale = (primary?.luminosityScale ?? 1) * (params.planet.r / params.star.r) ** 2;
    },
  },
];

function removeLimbDarkening(params: BrowserScenarioDraft): void {
  params.star.photometry = {
    ...params.star.photometry,
    limbDarkeningModel: { default: { kind: "quadratic", u1: 0, u2: 0 } },
  };
}

/** Transit presets describe one star, so the binary lab offers only variants of its own system. */
export function comparisonOptions(
  params: BrowserScenarioDraft,
  simMode: LessonSimMode,
): Array<{ id: string; label: string }> {
  const binary = simMode === "binary-lab";
  const variants = VARIANTS.filter((variant) => variant.isOffered(params, binary));
  return [...variants, ...(binary ? [] : PRESETS)].map(({ id, label }) => ({ id, label }));
}

/** The draft behind one option; an unknown id gives the default preset. */
export function comparisonScenarioB(id: string, current: BrowserScenarioDraft): BrowserScenarioDraft {
  const variant = VARIANTS.find((candidate) => candidate.id === id);
  const draft = cloneParams(variant ? current : getPresetById(id).params);
  variant?.apply(draft);
  return draft;
}
