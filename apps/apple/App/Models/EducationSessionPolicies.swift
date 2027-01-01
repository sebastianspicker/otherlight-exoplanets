// Defines pure scenario, guided-learning, workspace, and history projections for EducationSession.
import Foundation
import TransitCore
import TransitEducation
import TransitVisualization

/// Provides the supported scenario choices and their stable lookup behavior.
enum EducationScenarioPolicy {
  /// Returns the built-in and bundled scenarios displayed by the education picker.
  static func options() -> [(id: String, title: String)] {
    [
      (ScenarioCatalog.default.identifier, "Default system"),
      (ScenarioCatalog.keplerPlanetOnly.identifier, "Kepler planet only"),
      (ScenarioCatalog.limbDarkeningVariation.identifier, "Limb-darkening variation"),
      (ScenarioCatalog.detachedBinaryLab.identifier, "Detached binary lab"),
      (ScenarioCatalog.exomoonLab.identifier, "Exomoon lab"),
    ] + BundledRealSystems.labels.map { ($0.0, $0.1) }
  }

  /// Resolves a persisted scenario identifier into its education scenario model.
  static func scenario(id: String) -> EducationScenarioV4? {
    switch id {
    case ScenarioCatalog.default.identifier: ScenarioCatalog.default
    case ScenarioCatalog.keplerPlanetOnly.identifier: ScenarioCatalog.keplerPlanetOnly
    case ScenarioCatalog.limbDarkeningVariation.identifier: ScenarioCatalog.limbDarkeningVariation
    case ScenarioCatalog.detachedBinaryLab.identifier: ScenarioCatalog.detachedBinaryLab
    case ScenarioCatalog.exomoonLab.identifier: ScenarioCatalog.exomoonLab
    default: try? BundledRealSystems.scenario(id: id)
    }
  }
}

/// The answers and progress that opening another workspace would replace.
struct LearnerAnswers: Equatable {
  var responses: [String: GuidedLabResponse] = [:]
  var hypothesis: BinaryLabWorkspace.Hypothesis?
  var passedStepIDs: [String] = []
}

/// Formats accepted numeric drafts for stable editing and workspace round trips.
enum EducationDraftPolicy {
  /// Keeps all editable native V4 values as text or toggles until the learner applies a valid draft.
  struct Values: Equatable {
    let planet: String
    let moon: String
    let moonOrbit: String
    let phase: String
    let gridResolution: String
    let limbDarkeningU1: String
    let limbDarkeningU2: String
    let planetPhase: PhaseValues
    let moonPhase: PhaseValues
  }

  /// Holds one portable phase curve's editable values without exposing unsupported V4 modules.
  struct PhaseValues: Equatable {
    let enabled: Bool
    let reflectedAmplitude: String
    let thermalAmplitude: String
    let constantFlux: String
    let reflectedOffsetRadians: String
    let thermalOffsetRadians: String
    let reflectedModel: PhaseCurve.ReflectedModel
    let thermalModel: PhaseCurve.ThermalModel
  }

  /// Formats all editable draft values from one accepted scenario.
  static func values(for scenario: EducationScenarioV4) -> Values {
    let editableStar = scenario.detachedBinary?.primary.star ?? scenario.star
    return .init(
      planet: kilometres(scenario.planet.radiusMetres),
      moon: kilometres(scenario.moon?.radiusMetres ?? 0),
      moonOrbit: kilometres(scenario.moon?.orbit.semiMajorAxisMetres ?? 0),
      phase: text(scenario.moon?.orbit.meanAnomalyAtEpochRadians ?? 0),
      gridResolution: scenario.gridResolution.map(text) ?? "",
      limbDarkeningU1: text(editableStar.limbDarkeningU1),
      limbDarkeningU2: text(editableStar.limbDarkeningU2),
      planetPhase: phaseValues(for: scenario.planetPhase),
      moonPhase: phaseValues(for: scenario.moonPhase))
  }

