// Implements recoverable draft editing for EducationSession.
import Foundation
import TransitCore
import TransitEducation

/// Provides validated draft editing and reset operations for an education session.
extension EducationSession {
  /// Validates draft text without replacing invalid input or accepted simulation state.
  func applyDraft() {
    if scenario.detachedBinary != nil {
      applyDetachedBinaryDraft()
      return
    }
    draftValidationErrors = [:]
    guard
      let planet = parseKilometres(
        draftPlanetRadiusKilometres, field: .planetRadius,
        accepted: scenario.planet.radiusMetres)
    else { return presentDraftErrors() }
    guard let gridResolution = parseGridResolution() else { return presentDraftErrors() }
    guard let limbDarkeningU1 = parseDraft(draftLimbDarkeningU1, field: .limbDarkeningU1),
      let limbDarkeningU2 = parseDraft(draftLimbDarkeningU2, field: .limbDarkeningU2)
    else { return presentDraftErrors() }
    let planetPhase = parsePhaseDraft(
      existing: scenario.planetPhase, enabled: draftPlanetPhaseEnabled,
      reflectedAmplitude: draftPlanetPhaseReflectedAmplitude,
      thermalAmplitude: draftPlanetPhaseThermalAmplitude,
      constantFlux: draftPlanetPhaseConstantFlux,
      reflectedOffsetRadians: draftPlanetPhaseReflectedOffsetRadians,
      thermalOffsetRadians: draftPlanetPhaseThermalOffsetRadians,
      reflectedModel: draftPlanetPhaseReflectedModel, thermalModel: draftPlanetPhaseThermalModel,
      fieldPrefix: .planetPhaseReflectedAmplitude)
    guard planetPhase.isValid else { return presentDraftErrors() }
    var candidate = scenario
    candidate.planet.radiusMetres = planet
    candidate.gridResolution = gridResolution
    candidate.star.limbDarkeningU1 = limbDarkeningU1
    candidate.star.limbDarkeningU2 = limbDarkeningU2
    candidate.planetPhase = planetPhase.curve
    guard applyMoonDraft(to: &candidate) else { return presentDraftErrors() }
    applyValidatedDraft(candidate)
  }

  /// Copies the moon's drafts into a candidate that has a moon; false when one of them is invalid.
  private func applyMoonDraft(to candidate: inout EducationScenarioV4) -> Bool {
    guard var moon = candidate.moon else { return true }
    guard
      let moonRadius = parseKilometres(
        draftMoonRadiusKilometres, field: .moonRadius, accepted: moon.radiusMetres),
      applyMoonOrbitDraft(to: &moon, planetMass: candidate.planet.massKilograms),
      let phase = parseDraft(draftMoonPhaseRadians, field: .moonPhase)
    else { return false }
    let moonPhase = parsePhaseDraft(
      existing: scenario.moonPhase, enabled: draftMoonPhaseEnabled,
      reflectedAmplitude: draftMoonPhaseReflectedAmplitude,
      thermalAmplitude: draftMoonPhaseThermalAmplitude, constantFlux: draftMoonPhaseConstantFlux,
      reflectedOffsetRadians: draftMoonPhaseReflectedOffsetRadians,
      thermalOffsetRadians: draftMoonPhaseThermalOffsetRadians,
      reflectedModel: draftMoonPhaseReflectedModel, thermalModel: draftMoonPhaseThermalModel,
      fieldPrefix: .moonPhaseReflectedAmplitude)
    guard moonPhase.isValid else { return false }
    moon.radiusMetres = moonRadius
    moon.orbit.meanAnomalyAtEpochRadians = phase
    candidate.moon = moon
    candidate.moonPhase = moonPhase.curve
    return true
  }

