/**
 * Reads photometry parameters from the UI.
 */
import type {
  AtmosphereTransmissionParams,
  BrightnessPatch,
  PhaseCurveParams,
  PhotometryParams,
  BrowserScenarioDraft,
  ThermalInertiaParams,
} from "../../../domain/model/types";
import { clamp } from "../../../domain/model/units";
import {
  MAX_SMEARING_SUBSAMPLES,
  MAX_TRANSIT_GRID_RES,
  MIN_TRANSIT_GRID_RES,
} from "../../../domain/model/transitComputeBudget";
import { HARD_INPUT_LIMITS, readCheckbox, readNumberInput, readSelect, sanitizeFinite } from "../inputs";
import type { UiRefs } from "../../shell/refs";
import {
  defaultPatchInputs,
  ensurePhotometry,
  isPatchSlotEnabled,
  parseNumberList,
  patchSlotToggles,
  type DefaultPatchInputs,
} from "./common";
import { readLimbDarkeningModelFromUI } from "./limbDarkening";
export { loadPhotometryIntoUI } from "./photometryLoad";

function readCirclePatchFromUI(r: UiRefs, defaults: DefaultPatchInputs): BrightnessPatch {
  return {
    shape: "circle",
    x: sanitizeFinite(readNumberInput(r.p1x, defaults.p1x), defaults.p1x),
    y: sanitizeFinite(readNumberInput(r.p1y, defaults.p1y), defaults.p1y),
    r: clamp(readNumberInput(r.p1r, defaults.p1r), ...HARD_INPUT_LIMITS.p1r),
    factor: clamp(readNumberInput(r.p1f, defaults.p1f), ...HARD_INPUT_LIMITS.p1f),
  };
}

function readEllipsePatchFromUI(r: UiRefs, defaults: DefaultPatchInputs): BrightnessPatch {
  return {
    shape: "ellipse",
    x: sanitizeFinite(readNumberInput(r.p2x, defaults.p2x), defaults.p2x),
    y: sanitizeFinite(readNumberInput(r.p2y, defaults.p2y), defaults.p2y),
    rx: clamp(readNumberInput(r.p2rx, defaults.p2rx), ...HARD_INPUT_LIMITS.p2rx),
    ry: clamp(readNumberInput(r.p2ry, defaults.p2ry), ...HARD_INPUT_LIMITS.p2ry),
    angle: sanitizeFinite(readNumberInput(r.p2angle, defaults.p2angle), defaults.p2angle),
    factor: clamp(readNumberInput(r.p2f, defaults.p2f), ...HARD_INPUT_LIMITS.p2f),
  };
}

// The form shows the first circle and the first ellipse. Only enabled slots are read, so a scenario
// with one patch does not gain the template's second one; patches without a slot stay as they are.
function buildPatchesFromUI(previous: BrightnessPatch[], r: UiRefs): BrightnessPatch[] {
  const defaults = defaultPatchInputs(clamp(readNumberInput(r.starR, 6.957e8), 1, 1e12));
  const slots = patchSlotToggles(r);
  const patches: Array<BrightnessPatch | undefined> = [...previous];
  const readSlot = (
    shape: BrightnessPatch["shape"],
    slot: HTMLInputElement | null,
    read: () => BrightnessPatch,
  ): void => {
    const index = previous.findIndex((patch) => patch.shape === shape);
    const next = isPatchSlotEnabled(slot) ? { ...previous[index], ...read() } : undefined;
    if (index >= 0) patches[index] = next;
    else if (next) patches.push(next);
  };
  readSlot("circle", slots.circle, () => readCirclePatchFromUI(r, defaults));
  readSlot("ellipse", slots.ellipse, () => readEllipsePatchFromUI(r, defaults));
  return patches.filter((patch): patch is BrightnessPatch => patch !== undefined);
}

type AtmosphereSpectralInputs = {
  lambdaNm?: number[];
  tauScale?: number[];
};

type PositiveLambdaSamples = {
  keepIdx: number[];
  lambdaNm: number[];
};

const EMPTY_PHASE_CURVE: PhaseCurveParams = {};
const EMPTY_THERMAL_INERTIA: ThermalInertiaParams = {};

function finiteOrDefault(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? (value as number) : fallback;
}

function valueOr<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

function positiveAtmosphereLambdaSamples(lambdaRaw: number[]): PositiveLambdaSamples {
  const keepIdx: number[] = [];
  const lambdaNm: number[] = [];
  for (let i = 0; i < lambdaRaw.length; i++) {
    const value = lambdaRaw[i];
    if (value > 0) {
      keepIdx.push(i);
      lambdaNm.push(value);
    }
  }
  return { keepIdx, lambdaNm };
}