  /// Projects optional V4 phase curves into stable editable defaults without inventing an active curve.
  private static func phaseValues(for curve: PhaseCurve?) -> PhaseValues {
    .init(
      enabled: curve?.enabled ?? false, reflectedAmplitude: text(curve?.reflectedAmplitude ?? 0),
      thermalAmplitude: text(curve?.thermalAmplitude ?? 0),
      constantFlux: text(curve?.constantFlux ?? 0),
      reflectedOffsetRadians: text(curve?.reflectedOffsetRadians ?? 0),
      thermalOffsetRadians: text(curve?.thermalOffsetRadians ?? 0),
      reflectedModel: curve?.reflectedModel ?? .lambert,
      thermalModel: curve?.thermalModel ?? .constant)
  }

  /// Formats a length in metres as the kilometres that the learner reads and enters.
  static func kilometres(_ metres: Double) -> String { text(metres / 1_000) }

  /// Places a rejected value at the field that caused it, worded in that field's unit; nil for a
  /// value that has no field.
  static func fieldError(for issue: ValidationIssue)
    -> (field: EducationSession.DraftField, message: String)?
  {
    switch issue {
    case .nonFinite(let name):
      issueFields[name].map { ($0, "Enter a finite number.") }
    case .nonPositive(let name):
      issueFields[name].map {
        let isLength = [.planetRadius, .moonRadius, .moonOrbit].contains($0)
        return ($0, isLength ? "Enter a value above 0 km." : "Enter a value above 0.")
      }
    case .outOfRange(let name, _):
      issueFields[name].map {
        let isLimbDarkening = [.limbDarkeningU1, .limbDarkeningU2].contains($0)
        return (
          $0,
          isLimbDarkening
            ? "This star has no limb-darkening law; enter 0." : "Enter a value of 0 or more."
        )
      }
    case .invalidIdentifier: nil
    }
  }

  /// Maps the model's field names to the editable fields.
  private static let issueFields: [String: EducationSession.DraftField] = [
    "planet.radiusMetres": .planetRadius, "moon.radiusMetres": .moonRadius,
    "moon.orbit.semiMajorAxisMetres": .moonOrbit, "moon.orbit.periodSeconds": .moonOrbit,
    "moon.orbit.meanAnomalyAtEpochRadians": .moonPhase, "gridResolution": .gridResolution,
    "star.limbDarkeningU1": .limbDarkeningU1, "star.limbDarkeningU2": .limbDarkeningU2,
    "photometry.phaseCurve.reflectedAmplitude": .planetPhaseReflectedAmplitude,
    "photometry.phaseCurve.thermalAmplitude": .planetPhaseThermalAmplitude,
    "photometry.phaseCurve.constantFlux": .planetPhaseConstantFlux,
    "photometry.phaseCurve.reflectedOffsetRadians": .planetPhaseReflectedOffset,
    "photometry.phaseCurve.thermalOffsetRadians": .planetPhaseThermalOffset,
    "photometry.moonPhaseCurve.reflectedAmplitude": .moonPhaseReflectedAmplitude,
    "photometry.moonPhaseCurve.thermalAmplitude": .moonPhaseThermalAmplitude,
    "photometry.moonPhaseCurve.constantFlux": .moonPhaseConstantFlux,
    "photometry.moonPhaseCurve.reflectedOffsetRadians": .moonPhaseReflectedOffset,
    "photometry.moonPhaseCurve.thermalOffsetRadians": .moonPhaseThermalOffset,
  ]

  /// Formats a numeric draft without locale-dependent grouping or precision loss: the shortest
  /// text that parses back to the same Double, so an unedited Apply keeps the accepted scenario.
  static func text(_ value: Double) -> String {
    let shortest = value.description
    return shortest.hasSuffix(".0") ? String(shortest.dropLast(2)) : shortest
  }

  /// Parses a finite draft number without attaching UI-specific validation state.
  static func finiteNumber(from text: String) -> Double? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let value = Double(trimmed), value.isFinite else { return nil }
    return value
  }
}

