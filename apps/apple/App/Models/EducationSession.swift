// Owns observable education state; focused extensions implement drafts, workspace, and runtime work.
import Foundation
import OSLog
import Observation
import TransitCore
import TransitEducation
import TransitVisualization

/// Coordinates accepted simulation state, education progress, and playback for the workspace.
@MainActor @Observable
final class EducationSession {
  /// Names editable draft fields so validation errors remain attached to user input.
  enum DraftField: String, CaseIterable, Hashable {
    case planetRadius, moonRadius, moonOrbit, moonPhase, gridResolution, limbDarkeningU1,
      limbDarkeningU2
    case planetPhaseReflectedAmplitude, planetPhaseThermalAmplitude, planetPhaseConstantFlux
    case planetPhaseReflectedOffset, planetPhaseThermalOffset, moonPhaseReflectedAmplitude
    case moonPhaseThermalAmplitude, moonPhaseConstantFlux, moonPhaseReflectedOffset
    case moonPhaseThermalOffset
  }

  /// Represents visible calculation state without discarding the last valid frame.
  enum DisplayState: Equatable {
    case loading, ready, empty
    case error(String)
  }

  var scenario = ScenarioCatalog.default
  var selectedScenarioID = ScenarioCatalog.default.identifier
  var draftPlanetRadiusKilometres: String
  var draftMoonRadiusKilometres: String
  var draftMoonOrbitKilometres: String
  var draftMoonPhaseRadians: String
  var draftGridResolution: String
  var draftLimbDarkeningU1: String
  var draftLimbDarkeningU2: String
  var draftPlanetPhaseEnabled: Bool
  var draftPlanetPhaseReflectedAmplitude: String
  var draftPlanetPhaseThermalAmplitude: String
  var draftPlanetPhaseConstantFlux: String
  var draftPlanetPhaseReflectedOffsetRadians: String
  var draftPlanetPhaseThermalOffsetRadians: String
  var draftPlanetPhaseReflectedModel: PhaseCurve.ReflectedModel
  var draftPlanetPhaseThermalModel: PhaseCurve.ThermalModel
  var draftMoonPhaseEnabled: Bool
  var draftMoonPhaseReflectedAmplitude: String
  var draftMoonPhaseThermalAmplitude: String
  var draftMoonPhaseConstantFlux: String
  var draftMoonPhaseReflectedOffsetRadians: String
  var draftMoonPhaseThermalOffsetRadians: String
  var draftMoonPhaseReflectedModel: PhaseCurve.ReflectedModel
  var draftMoonPhaseThermalModel: PhaseCurve.ThermalModel
  var draftValidationErrors: [DraftField: String] = [:]
  /// The draft text as of the last reset or accepted Apply.
  var appliedDraft: EducationDraftPolicy.Values
  /// The answers as of the last saved or opened workspace.
  var savedAnswers = LearnerAnswers()
  /// The parameters as last loaded from the catalog or a file, or as last saved.
  var baselineScenario = ScenarioCatalog.default
  /// A chosen lesson whose system waits for the learner's consent.
  var pendingLessonChoice: LessonChoice?
  /// A scenario from the menu that waits for the learner's consent.
  var pendingScenarioChoice: ScenarioChoice?
  /// The planet radius of model B; nil while nothing is compared. Never saved.
  var comparisonRadiusMetres: Double?
  var draftComparisonRadiusKilometres = ""
  var comparisonRadiusError: String?
  /// The section on screen; model B is computed for the simulation only.
  var shownSection = WorkspaceSection.simulation
  /// While the slider of B moves, a curve of a slightly older radius is still shown.
  @ObservationIgnored var isDraggingComparison = false
  var sampleCount = 160
  var frame: PresentationFrame?
  var displayState: DisplayState = .loading
  var calculationStatus = "Loading"
  var generation = 0
  /// Oldest generation whose outcome may still be shown; playback ticks do not raise it.
  var acceptedGenerationFloor = 0
  var isOccluded = false
  var isSceneActive = true
  var isRunning = false
  var playbackSpeed: PlaybackSpeed = .oneX
  var interfaceTier: InterfaceTier = .essential
  var runtimeMode: NativeRuntimeMode = .interactive
  var referenceSubsteps = EducationRuntimeConfiguration.defaultReferenceSubsteps
  var sceneZoom = 1.0
  var presentationUpdatesPerSecond = 0.0
  var canExport = false
  var completedLessonIDs: Set<String> = []
  var selectedLessonID = LessonCatalog.lessons[0].id
  var guidedLabResponses: [String: GuidedLabResponse] = [:]
  var hintLevel: HintLevel = .l1
  var binaryLab: BinaryLabWorkspace?
  var lastLessonScore: Double?
  var lightCurveHistory = LightCurveHistory()
  var transitEventHistory = TransitEventHistory()
  var selectedTransitBody: TransitBody = .planet
  var preservedPassedStepIDs: [String]?
  var preservedLearningStepIndex = 0
  var preservedLearningPhaseIndex: Int?
  /// A restored lesson id this app lacks, and the restored product mode. Both are written back on
  /// save until the learner navigates.
  var keptLessonID: String?
  var keptSection: WorkspaceSection?
  var simulationTimeSeconds: Double
  var hasStarted = false
  var seriesRevision = 0
  var activityRevision = 0
  var acceptedFramesInCadenceWindow = 0
  var cadenceWindowStart: ContinuousClock.Instant?
  @ObservationIgnored static let logger = Logger(
    subsystem: "com.sebastianspicker.Otherlight", category: "Playback")
  @ObservationIgnored let clock = ContinuousClock()
  @ObservationIgnored let runtime = SimulationRuntime()
  @ObservationIgnored var playbackTask: Task<Void, Never>?
  @ObservationIgnored var playbackPolicyCache:
    (scenario: EducationScenarioV4, policy: PlaybackClockPolicy)?