function tauScaleForSpectralInputs(
  samples: PositiveLambdaSamples,
  lambdaRawLength: number,
  tauRaw: number[],
): number[] | undefined {
  const { keepIdx, lambdaNm } = samples;
  if (tauRaw.length === 0) return undefined;
  if (tauRaw.length === 1) return lambdaNm.map(() => finiteOrDefault(tauRaw[0], 1));
  if (tauRaw.length === lambdaRawLength) {
    return keepIdx.map((index) => finiteOrDefault(tauRaw[index], 1));
  }
  if (tauRaw.length === lambdaNm.length) {
    return tauRaw.map((value) => finiteOrDefault(value, 1));
  }
  return lambdaNm.map(() => 1);
}

function normalizeAtmosphereSpectralInputs(r: UiRefs): AtmosphereSpectralInputs {
  const lambdaRaw = parseNumberList(r.atmLambdaNm.value);
  const samples = positiveAtmosphereLambdaSamples(lambdaRaw);
  if (samples.lambdaNm.length === 0) return { lambdaNm: undefined, tauScale: undefined };

  const tauRaw = parseNumberList(r.atmTauScale.value).map((value) => Math.max(0, value));
  return {
    lambdaNm: samples.lambdaNm,
    tauScale: tauScaleForSpectralInputs(samples, lambdaRaw.length, tauRaw),
  };
}

export function readPhotometryFromUI(next: BrowserScenarioDraft, r: UiRefs): void {
  const ph = ensurePhotometry(next);
  readPhotometryBasics(ph, r);
  readLimbDarkeningFromUI(ph, r);
  readBrightnessPatchesFromUI(ph, r);
  readSpotEvolutionFromUI(ph, r);
  readPlanetPhaseFromUI(ph, r);
  readForwardScatteringFromUI(ph, r);
  readAtmosphereTransmissionFromUI(ph, r);
  readMoonPhaseFromUI(next, ph, r);
  readSmearingFromUI(ph, r);
  readStellarVariabilityFromUI(ph, r);
  readDayNightFromUI(ph, r);
}

function readPhotometryBasics(ph: PhotometryParams, r: UiRefs): void {
  ph.gridRes = Math.floor(
    clamp(readNumberInput(r.gridRes, valueOr(ph.gridRes, 220)), MIN_TRANSIT_GRID_RES, MAX_TRANSIT_GRID_RES),
  );
}

function readLimbDarkeningFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.ldEnabled)) {
    delete ph.limbDarkeningModel;
    return;
  }
  ph.limbDarkeningModel = readLimbDarkeningModelFromUI(valueOr(ph.limbDarkeningModel, {}), r);
}

function readBrightnessPatchesFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (readCheckbox(r.patchesEnabled)) {
    ph.brightnessPatches = buildPatchesFromUI(ph.brightnessPatches ?? [], r);
    return;
  }
  delete ph.brightnessPatches;
}

function readSpotEvolutionFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.spotEvolutionEnabled)) {
    delete ph.spotEvolution;
    return;
  }

  const prev = valueOr(ph.spotEvolution, {});
  ph.spotEvolution = {
    enabled: true,
    rotationPeriodSec: clamp(
      readNumberInput(r.spotRotationPeriod, valueOr(prev.rotationPeriodSec, 20000)),
      ...HARD_INPUT_LIMITS.spotRotationPeriod,
    ),
    coverage: clamp(sanitizeFinite(readNumberInput(r.spotCoverage, valueOr(prev.coverage, 1)), 1), 0, 1),
    lifetimeSec: clamp(
      readNumberInput(r.spotLifetime, valueOr(prev.lifetimeSec, 0)),
      ...HARD_INPUT_LIMITS.spotLifetime,
    ),
    driftRateRadPerSec: sanitizeFinite(
      readNumberInput(r.spotDriftRate, valueOr(prev.driftRateRadPerSec, 0)),
      0,
    ),
    tRef: valueOr(prev.tRef, 0),
    rotationPhase0: valueOr(prev.rotationPhase0, 0),
  };
}

function readPlanetPhaseFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.planetPhaseEnabled)) {
    // Kept while off: the block holds fields without an input, which the curve needs when it comes back.
    if (ph.phaseCurve) ph.phaseCurve = { ...ph.phaseCurve, enabled: false };
    return;
  }

  const prev = valueOr(ph.phaseCurve, EMPTY_PHASE_CURVE);
  const lambertian = readCheckbox(r.planetLambertian);
  // Spread first: fields without an input (thermalModel, clamp, ...) survive an Apply.
  ph.phaseCurve = {
    ...prev,
    reflModel: keptReflModel(prev, lambertian),
    enabled: true,
    reflAmp: clamp(
      readNumberInput(r.planetReflAmp, valueOr(prev.reflAmp, 0)),
      ...HARD_INPUT_LIMITS.planetReflAmp,
    ),
    thermAmp: clamp(
      readNumberInput(r.planetThermAmp, valueOr(prev.thermAmp, 0)),
      ...HARD_INPUT_LIMITS.planetThermAmp,
    ),
    reflOffset: sanitizeFinite(readNumberInput(r.planetReflOffset, valueOr(prev.reflOffset, 0)), 0),
    thermOffset: sanitizeFinite(readNumberInput(r.planetThermOffset, valueOr(prev.thermOffset, 0)), 0),
    lambertian,
    constant: clamp(
      readNumberInput(r.planetConstant, valueOr(prev.constant, 0)),
      ...HARD_INPUT_LIMITS.planetConstant,
    ),
    physicalScaling: prev.physicalScaling,
    thermalInertia: readPlanetThermalInertiaFromUI(prev, r),
  };
}

/** reflModel overrides the lambertian flag, so it is kept only while the checkbox still matches the load. */
function keptReflModel(prev: PhaseCurveParams, lambertian: boolean): PhaseCurveParams["reflModel"] {
  return lambertian === valueOr(prev.lambertian, true) ? prev.reflModel : undefined;
}

function readPlanetThermalInertiaFromUI(prev: PhaseCurveParams, r: UiRefs): ThermalInertiaParams | undefined {
  if (!readCheckbox(r.planetThermalInertiaEnabled)) return undefined;
  return readThermalInertiaFromUI(valueOr(prev.thermalInertia, EMPTY_THERMAL_INERTIA), {
    albedo: r.planetAlbedo,
    emissivity: r.planetEmissivity,
    timescale: r.planetThermalTimescale,
    redistribution: r.planetRedistribution,
  });
}

function readMoonThermalInertiaFromUI(prev: PhaseCurveParams, r: UiRefs): ThermalInertiaParams | undefined {
  if (!readCheckbox(r.moonThermalInertiaEnabled)) return undefined;
  return readThermalInertiaFromUI(valueOr(prev.thermalInertia, EMPTY_THERMAL_INERTIA), {
    albedo: r.moonAlbedo,
    emissivity: r.moonEmissivity,
    timescale: r.moonThermalTimescale,
    redistribution: r.moonRedistribution,
  });
}

function readThermalInertiaFromUI(
  prev: ThermalInertiaParams,
  refs: {
    albedo: HTMLInputElement;
    emissivity: HTMLInputElement;
    timescale: HTMLInputElement;
    redistribution: HTMLInputElement;
  },
): ThermalInertiaParams {
  return {
    enabled: true,
    albedo: clamp(sanitizeFinite(readNumberInput(refs.albedo, valueOr(prev.albedo, 0)), 0), 0, 1),
    emissivity: clamp(sanitizeFinite(readNumberInput(refs.emissivity, valueOr(prev.emissivity, 1)), 1), 0, 1),
    thermalTimescaleSec: clamp(
      readNumberInput(refs.timescale, valueOr(prev.thermalTimescaleSec, 0)),
      ...HARD_INPUT_LIMITS.planetThermalTimescale, // moon shares the same bound
    ),
    redistribution: clamp(
      sanitizeFinite(readNumberInput(refs.redistribution, valueOr(prev.redistribution, 0)), 0),
      0,
      1,
    ),
  };
}

function readForwardScatteringFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.fsEnabled)) {
    delete ph.forwardScattering;
    return;
  }

  const prev = valueOr(ph.forwardScattering, {});
  ph.forwardScattering = {
    ...prev,
    enabled: true,
    amp: clamp(readNumberInput(r.fsAmp, valueOr(prev.amp, 0)), ...HARD_INPUT_LIMITS.fsAmp),
    g: clamp(sanitizeFinite(readNumberInput(r.fsG, valueOr(prev.g, 0.8)), 0.8), -0.999, 0.999),
    sigmaPhase: clamp(
      readNumberInput(r.fsSigma, valueOr(prev.sigmaPhase, 0.12)),
      ...HARD_INPUT_LIMITS.fsSigma,
    ),
    phaseOffset: sanitizeFinite(readNumberInput(r.fsOffset, valueOr(prev.phaseOffset, 0)), 0),
    gateWhenBehindStar: readCheckbox(r.fsGateBehind),
    clampNonNegative: valueOr(prev.clampNonNegative, true),
  };
}

function readAtmosphereTransmissionFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.atmEnabled)) {
    delete ph.atmosphereTransmission;
    return;
  }

  const prev = valueOr(ph.atmosphereTransmission, {});
  const { lambdaNm, tauScale } = normalizeAtmosphereSpectralInputs(r);
  ph.atmosphereTransmission = {
    ...prev,
    enabled: true,
    target: valueOr(prev.target, "planet"),
    kind: readSelect(r.atmKind, "hard") as AtmosphereTransmissionParams["kind"],
    // An unedited base radius has already followed the planet's radius.
    r0:
      prev.r0 !== undefined && r.atmR0.value === r.atmR0.dataset.loadedValue
        ? prev.r0
        : clamp(readNumberInput(r.atmR0, valueOr(prev.r0, 0)), ...HARD_INPUT_LIMITS.atmR0),
    H: clamp(readNumberInput(r.atmH, valueOr(prev.H, 0)), ...HARD_INPUT_LIMITS.atmH),
    tau0: clamp(readNumberInput(r.atmTau0, valueOr(prev.tau0, 0)), ...HARD_INPUT_LIMITS.atmTau0),
    lambdaNm,
    tauScale,
  };
}

function readMoonPhaseFromUI(next: BrowserScenarioDraft, ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.moonPhaseEnabled) || !next.moon) {
    if (ph.moonPhaseCurve) ph.moonPhaseCurve = { ...ph.moonPhaseCurve, enabled: false };
    return;
  }

  const prev = valueOr(ph.moonPhaseCurve, EMPTY_PHASE_CURVE);
  const lambertian = readCheckbox(r.moonLambertian);
  ph.moonPhaseCurve = {
    ...prev,
    reflModel: keptReflModel(prev, lambertian),
    enabled: true,
    reflAmp: clamp(
      readNumberInput(r.moonReflAmp, valueOr(prev.reflAmp, 0)),
      ...HARD_INPUT_LIMITS.moonReflAmp,
    ),
    thermAmp: clamp(
      readNumberInput(r.moonThermAmp, valueOr(prev.thermAmp, 0)),
      ...HARD_INPUT_LIMITS.moonThermAmp,
    ),
    reflOffset: valueOr(prev.reflOffset, 0),
    thermOffset: valueOr(prev.thermOffset, 0),
    lambertian,
    physicalScaling: prev.physicalScaling,
    thermalInertia: readMoonThermalInertiaFromUI(prev, r),
  };
}

function readSmearingFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.smearEnabled)) {
    ph.cadenceSec = 0;
    ph.nSubsamples = 1;
    return;
  }
  ph.cadenceSec = clamp(
    readNumberInput(r.cadenceSec, valueOr(ph.cadenceSec, 60)),
    ...HARD_INPUT_LIMITS.cadenceSec,
  );
  ph.nSubsamples = Math.floor(
    clamp(readNumberInput(r.nSubsamples, valueOr(ph.nSubsamples, 9)), 1, MAX_SMEARING_SUBSAMPLES),
  );
}

function readStellarVariabilityFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.varEnabled)) {
    delete ph.stellarVariability;
    return;
  }

  const prev = valueOr(ph.stellarVariability, {});
  ph.stellarVariability = {
    ...prev,
    enabled: true,
    beamingAmp: sanitizeFinite(readNumberInput(r.beamingAmp, valueOr(prev.beamingAmp, 0)), 0),
    ellipsoidalAmp: sanitizeFinite(readNumberInput(r.ellipsoidalAmp, valueOr(prev.ellipsoidalAmp, 0)), 0),
    beamingOffset: sanitizeFinite(readNumberInput(r.beamingOffset, valueOr(prev.beamingOffset, 0)), 0),
    ellipsoidalOffset: sanitizeFinite(
      readNumberInput(r.ellipsoidalOffset, valueOr(prev.ellipsoidalOffset, 0)),
      0,
    ),
    constant: clamp(
      readNumberInput(r.varConstant, valueOr(prev.constant, 0)),
      ...HARD_INPUT_LIMITS.varConstant,
    ),
  };
}

function readDayNightFromUI(ph: PhotometryParams, r: UiRefs): void {
  if (!readCheckbox(r.dnEnabled)) {
    delete ph.dayNightVisibility;
    return;
  }

  ph.dayNightVisibility = {
    enabled: true,
    clamp: readCheckbox(r.dnClamp),
    reflectedModel: readSelect(r.dnReflectedModel, "lambert") as "lambert" | "cosine",
    thermalModel: readSelect(r.dnThermalModel, "constant") as "constant" | "lambert" | "cosine",
  };
}