  /// A new orbit size also changes the period by Kepler's third law; the mean anomaly at epoch
  /// stays. An untouched size keeps the accepted period.
  private func applyMoonOrbitDraft(to moon: inout Moon, planetMass: Double) -> Bool {
    guard
      let axis = parseKilometres(
        draftMoonOrbitKilometres, field: .moonOrbit, accepted: moon.orbit.semiMajorAxisMetres)
    else { return false }
    guard axis != moon.orbit.semiMajorAxisMetres else { return true }
    let mass = planetMass + moon.massKilograms
    guard mass > 0 else {
      draftValidationErrors[.moonOrbit] = "The planet and moon need a mass to set the period."
      return false
    }
    moon.orbit.semiMajorAxisMetres = axis
    moon.orbit.periodSeconds = ScenarioCatalog.keplerPeriod(axis, totalMass: mass)
    return true
  }

  /// Reads a kilometre draft in metres; an untouched draft keeps the accepted value exactly.
  private func parseKilometres(_ text: String, field: DraftField, accepted: Double) -> Double? {
    if text == EducationDraftPolicy.kilometres(accepted) { return accepted }
    return parseDraft(text, field: field).map { $0 * 1_000 }
  }

  /// Restores editable draft text from the accepted scenario and clears field errors.
  func resetDraft() {
    applyDraftValues(EducationDraftPolicy.values(for: scenario))
    appliedDraft = draftValues
    draftValidationErrors = [:]
    displayState = frame == nil ? .empty : .ready
  }

  /// Reports whether any field holds an edit that was not applied.
  var hasUnappliedDrafts: Bool { draftValues != appliedDraft }

  /// The editable text, toggles and models as they stand.
  private var draftValues: EducationDraftPolicy.Values {
    .init(
      planet: draftPlanetRadiusKilometres, moon: draftMoonRadiusKilometres,
      moonOrbit: draftMoonOrbitKilometres, phase: draftMoonPhaseRadians,
      gridResolution: draftGridResolution, limbDarkeningU1: draftLimbDarkeningU1,
      limbDarkeningU2: draftLimbDarkeningU2,
      planetPhase: .init(
        enabled: draftPlanetPhaseEnabled,
        reflectedAmplitude: draftPlanetPhaseReflectedAmplitude,
        thermalAmplitude: draftPlanetPhaseThermalAmplitude,
        constantFlux: draftPlanetPhaseConstantFlux,
        reflectedOffsetRadians: draftPlanetPhaseReflectedOffsetRadians,
        thermalOffsetRadians: draftPlanetPhaseThermalOffsetRadians,
        reflectedModel: draftPlanetPhaseReflectedModel,
        thermalModel: draftPlanetPhaseThermalModel),
      moonPhase: .init(
        enabled: draftMoonPhaseEnabled, reflectedAmplitude: draftMoonPhaseReflectedAmplitude,
        thermalAmplitude: draftMoonPhaseThermalAmplitude,
        constantFlux: draftMoonPhaseConstantFlux,
        reflectedOffsetRadians: draftMoonPhaseReflectedOffsetRadians,
        thermalOffsetRadians: draftMoonPhaseThermalOffsetRadians,
        reflectedModel: draftMoonPhaseReflectedModel, thermalModel: draftMoonPhaseThermalModel))
  }

  /// Assigns every editable draft value from an accepted scenario during a deliberate reset.
  private func applyDraftValues(_ draft: EducationDraftPolicy.Values) {
    applySystemDraftValues(draft)
    applyPlanetPhaseDraftValues(draft.planetPhase)
    applyMoonPhaseDraftValues(draft.moonPhase)
  }

  /// Copies the accepted system-level values into editable draft fields.
  private func applySystemDraftValues(_ draft: EducationDraftPolicy.Values) {
    draftPlanetRadiusKilometres = draft.planet
    draftMoonRadiusKilometres = draft.moon
    draftMoonOrbitKilometres = draft.moonOrbit
    draftMoonPhaseRadians = draft.phase
    draftGridResolution = draft.gridResolution
    draftLimbDarkeningU1 = draft.limbDarkeningU1
    draftLimbDarkeningU2 = draft.limbDarkeningU2
  }

