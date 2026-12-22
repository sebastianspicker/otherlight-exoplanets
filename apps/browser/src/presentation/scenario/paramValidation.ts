/**
 * Validates parameter form input and renders field errors.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import {
  maxSmearingSubsamplesForGrid,
  maxSmearingSubsamplesForParams,
} from "../../domain/model/transitComputeBudget";
import type { UiRefs } from "../shell/refs";
import { freeTextErrors, type ParamValidationError } from "./freeTextValidation";
import { hardInputLimits } from "./inputs";
import { readUIIntoParams } from "./params/read";
import { loadedNumericValue, scenarioNormalRange } from "./scenarioControlRanges";

/** Eccentricity cap for typed values; the readers still accept loaded values up to ECC_MAX. */
const ECC_UI_MAX = 0.95;

export type ParamUiMeta = {
  id: string;
  label: string;
  group: string;
  unit?: string;
  min?: number;
  max?: number;
  help?: string;
};

export type ParamReadResult =
  | { ok: true; params: BrowserScenarioDraft }
  | { ok: false; errors: ParamValidationError[] };

const LABEL_OVERRIDES: Record<string, string> = {
  starR: "Star radius",
  gridRes: "Stellar grid resolution",
  planetR: "Planet radius",
  planetA: "Planet semi-major axis",
  planetE: "Planet eccentricity",
  planetInc: "Planet inclination",
  planetPeriod: "Planet orbital period",
  planetMass: "Planet mass",
  moonR: "Moon radius",
  moonA: "Moon semi-major axis",
  moonE: "Moon eccentricity",
  moonInc: "Moon inclination",
  moonPeriod: "Moon orbital period",
  moonMass: "Moon mass",
  cadenceSec: "Measurement cadence",
  nSubsamples: "Measurement sub-samples",
  observerX: "Observer direction x",
  observerY: "Observer direction y",
  observerZ: "Observer direction z",
  planetRingInner: "Planet ring inner radius",
  planetRingOuter: "Planet ring outer radius",
  moonRingInner: "Moon ring inner radius",
  moonRingOuter: "Moon ring outer radius",
};

const HARD_POSITIVE_IDS = new Set([
  "starR",
  "planetR",
  "planetA",
  "planetPeriod",
  "moonR",
  "moonA",
  "moonPeriod",
  "relC",
]);

// Blank means "use the documented default" for these fields (exoTRef: the planet transit epoch).
const OPTIONAL_BLANK_IDS = new Set(["exoTRef"]);

const normalizedText = (value: string | null | undefined): string => {
  return (value ?? "").replace(/\s+/g, " ").trim();
};

const templateLabelText = (input: HTMLInputElement): string => {
  const explicit = normalizedText(input.getAttribute("aria-label"));
  if (explicit) return explicit;
  const label = input.closest("label");
  if (label) {
    // Form controls do not contribute their current value to textContent, so
    // reading the label directly avoids cloning a large expert form per field.
    const text = normalizedText(label.textContent?.replace(/\b(?:is required|must be).*/i, ""));
    if (text) return text;
  }
  return "Scientific parameter";
};

