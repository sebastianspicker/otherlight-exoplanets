/**
 * Defines the lesson on the light of the planet itself: phase curve and secondary eclipse.
 */
import type { LessonSpec } from "../model/types";
import { explainPhase, observePhase, predictPhase, reportPhase, workedExamplePhase } from "./lessonPhases";

export const PHASE_CURVE_LESSON_ID = "phase-curve-lab";

const PHASE_CURVE_EXAMPLE = {
  title: "Worked example: two dips per orbit",
  body: "In a transit the planet covers part of the star, and the dip measures its size. Half an orbit later the star covers the planet. Then only the light of the planet is missing, so this second dip is much shallower. Between the two, the lit side of the planet turns towards us and away again.",
  takeaway: "The transit measures the size of the planet, the secondary eclipse its brightness.",
};

export const PHASE_CURVE_LESSON: LessonSpec = {
  id: PHASE_CURVE_LESSON_ID,
  title: "Phase Curve and Secondary Eclipse",
  summary:
    "Follow one whole orbit and separate the light of the planet from the light of the star: the phase curve between the dips and the secondary eclipse, when the planet passes behind the star.",
  audience: "bachelor-master-stem",
  family: "planet-light",
  simMode: "preset-lab",
  recommendedUiMode: "normal",
  signalSurface: "physical",
  teachingGoal: "Read how bright the planet is from the moment its light disappears.",
  focusControls: ["quickReflectedLight", "quickPlanetR", "quickPlanetInc"],
  eventTargets: ["planetSecondaryEclipse", "planetMidTransit"],
  learnerVocabulary: ["phase curve", "secondary eclipse", "day side", "full phase"],
  comparisonPrompt:
    "Compare the scenario with the variant without the light of its planet and state which part of the curve changes.",
  steps: [
    {
      id: "phase-curve-step-1",
      title: "Find the secondary eclipse",
      prompt:
        "The plot shows a whole orbit. Jump to the secondary eclipse, half an orbit after the transit, and check that the planet is behind the star.",
      checks: [
        {
          id: "planet-hidden",
          label: "planet completely behind the star",
          kind: "range",
          signal: "planetVisibleFraction",
          max: 0.01,
        },
      ],
      phases: [
        workedExamplePhase(
          "phase-curve-step-1-example",
          "Read why one orbit has two dips before you look for the second one.",
          PHASE_CURVE_EXAMPLE,
        ),
        predictPhase({
          id: "phase-curve-step-1-predict",
          title: "Predict the second dip",
          prompt:
            "Predict what the light curve does while the planet is behind the star, and whether that dip is deeper or shallower than the transit.",
          primaryLabel: "Prediction",
          secondaryLabel: "Why?",
          primaryPlaceholder: "Example: The total light falls a little, because ...",
        }),
        observePhase({
          id: "phase-curve-step-1-observe",
          title: "Observe the secondary eclipse",
          prompt:
            "Jump to the secondary eclipse. Compare the flux just before, during and after it with the flux of the star alone, which is 1.",
          eventTarget: "planetSecondaryEclipse",
          checklist: [
            "Which body is in front?",
            "Is the flux during the eclipse above, at or below 1?",
            "How deep is this dip compared with the transit?",
          ],
        }),
        explainPhase({
          id: "phase-curve-step-1-explain",
          title: "Explain the second dip",
          prompt: "Explain which light is missing during the secondary eclipse and why the bottom is flat.",
        }),
      ],
    },
    {
      id: "phase-curve-step-2",
      title: "Read the light of the planet",
      prompt:
        "Move the time to a moment just before or after the secondary eclipse, when the planet is fully visible and adds at least 0.4% of the star's light.",
      checks: [
        {
          id: "planet-light",
          label: "light of the planet ≥ 0.4% of the star",
          kind: "range",
          signal: "planetLight",
          min: 0.004,
        },
        {
          id: "planet-visible",
          label: "planet fully visible",
          kind: "range",
          signal: "planetVisibleFraction",
          min: 0.99,
        },
      ],
      phases: [
        predictPhase({
          id: "phase-curve-step-2-predict",
          title: "Predict the brightest moment",
          prompt: "Predict where on its orbit the planet adds the most light, and where it adds almost none.",
          primaryLabel: "Prediction",
          secondaryLabel: "Why?",
        }),
        observePhase({
          id: "phase-curve-step-2-observe",
          title: "Follow the phase curve",
          prompt:
            "Drag the time slider from the transit to the secondary eclipse and watch the flux and the lit side of the planet.",
          eventTarget: "planetSecondaryEclipse",
          checklist: [
            "Where does the curve rise, and where does it fall?",
            "Which side of the planet faces you there?",
            "What is the flux just before the planet disappears?",
          ],
        }),
        explainPhase({
          id: "phase-curve-step-2-explain",
          title: "Explain the phase curve",
          prompt:
            "Explain why the curve rises towards the secondary eclipse and why the depth of that eclipse measures the day side of the planet.",
        }),
        reportPhase({
          id: "phase-curve-step-2-report",
          title: "State the rule",
          prompt:
            "Write one rule each for what the transit and the secondary eclipse tell you about a planet.",
        }),
      ],
    },
  ],
};