  /// Copies accepted planet phase values into editable draft fields.
  private func applyPlanetPhaseDraftValues(_ draft: EducationDraftPolicy.PhaseValues) {
    draftPlanetPhaseEnabled = draft.enabled
    draftPlanetPhaseReflectedAmplitude = draft.reflectedAmplitude
    draftPlanetPhaseThermalAmplitude = draft.thermalAmplitude
    draftPlanetPhaseConstantFlux = draft.constantFlux
    draftPlanetPhaseReflectedOffsetRadians = draft.reflectedOffsetRadians
    draftPlanetPhaseThermalOffsetRadians = draft.thermalOffsetRadians
    draftPlanetPhaseReflectedModel = draft.reflectedModel
    draftPlanetPhaseThermalModel = draft.thermalModel
  }

  /// Copies accepted moon phase values into editable draft fields.
  private func applyMoonPhaseDraftValues(_ draft: EducationDraftPolicy.PhaseValues) {
    draftMoonPhaseEnabled = draft.enabled
    draftMoonPhaseReflectedAmplitude = draft.reflectedAmplitude
    draftMoonPhaseThermalAmplitude = draft.thermalAmplitude
    draftMoonPhaseConstantFlux = draft.constantFlux
    draftMoonPhaseReflectedOffsetRadians = draft.reflectedOffsetRadians
    draftMoonPhaseThermalOffsetRadians = draft.thermalOffsetRadians
    draftMoonPhaseReflectedModel = draft.reflectedModel
    draftMoonPhaseThermalModel = draft.thermalModel
  }

  /// Applies only the supported primary-star photometry controls once the binary-lab gate unlocks.
  private func applyDetachedBinaryDraft() {
    guard !isParameterEditingLocked else {
      calculationStatus = "Choose a binary-lab hypothesis before editing parameters."
      return
    }
    draftValidationErrors = [:]
    guard let gridResolution = parseGridResolution(),
      let limbDarkeningU1 = parseDraft(draftLimbDarkeningU1, field: .limbDarkeningU1),
      let limbDarkeningU2 = parseDraft(draftLimbDarkeningU2, field: .limbDarkeningU2),
      var binary = scenario.detachedBinary
    else { return presentDraftErrors() }
    var candidate = scenario
    binary.primary.star.limbDarkeningU1 = limbDarkeningU1
    binary.primary.star.limbDarkeningU2 = limbDarkeningU2
    // The Browser V4 binary has one law for both stars; export writes only the primary's.
    binary.secondary.star.limbDarkeningU1 = limbDarkeningU1
    binary.secondary.star.limbDarkeningU2 = limbDarkeningU2
    candidate.star = binary.primary.star
    candidate.detachedBinary = binary
    candidate.gridResolution = gridResolution
    applyValidatedDraft(candidate)
  }

  /// Validates a fully parsed candidate before it replaces accepted state.
  private func applyValidatedDraft(_ candidate: EducationScenarioV4) {
    let issues = SimulationEngine.validate(candidate)
    guard issues.isEmpty else { return presentIssues(issues) }
    if scenario != candidate { resetHistories() }
    scenario = candidate
    appliedDraft = draftValues
    requestCalculation(refreshSeries: true)
  }

  /// Shows each rejected value at its field; a value without a field is only named as a whole.
  private func presentIssues(_ issues: [ValidationIssue]) {
    for issue in issues {
      guard let error = EducationDraftPolicy.fieldError(for: issue),
        draftValidationErrors[error.field] == nil
      else { continue }
      draftValidationErrors[error.field] = error.message
    }
    guard draftValidationErrors.isEmpty else { return presentDraftErrors() }
    displayState = .error(ValidationError(issues).localizedDescription)
    calculationStatus = "Parameters need attention"
  }

  /// Parses finite user text while attaching a field-specific recovery error on failure.
  private func parseDraft(_ text: String, field: DraftField) -> Double? {
    guard let value = EducationDraftPolicy.finiteNumber(from: text) else {
      draftValidationErrors[field] = "Enter a finite number."
      return nil
    }
    return value
  }