const finiteAttribute = (input: HTMLInputElement, name: "min" | "max"): number | undefined => {
  const raw = input.getAttribute(name);
  if (raw === null) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const inputGroup = (input: HTMLInputElement): string => {
  const fieldset = input.closest("fieldset");
  const legend = fieldset?.querySelector(":scope > legend")?.textContent;
  return normalizedText(legend) || "Parameters";
};

const delimitedText = (
  rawLabel: string,
  open: "[" | "(",
  close: "]" | ")",
  requireTrailing: boolean,
): string | undefined => {
  const start = rawLabel.indexOf(open);
  if (start < 0) return undefined;
  const end = rawLabel.indexOf(close, start + 1);
  if (end < 0 || (requireTrailing && rawLabel.slice(end + 1).trim())) return undefined;
  return normalizedText(rawLabel.slice(start + 1, end)) || undefined;
};

const inputUnit = (rawLabel: string): string | undefined => {
  return delimitedText(rawLabel, "[", "]", false) ?? delimitedText(rawLabel, "(", ")", true);
};

const inputHelp = (input: HTMLInputElement): string | undefined => {
  const help = input.closest("[data-tooltip]")?.getAttribute("data-tooltip");
  return normalizedText(help) || undefined;
};

export const getParamUiMeta = (input: HTMLInputElement): ParamUiMeta => {
  const rawLabel = templateLabelText(input);
  const scenarioRange = scenarioNormalRange(input.id);
  return {
    id: input.id,
    label: LABEL_OVERRIDES[input.id] ?? rawLabel,
    group: inputGroup(input),
    unit: inputUnit(rawLabel),
    min: scenarioRange?.min ?? finiteAttribute(input, "min"),
    max: scenarioRange?.max ?? finiteAttribute(input, "max"),
    help: inputHelp(input),
  };
};

type FieldErrorFactory = (message: (label: string) => string) => ParamValidationError;

function normalRangeBounds(input: HTMLInputElement): { min?: number; max?: number } {
  const scenarioRange = scenarioNormalRange(input.id);
  return {
    min: scenarioRange?.min ?? finiteAttribute(input, "min"),
    max: scenarioRange?.max ?? finiteAttribute(input, "max"),
  };
}

/** A loaded scenario value outside the normal range stays valid until edited; other values do not. */
const isUneditedLoadedValue = (input: HTMLInputElement, value: number): boolean =>
  loadedNumericValue(input) === value;

function overrideRangeError(
  input: HTMLInputElement,
  value: number,
  min: number | undefined,
  createError: FieldErrorFactory,
): ParamValidationError | undefined {
  // Override mode lifts the normal range but keeps non-negative quantities physical
  // and still reports the hard limits the parameter readers would otherwise clamp to silently.
  if (min !== undefined && min >= 0 && value < 0) {
    return createError((label) => `${label} must be at least 0.`);
  }
  const hard = hardInputLimits(input.id);
  if (!hard) return undefined;
  if (value < hard[0]) {
    return createError((label) => `${label} must be at least ${hard[0]} (hard model limit).`);
  }
  if (value > hard[1]) {
    return createError((label) => `${label} must be at most ${hard[1]} (hard model limit).`);
  }
  return undefined;
}

function rangeError(
  input: HTMLInputElement,
  value: number,
  overrideRanges: boolean,
  createError: FieldErrorFactory,
): ParamValidationError | undefined {
  const { min, max } = normalRangeBounds(input);
  if (overrideRanges) return overrideRangeError(input, value, min, createError);
  if (isUneditedLoadedValue(input, value)) return undefined;
  if (min !== undefined && value < min) {
    return createError((label) => `${label} must be at least ${min}.`);
  }
  if (max !== undefined && value > max) {
    return createError((label) => `${label} must be no more than ${max}.`);
  }
  return undefined;
}

function blankInputError(
  input: HTMLInputElement,
  createError: FieldErrorFactory,
): ParamValidationError | undefined {
  // Browsers report unparsable text (e.g. "1,5") as an empty value.
  if (input.validity?.badInput) {
    return createError((label) => `${label} must be a number (use a dot for decimals).`);
  }
  return OPTIONAL_BLANK_IDS.has(input.id) ? undefined : createError((label) => `${label} is required.`);
}

function inputError(input: HTMLInputElement, overrideRanges: boolean): ParamValidationError | undefined {
  const raw = input.value.trim();
  const value = input.valueAsNumber;
  const createError: FieldErrorFactory = (message) => {
    const label = getParamUiMeta(input).label;
    return { fieldId: input.id, label, message: message(label) };
  };
  if (!raw) return blankInputError(input, createError);
  if (!Number.isFinite(value)) {
    return createError((label) => `${label} must be a finite number.`);
  }
  if (HARD_POSITIVE_IDS.has(input.id) && value <= 0) {
    return createError((label) => `${label} must be greater than 0.`);
  }
  if (input.id === "planetE" || input.id === "moonE") {
    // Like the normal ranges, a loaded eccentricity above the UI cap stays valid until edited.
    if (value < 0 || (value > ECC_UI_MAX && !isUneditedLoadedValue(input, value))) {
      return createError(
        (label) => `${label} must be between 0 and ${ECC_UI_MAX} for a stable elliptic orbit.`,
      );
    }
  }
  if (input.id === "nSubsamples" && !Number.isInteger(value)) {
    return createError((label) => `${label} must be a whole number.`);
  }
  return rangeError(input, value, overrideRanges, createError);
}

function compatibilityErrors(
  form: HTMLFormElement,
  candidateParams?: BrowserScenarioDraft,
): ParamValidationError[] {
  const errors: ParamValidationError[] = [];
  const input = (id: string) => form.elements.namedItem(id) as HTMLInputElement | null;
  const number = (id: string) => input(id)?.valueAsNumber;
  const checked = (id: string) => Boolean(input(id)?.checked);
  const addOuterError = (enabledId: string, innerId: string, outerId: string, body: string) => {
    // A disabled field is not applied (e.g. rings of a switched-off moon), so it cannot block Apply.
    if (!checked(enabledId) || input(outerId)?.disabled) return;
    const inner = number(innerId);
    const outer = number(outerId);
    if (Number.isFinite(inner) && Number.isFinite(outer) && (outer as number) <= (inner as number)) {
      errors.push({
        fieldId: outerId,
        label: `${body} ring outer radius`,
        message: `${body} ring outer radius must be greater than its inner radius.`,
      });
    }
  };
  addOuterError("planetRingsEnabled", "planetRingInner", "planetRingOuter", "Planet");
  addOuterError("moonRingsEnabled", "moonRingInner", "moonRingOuter", "Moon");

  errors.push(...limbDarkeningSumErrors(form));

  const cadence = number("cadenceSec");
  if (checked("smearEnabled") && Number.isFinite(cadence) && (cadence as number) <= 0) {
    // A zero cadence switches smearing off (smearingDisabled), so the ticked box would do nothing.
    errors.push({
      fieldId: "cadenceSec",
      label: "Measurement cadence",
      message: "Measurement cadence must be greater than 0 while exposure smearing is on.",
    });
  }

  const gridRes = number("gridRes");
  const nSubsamples = number("nSubsamples");
  if (
    checked("smearEnabled") &&
    Number.isFinite(gridRes) &&
    Number.isFinite(nSubsamples) &&
    (nSubsamples as number) >
      (candidateParams
        ? maxSmearingSubsamplesForParams(candidateParams)
        : maxSmearingSubsamplesForGrid(gridRes))
  ) {
    const maxSubsamples = candidateParams
      ? maxSmearingSubsamplesForParams(candidateParams)
      : maxSmearingSubsamplesForGrid(gridRes);
    errors.push({
      fieldId: "nSubsamples",
      label: "Measurement sub-samples",
      message: `Measurement sub-samples must be no more than ${maxSubsamples} at grid resolution ${gridRes}${
        maxSubsamples < maxSmearingSubsamplesForGrid(gridRes) ? " with the wavelengths and spots in use" : ""
      } to keep the live simulation responsive.`,
    });
  }

  const uiMode = (document.getElementById("uiModeSelect") as HTMLSelectElement | null)?.value;
  if (uiMode === "expert") {
    const x = number("observerX");
    const y = number("observerY");
    const z = number("observerZ");
    if (x === 0 && y === 0 && z === 0) {
      errors.push({
        fieldId: "observerX",
        label: "Observer direction",
        message: "Observer direction must contain at least one non-zero component.",
      });
    }
  }
  return errors;
}

/** u1 + u2 > 1 makes the limb darker than black (the engines clamp it at 0); an unedited loaded pair stays valid. */
function limbDarkeningSumErrors(form: HTMLFormElement): ParamValidationError[] {
  const input = (id: string) => form.elements.namedItem(id) as HTMLInputElement | null;
  const u1 = input("ldU1");
  const u2 = input("ldU2");
  if (!input("ldEnabled")?.checked || !u1 || !u2 || u2.disabled) return [];
  const sum = u1.valueAsNumber + u2.valueAsNumber;
  const unedited = isUneditedLoadedValue(u1, u1.valueAsNumber) && isUneditedLoadedValue(u2, u2.valueAsNumber);
  if (!(sum > 1) || unedited) return [];
  return [
    {
      fieldId: "ldU2",
      label: "Limb darkening u2",
      message: "Limb darkening u1 + u2 must be at most 1, otherwise the limb would be darker than black.",
    },
  ];
}

function overrideRangesEnabled(form: HTMLFormElement | null): boolean {
  return Boolean((form?.elements.namedItem("overrideMode") as HTMLInputElement | null)?.checked);
}

function validateParamForm(
  form: HTMLFormElement,
  candidateParams?: BrowserScenarioDraft,
): ParamValidationError[] {
  const overrideRanges = overrideRangesEnabled(form);
  const errors = Array.from(form.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    .filter((input) => !input.disabled)
    .flatMap((input) => {
      const error = inputError(input, overrideRanges);
      return error ? [error] : [];
    });
  return [...errors, ...freeTextErrors(form, overrideRanges), ...compatibilityErrors(form, candidateParams)];
}

export function readValidatedUIIntoParams(
  current: BrowserScenarioDraft,
  refs: UiRefs,
  scenarioDefaults: BrowserScenarioDraft,
  form: HTMLFormElement,
): ParamReadResult {
  const params = readUIIntoParams(current, refs, scenarioDefaults);
  const errors = validateParamForm(form, params);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, params };
}

export function clearParamValidationUi(form: HTMLFormElement, summary: HTMLElement | null): void {
  for (const input of form.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]')) {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  for (const error of form.querySelectorAll(".field-error")) error.remove();
  if (summary) {
    summary.replaceChildren();
    summary.hidden = true;
  }
}

function clearFieldError(input: HTMLInputElement): void {
  const errorId = `${input.id}-error`;
  if (input.getAttribute("aria-describedby") === errorId) {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  input.ownerDocument.getElementById(errorId)?.remove();
}

function showFieldError(input: HTMLInputElement, error: ParamValidationError): void {
  const errorId = `${error.fieldId}-error`;
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", errorId);
  const message = document.createElement("span");
  message.id = errorId;
  message.className = "field-error";
  message.textContent = error.message;
  input.insertAdjacentElement("afterend", message);
}

/**
 * Validates one committed numeric field and shows or clears its inline error.
 * The typed value is never rewritten, so invalid input stays available for correction.
 */
export function renderParamFieldValidation(input: HTMLInputElement): void {
  clearFieldError(input);
  if (input.disabled || !input.id) return;
  const error = inputError(input, overrideRangesEnabled(input.form));
  if (error) showFieldError(input, error);
}

function renderErrorSummary(summary: HTMLElement, errors: ParamValidationError[]): void {
  const heading = document.createElement("strong");
  heading.textContent = `${errors.length} parameter ${errors.length === 1 ? "error" : "errors"} must be fixed:`;
  const list = document.createElement("ul");
  for (const error of errors) {
    const item = document.createElement("li");
    item.textContent = error.message;
    list.appendChild(item);
  }
  summary.append(heading, list);
  summary.hidden = false;
  summary.focus();
}

export function renderParamValidationErrors(
  form: HTMLFormElement,
  errors: ParamValidationError[],
  summary: HTMLElement | null,
): void {
  clearParamValidationUi(form, summary);
  const shown = new Set<string>();
  for (const error of errors) {
    const input = form.elements.namedItem(error.fieldId);
    // One inline message per field keeps its element id unique; the summary lists every error.
    if (!(input instanceof HTMLInputElement) || shown.has(error.fieldId)) continue;
    shown.add(error.fieldId);
    showFieldError(input, error);
  }
  if (summary) renderErrorSummary(summary, errors);
  const first = form.elements.namedItem(errors[0]?.fieldId ?? "");
  if (first instanceof HTMLInputElement) {
    // A field inside a closed section cannot take the focus.
    for (let el = first.closest("details"); el; el = el.parentElement?.closest("details") ?? null)
      el.open = true;
    first.focus();
    first.scrollIntoView?.({ block: "center", inline: "nearest" });
  }
}