  /// Seeds editable text and playback time from the default scenario without starting work.
  init() {
    let draft = EducationDraftPolicy.values(for: ScenarioCatalog.default)
    appliedDraft = draft
    draftPlanetRadiusKilometres = draft.planet
    draftMoonRadiusKilometres = draft.moon
    draftMoonOrbitKilometres = draft.moonOrbit
    draftMoonPhaseRadians = draft.phase
    draftGridResolution = draft.gridResolution
    draftLimbDarkeningU1 = draft.limbDarkeningU1
    draftLimbDarkeningU2 = draft.limbDarkeningU2
    draftPlanetPhaseEnabled = draft.planetPhase.enabled
    draftPlanetPhaseReflectedAmplitude = draft.planetPhase.reflectedAmplitude
    draftPlanetPhaseThermalAmplitude = draft.planetPhase.thermalAmplitude
    draftPlanetPhaseConstantFlux = draft.planetPhase.constantFlux
    draftPlanetPhaseReflectedOffsetRadians = draft.planetPhase.reflectedOffsetRadians
    draftPlanetPhaseThermalOffsetRadians = draft.planetPhase.thermalOffsetRadians
    draftPlanetPhaseReflectedModel = draft.planetPhase.reflectedModel
    draftPlanetPhaseThermalModel = draft.planetPhase.thermalModel
    draftMoonPhaseEnabled = draft.moonPhase.enabled
    draftMoonPhaseReflectedAmplitude = draft.moonPhase.reflectedAmplitude
    draftMoonPhaseThermalAmplitude = draft.moonPhase.thermalAmplitude
    draftMoonPhaseConstantFlux = draft.moonPhase.constantFlux
    draftMoonPhaseReflectedOffsetRadians = draft.moonPhase.reflectedOffsetRadians
    draftMoonPhaseThermalOffsetRadians = draft.moonPhase.thermalOffsetRadians
    draftMoonPhaseReflectedModel = draft.moonPhase.reflectedModel
    draftMoonPhaseThermalModel = draft.moonPhase.thermalModel
    simulationTimeSeconds = PlaybackClockPolicy.transitFocus(for: ScenarioCatalog.default)
  }

  /// Starts the session after a mounted SwiftUI view takes ownership.
  func start() {
    guard !hasStarted else { return }
    hasStarted = true
    requestCalculation(refreshSeries: true)
  }

  var scenarioOptions: [(id: String, title: String)] { EducationScenarioPolicy.options() }
}