  /// Requires an integral disk resolution, or a blank draft for the Browser's default grid,
  /// while retaining malformed draft text for correction. An unchanged draft keeps the accepted
  /// value, which an imported workspace may hold outside the editable range.
  private func parseGridResolution() -> Double?? {
    if draftGridResolution.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      return .some(nil)
    }
    if draftGridResolution == EducationDraftPolicy.values(for: scenario).gridResolution {
      return .some(scenario.gridResolution)
    }
    guard let value = parseDraft(draftGridResolution, field: .gridResolution) else { return nil }
    guard value.rounded() == value, value >= 60, value <= 1_024 else {
      draftValidationErrors[.gridResolution] = "Enter a whole number from 60 to 1024."
      return nil
    }
    return value
  }

  /// Parses one phase curve without constructing a disabled curve that was absent from the scenario.
  private func parsePhaseDraft(
    existing: PhaseCurve?, enabled: Bool, reflectedAmplitude: String, thermalAmplitude: String,
    constantFlux: String, reflectedOffsetRadians: String, thermalOffsetRadians: String,
    reflectedModel: PhaseCurve.ReflectedModel, thermalModel: PhaseCurve.ThermalModel,
    fieldPrefix: DraftField
  ) -> (isValid: Bool, curve: PhaseCurve?) {
    guard let reflected = parseDraft(reflectedAmplitude, field: fieldPrefix),
      let thermal = parseDraft(
        thermalAmplitude,
        field: fieldPrefix == .planetPhaseReflectedAmplitude
          ? .planetPhaseThermalAmplitude : .moonPhaseThermalAmplitude),
      let constant = parseDraft(
        constantFlux,
        field: fieldPrefix == .planetPhaseReflectedAmplitude
          ? .planetPhaseConstantFlux : .moonPhaseConstantFlux),
      let reflectedOffset = parseDraft(
        reflectedOffsetRadians,
        field: fieldPrefix == .planetPhaseReflectedAmplitude
          ? .planetPhaseReflectedOffset : .moonPhaseReflectedOffset),
      let thermalOffset = parseDraft(
        thermalOffsetRadians,
        field: fieldPrefix == .planetPhaseReflectedAmplitude
          ? .planetPhaseThermalOffset : .moonPhaseThermalOffset)
    else { return (false, nil) }
    guard existing != nil || enabled else { return (true, nil) }
    return (
      true,
      .init(
        enabled: enabled, reflectedAmplitude: reflected, thermalAmplitude: thermal,
        // An imported curve may carry a lambertian flag that disagrees with its model; keep it until
        // the model is edited so an unedited Apply leaves the scenario unchanged.
        lambertian: existing.flatMap { $0.reflectedModel == reflectedModel ? $0.lambertian : nil }
          ?? (reflectedModel == .lambert),
        reflectedOffsetRadians: reflectedOffset,
        thermalOffsetRadians: thermalOffset, constantFlux: constant, reflectedModel: reflectedModel,
        thermalModel: thermalModel, clampsWeights: existing?.clampsWeights ?? true,
        usesPhysicalScaling: existing?.usesPhysicalScaling ?? false)
    )
  }

  /// Presents a non-destructive validation failure while retaining draft text and frame.
  private func presentDraftErrors() {
    displayState = .error("Correct the highlighted parameters before applying them.")
    calculationStatus = "Parameters need attention"
    // The Essential tier shows only the radii and the moon orbit (the binary inspector shows every field in any tier);
    // reveal the tier that holds a failing field.
    if interfaceTier == .essential, scenario.detachedBinary == nil,
      draftValidationErrors.keys.contains(where: {
        ![.planetRadius, .moonRadius, .moonOrbit].contains($0)
      })
    {
      interfaceTier = .advanced
    }
    // A disabled curve hides its fields, so switch it on to show the failing one.
    let failing = draftValidationErrors.keys
    if failing.contains(where: { $0.rawValue.hasPrefix("planetPhase") }) {
      draftPlanetPhaseEnabled = true
    }
    if failing.contains(where: { $0 != .moonPhase && $0.rawValue.hasPrefix("moonPhase") }) {
      draftMoonPhaseEnabled = true
    }
  }
}