/// Projects guided-learning state into durable session and completion identifiers.
enum GuidedLearningProjection {
  /// Evaluates the selected lesson against an accepted simulation step when one is available.
  static func lessonReport(
    lessonID: String, frame: PresentationFrame?, scenario: EducationScenarioV4
  ) -> LessonReport? {
    frame.map {
      LessonEvaluator.report(for: lessonID, step: $0.currentStep, scenario: scenario)
    }
  }

  /// Clamps restored navigation state to the selected lesson's available phases.
  static func phaseIndex(_ preservedIndex: Int?, phases: [GuidedLabPhase]) -> Int {
    min(max(preservedIndex ?? 0, 0), max(phases.count - 1, 0))
  }

  /// Returns the selected phase when the projected index remains valid.
  static func currentPhase(phases: [GuidedLabPhase], index: Int) -> GuidedLabPhase? {
    phases.indices.contains(index) ? phases[index] : nil
  }

  /// Returns the hint aligned with a selected lesson and app-owned hint level.
  static func hint(level: HintLevel) -> String {
    GuidedLearning.hint(for: hintLevel(for: level))
  }

  /// Requires a nonblank response for every prompt in a phase before advancement.
  static func isPhaseReady(
    _ phase: GuidedLabPhase?, responses: [String: GuidedLabResponse]
  ) -> Bool {
    guard let phase, !phase.prompts.isEmpty else { return true }
    return phase.prompts.allSatisfy {
      !(GuidedLearning.response(for: $0.responseKey, in: responses)?.primary ?? "")
        .trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
  }

  /// Requires every step of the lesson to be recorded as passed and a full response rubric.
  static func canComplete(
    lessonID: String, passedStepIDs: [String], rubric: GuidedRubricResult
  ) -> Bool {
    guard let steps = LessonCatalog.browserStepIDs[lessonID] else { return false }
    return Set(passedStepIDs).isSuperset(of: steps) && rubric.score == 1
  }
  /// Converts the app hint level into the education framework's hint level.
  static func hintLevel(for level: HintLevel) -> GuidedHintLevel {
    switch level {
    case .l1: .l1
    case .l2: .l2
    case .l3: .l3
    }
  }

  /// Returns the stable response key used for a lesson's comparison observation.
  static func comparisonResponseKey(lessonID: String) -> String { "\(lessonID).comparison" }

  /// Returns the stable completion identifier for one guided phase.
  static func phaseCompletionID(lessonID: String, phase: GuidedLabPhase) -> String {
    "\(lessonID)-\(phase.id)"
  }

  /// Merges persisted and newly completed lesson identifiers without duplicates.
  static func durablePassedStepIDs(_ preserved: [String]?, completed: Set<String>) -> [String] {
    var identifiers = preserved ?? []
    for identifier in completed.sorted() where !identifiers.contains(identifier) {
      identifiers.append(identifier)
    }
    return identifiers
  }

  /// Builds the education framework session projection from app-owned guided state.
  static func session(
    lessonID: String,
    phaseIndex: Int,
    phases: [GuidedLabPhase],
    passedStepIDs: [String],
    responses: [String: GuidedLabResponse],
    comparison: String
  ) -> GuidedLabSession {
    var promptResponses: [String: String] = [:]
    for prompt in phases.flatMap(\.prompts) {
      promptResponses[prompt.responseKey] =
        GuidedLearning.response(for: prompt.responseKey, in: responses)?.primary ?? ""
    }
    let passedPhases = Set(
      phases.compactMap { phase in
        passedStepIDs.contains(phaseCompletionID(lessonID: lessonID, phase: phase)) ? phase.id : nil
      })
    var session = GuidedLabSession(
      lessonID: lessonID, phaseIndex: phaseIndex,
      passedPhaseIDs: passedPhases, responses: promptResponses)
    let trimmedComparison = comparison.trimmingCharacters(in: .whitespacesAndNewlines)
    if !trimmedComparison.isEmpty {
      session.setComparison(
        .init(leftLabel: "Baseline", rightLabel: "Current", observation: trimmedComparison))
    }
    return session
  }
}

/// Builds the versioned workspace payload persisted by an education session.
enum EducationWorkspacePayloadPolicy {
  /// Converts accepted session state into a workspace document payload.
  static func make(
    section: WorkspaceSection,
    scenario: EducationScenarioV4,
    selectedScenarioID: String,
    selectedLessonID: String,
    interfaceTier: InterfaceTier,
    runtimeMode: NativeRuntimeMode,
    referenceSubsteps: Int,
    learningStepIndex: Int,
    learningPhaseIndex: Int,
    passedStepIDs: [String],
    lastScore: Double?,
    responses: [String: GuidedLabResponse],
    hintLevel: HintLevel,
    binaryLab: BinaryLabWorkspace?
  ) -> OtherlightWorkspacePayload {
    let guidedLab = GuidedLabWorkspace(
      learning: .init(
        lessonID: selectedLessonID,
        stepIndex: learningStepIndex,
        phaseIndex: learningPhaseIndex,
        passedStepIDs: passedStepIDs,
        lastScore: lastScore),
      responses: responses,
      hintLevel: hintLevel,
      binaryLab: binaryLab)
    return OtherlightWorkspacePayload(
      productContext: .init(
        profile: .education,
        mode: section == .simulation ? .simulation : .lab,
        ui: interfaceTier == .essential ? .essential : .advanced,
        source: BundledRealSystems.labels.contains(where: { $0.0 == selectedScenarioID })
          ? .real : .preset,
        scenario: selectedScenarioID,
        lab: scenario.mode == .detachedBinaryLab ? "binary-stars" : "transit-exomoon",
        lesson: selectedLessonID,
        runtime: runtimeMode == .reference ? .reference : .interactive),
      education: .init(
        scenario: BrowserV4Export.scenario(
          from: scenario, lessonID: selectedLessonID,
          runtime: .init(
            mode: runtimeMode == .reference ? .reference : .interactive,
            referenceSubsteps: referenceSubsteps)),
        guidedLab: guidedLab))
  }
}

/// Extracts durable transit timing events from an accepted presentation frame.
enum EducationHistoryPolicy {
  /// Counts all events retained in the bounded transit timing history.
  static func eventCount(in history: TransitEventHistory) -> Int {
    history.events.values.reduce(0) { $0 + $1.count }
  }

