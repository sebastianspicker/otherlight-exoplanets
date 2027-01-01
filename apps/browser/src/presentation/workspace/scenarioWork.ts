/** Tells whether the loaded parameters hold work that exists only in memory, and names their origin. */
import { buildIdentity } from "../../application/deployment";
import { getLabSystemById } from "../../domain/model/labs";
import { stableJson } from "../../domain/model/stableJson";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { isBinaryModeActive, type ScenarioFlowState } from "../scenario/scenarioFlow";
import type { UiRefs } from "../shell/refs";

export type ScenarioWorkState = Pick<ScenarioFlowState, "params" | "loaded"> & { savedParamsKey?: string };

/**
 * Drops what the form adds or removes without changing the model: parts that are switched off, empty
 * lists, zeros that stand for "absent", and the last digit of a converted angle.
 */
function effective(value: unknown): unknown {
  if (typeof value === "number") return value === 0 ? undefined : Number(value.toPrecision(12));
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.length > 0 ? value.map(effective) : undefined;
  if ("enabled" in value && value.enabled === false) return undefined;
  return Object.fromEntries(Object.entries(value).map(([name, part]) => [name, effective(part)]));
}

/** The physical parameters as text. Lesson progress is tracked separately. */
export const scenarioKey = (params: BrowserScenarioDraft): string =>
  stableJson(effective({ ...params, didactics: undefined }));

const isChanged = (state: ScenarioWorkState): boolean =>
  state.loaded !== undefined && scenarioKey(state.params) !== scenarioKey(state.loaded.params);

/** Applied parameters that differ from the loaded scenario and from the last saved file. */
export const hasUnsavedParameters = (state: ScenarioWorkState): boolean =>
  isChanged(state) && scenarioKey(state.params) !== state.savedParamsKey;

export function scenarioName(refs: UiRefs): string {
  if (isBinaryModeActive(refs)) return getLabSystemById("binary-stars").label;
  const select = refs.realSystemSelect?.value ? refs.realSystemSelect : refs.presetSelect;
  return select.selectedOptions[0]?.textContent?.trim() || select.value;
}

/** What an exported file must say so that its numbers can be traced back. */
export function exportProvenance(refs: UiRefs, state: ScenarioWorkState): string[] {
  const origin = state.loaded?.fromFile ? "opened from a workspace file" : "as in the named scenario";
  const changed = state.loaded?.fromFile ? `${origin}, then changed` : "changed from the named scenario";
  return [
    "Source: Otherlight Education model, a teaching preview",
    `Scenario: ${scenarioName(refs)}`,
    `Parameters: ${isChanged(state) ? changed : origin}`,
    `Build: ${buildIdentity()}`,
  ];
}
