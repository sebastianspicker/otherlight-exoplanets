/** Validates the free-text list fields, whose readers would otherwise skip or reinterpret entries. */
import { MAX_NUMBER_LIST_ENTRIES, MAX_QUADRATIC_BAND_ENTRIES } from "./params/common";
import { scenarioNormalRange } from "./scenarioControlRanges";

export type ParamValidationError = {
  fieldId: string;
  label: string;
  message: string;
};

const numbersIn = (text: string, separator: RegExp): number[] =>
  text
    .split(separator)
    .filter((token) => token.length > 0)
    .map(Number);

/** The problem with one `name: u1, u2` entry, or undefined. */
function bandEntryProblem(entry: string, checkRange: boolean): string | undefined {
  const [name, coefficients, ...rest] = entry.split(/[:=]/).map((part) => part.trim());
  const values = numbersIn(coefficients ?? "", /[,\s]+/);
  if (!name || rest.length > 0 || values.length !== 2 || !values.every(Number.isFinite)) {
    return `"${entry}" must read like "g: 0.45, 0.25" (a dot for decimals)`;
  }
  if (!checkRange) return undefined;
  const range = scenarioNormalRange("ldU1") ?? { min: 0, max: 1 };
  if (values.some((value) => value < range.min || value > range.max)) {
    return `the coefficients of "${name}" must be between ${range.min} and ${range.max}`;
  }
  return values[0]! + values[1]! > 1 ? `u1 + u2 of "${name}" must be at most 1` : undefined;
}

function bandsProblem(input: HTMLInputElement, overrideRanges: boolean): string | undefined {
  const entries = input.value
    .split(/[;\n]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length > MAX_QUADRATIC_BAND_ENTRIES)
    return `at most ${MAX_QUADRATIC_BAND_ENTRIES} bands are read`;
  // Like the number fields, a loaded value outside the normal range stays valid until edited.
  const checkRange = !overrideRanges && input.value !== input.dataset.loadedValue;
  for (const entry of entries) {
    const problem = bandEntryProblem(entry, checkRange);
    if (problem) return problem;
  }
  return undefined;
}

function numberListProblem(values: number[], accepts: (value: number) => boolean): string | undefined {
  if (values.length > MAX_NUMBER_LIST_ENTRIES) return `at most ${MAX_NUMBER_LIST_ENTRIES} values are read`;
  return values.every((value) => Number.isFinite(value) && accepts(value))
    ? undefined
    : "every entry must be a number in the allowed range (a dot for decimals)";
}

export function freeTextErrors(form: HTMLFormElement, overrideRanges: boolean): ParamValidationError[] {
  const errors: ParamValidationError[] = [];
  const field = (id: string): HTMLInputElement | undefined => {
    const element = form.elements.namedItem(id);
    return element instanceof HTMLInputElement && !element.disabled ? element : undefined;
  };
  const report = (fieldId: string, label: string, problem: string | undefined): void => {
    if (problem) errors.push({ fieldId, label, message: `${label}: ${problem}.` });
  };

  const bands = field("ldBands");
  if (bands) report("ldBands", "Limb-darkening bands", bandsProblem(bands, overrideRanges));

  const wavelengths = field("atmLambdaNm");
  const scales = field("atmTauScale");
  if (!wavelengths || !scales) return errors;
  const lambda = numbersIn(wavelengths.value, /[,;\s]+/);
  const tau = numbersIn(scales.value, /[,;\s]+/);
  report(
    "atmLambdaNm",
    "Atmosphere wavelengths",
    numberListProblem(lambda, (value) => value > 0),
  );
  report(
    "atmTauScale",
    "Optical-depth scales",
    numberListProblem(tau, (value) => value >= 0) ??
      (tau.length > 1 && tau.length !== lambda.length
        ? `give one value or one per wavelength (${tau.length} values for ${lambda.length} wavelengths)`
        : undefined),
  );
  return errors;
}