  /// Counts events for the diagnostic body selected by the workspace.
  static func eventCount(in history: TransitEventHistory, body: TransitBody) -> Int {
    history.events[body, default: []].count
  }

  /// Formats playback status without observing or mutating session state.
  static func playbackStatus(speed: PlaybackSpeed, updatesPerSecond: Double) -> String {
    guard updatesPerSecond > 0 else { return "Running · \(speed.title)" }
    return String(format: "Running · %@ · %.0f updates/s", speed.title, updatesPerSecond)
  }

  /// Converts a monotonic duration into seconds for playback and cadence calculations.
  static func seconds(_ duration: Duration) -> Double {
    let components = duration.components
    return Double(components.seconds) + Double(components.attoseconds) / 1e18
  }
  /// Converts diagnostic timing steps into body-specific transit events.
  static func events(from candidate: PresentationFrame) -> [TransitEvent] {
    candidate.series.timingDiagnosticSteps.flatMap { step in
      [
        step.transitTiming.planetTransitCenterSec.map {
          TransitEvent(body: .planet, centerSeconds: $0, observedFlux: step.flux, series: .raw)
        },
        step.transitTiming.moonTransitCenterSec.map {
          TransitEvent(
            body: .moon, centerSeconds: $0,
            observedFlux: candidate.series.moonEventFluxes[$0] ?? step.flux, series: .raw)
        },
      ].compactMap { $0 }
    }
  }
}
