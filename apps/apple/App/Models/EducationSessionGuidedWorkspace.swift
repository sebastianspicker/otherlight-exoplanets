// Implements guided-learning, binary-lab, and workspace state for EducationSession.
import Foundation
import TransitCore
import TransitEducation
import TransitVisualization

/// Provides guided-learning, binary-lab, and workspace state operations for an education session.
extension EducationSession {
  /// Reports whether the selected scenario activates the portable detached-binary teaching surface.
  var isDetachedBinaryLab: Bool {
    scenario.mode == .detachedBinaryLab && scenario.binaryLab?.enabled == true
  }

  /// Reports whether the binary-lab sky may be presented under its V4 reveal gate.
  var isBinaryLabSkyVisible: Bool {
    guard isDetachedBinaryLab, let configuration = scenario.binaryLab else { return true }
    return !configuration.hideSkyUntilReveal || binaryLab?.revealed == true
  }

  /// Reports whether V4 didactics require a hypothesis before native parameter controls unlock.
  var isParameterEditingLocked: Bool {
    guard isDetachedBinaryLab, let configuration = scenario.binaryLab else { return false }
    return configuration.lockParamsUntilHypothesis && binaryLab?.hypothesis == nil
  }

  /// Reports whether the selected hypothesis satisfies the V4 sky-reveal guard.
  var canRevealBinaryLabSky: Bool {
    guard isDetachedBinaryLab, let configuration = scenario.binaryLab else { return false }
    return !configuration.hideSkyUntilReveal || !configuration.requireHypothesis
      || binaryLab?.hypothesis != nil
  }

  /// The answers and progress as they stand; prompts that were emptied again do not count.
  var learnerAnswers: LearnerAnswers {
    .init(
      responses: guidedLabResponses.filter { key, value in
        // An emptied answer still counts while it hides one that an older file stored.
        !(value.primary ?? "").isEmpty || !(value.secondary ?? "").isEmpty
          || GuidedLearning.response(for: key, in: guidedLabResponses.filter { $0.key != key })
            != nil
      },
      hypothesis: binaryLab?.hypothesis, passedStepIDs: durablePassedStepIDs)
  }

  /// Reports whether answers, unapplied edits or changed parameters would be lost.
  var hasUnsavedWork: Bool {
    learnerAnswers != savedAnswers || hasUnappliedDrafts || scenario != baselineScenario
  }

  var currentLessonReport: LessonReport? {
    // A frame of the previous parameters must not pass a step of the new ones.
    GuidedLearningProjection.lessonReport(
      lessonID: selectedLessonID,
      frame: frame.flatMap { $0.series.key.scenario == scenario ? $0 : nil }, scenario: scenario)
  }
  var guidedPhases: [GuidedLabPhase] { GuidedLearning.phases(for: selectedLessonID) }
  var guidedPhaseIndex: Int {
    GuidedLearningProjection.phaseIndex(preservedLearningPhaseIndex, phases: guidedPhases)
  }
  var currentGuidedPhase: GuidedLabPhase? {
    GuidedLearningProjection.currentPhase(phases: guidedPhases, index: guidedPhaseIndex)
  }
  var currentGuidedRubric: GuidedRubricResult { GuidedLearning.rubric(session: guidedSession()) }
  var guidedHintText: String {
    GuidedLearningProjection.hint(level: hintLevel)
  }
  var guidedPhaseReady: Bool {
    GuidedLearningProjection.isPhaseReady(currentGuidedPhase, responses: guidedLabResponses)
  }
  var canCompleteGuidedLesson: Bool {
    GuidedLearningProjection.canComplete(
      lessonID: selectedLessonID, passedStepIDs: durablePassedStepIDs, rubric: currentGuidedRubric)
  }
  /// The steps and lessons recorded as passed, in this session or in the opened file.
  var recordedStepIDs: Set<String> { Set(durablePassedStepIDs) }
  var guidedReportMarkdown: String { GuidedLearning.markdownReport(session: guidedSession()) }
  var transitEventCount: Int { EducationHistoryPolicy.eventCount(in: transitEventHistory) }
  var selectedTransitEventCount: Int {
    EducationHistoryPolicy.eventCount(in: transitEventHistory, body: selectedTransitBody)
  }
  /// Latest and RMS O-C residual of the selected body, from one ephemeris fit.
  var selectedTransitResidualSummary: (latest: Double?, rms: Double?) {
    transitEventHistory.residualSummaryMilliseconds(for: selectedTransitBody)
  }
  var exportDocument: ExportDocument {
    ExportDocument(
      lightCurveHistory: lightCurveHistory, transitEventHistory: transitEventHistory,
      lessonMarkdown: guidedReportMarkdown)
  }

  /// Selects a known scenario and resets dependent histories before recalculation.
  func selectScenario(id: String) {
    guard let next = EducationScenarioPolicy.scenario(id: id) else { return }
    scenario = next
    baselineScenario = next
    turnComparisonOff()
    selectedScenarioID = next.identifier
    simulationTimeSeconds = PlaybackClockPolicy.transitFocus(for: next)
    resetHistories()
    // A lesson or section kept from an opened file belongs to that file's scenario.
    leaveKeptLesson()
    keptSection = nil
    binaryLab = configuredBinaryLabState(from: nil)
    savedAnswers.hypothesis = binaryLab?.hypothesis
    resetDraft()
    requestCalculation(refreshSeries: true)
  }

  /// Stores the learner's explicit binary-eclipse claim without changing accepted simulation parameters.
  func setBinaryLabHypothesis(_ hypothesis: BinaryLabWorkspace.Hypothesis) {
    guard isDetachedBinaryLab else { return }
    binaryLab = .init(revealed: binaryLab?.revealed ?? false, hypothesis: hypothesis)
  }

  /// Reveals the binary sky only when the V4 didactic guard has been satisfied.
  func revealBinaryLabSky() {
    guard canRevealBinaryLabSky else { return }
    binaryLab = .init(revealed: true, hypothesis: binaryLab?.hypothesis)
  }

  /// Changes the control-detail tier without changing simulation state.
  func setInterfaceTier(_ tier: InterfaceTier) { interfaceTier = tier }

  /// Chooses the body whose timing diagnostics are shown.
  func setSelectedTransitBody(_ body: TransitBody) { selectedTransitBody = body }

  /// Selects a valid lesson and resets transient phase navigation for it.
  func selectLesson(id: String) {
    guard LessonCatalog.lessons.contains(where: { $0.id == id }) else { return }
    leaveKeptLesson()
    guard selectedLessonID != id else { return }
    selectedLessonID = id
    preservedLearningStepIndex = 0
    preservedLearningPhaseIndex = 0
    lastLessonScore = currentGuidedRubric.score
  }

  /// Drops the restored product mode once the learner moves to the other section.
  func showSection(_ section: WorkspaceSection) {
    if section != keptSection { keptSection = nil }
    guard section != shownSection else { return }
    shownSection = section
    // Leaving the simulation drops model B, and returning computes it again.
    if comparisonRadiusMetres != nil { requestComparison() }
  }

  /// Adopts the displayed lesson once the learner navigates away from an unknown restored one.
  private func leaveKeptLesson() {
    guard keptLessonID != nil else { return }
    keptLessonID = nil
    preservedLearningStepIndex = 0
    preservedLearningPhaseIndex = guidedPhaseIndex
  }

  /// Reads a primary response as an empty string when the prompt is unanswered.
  func guidedResponse(for key: String) -> String {
    GuidedLearning.response(for: key, in: guidedLabResponses)?.primary ?? ""
  }

  /// Updates one prompt response while retaining its optional secondary value.
  func setGuidedResponse(_ response: String, for key: String) {
    let prior = GuidedLearning.response(for: key, in: guidedLabResponses)
    // The workspace document rejects longer responses, so a longer one would block Save.
    let capped = String(String.UnicodeScalarView(response.unicodeScalars.prefix(20_000)))
    guidedLabResponses[key] = .init(primary: capped, secondary: prior?.secondary)
    lastLessonScore = currentGuidedRubric.score
  }

  var guidedComparisonObservation: String {
    guidedResponse(for: GuidedLearningProjection.comparisonResponseKey(lessonID: selectedLessonID))
  }

  /// Stores the comparison observation under the current lesson's stable key.
  func setGuidedComparisonObservation(_ observation: String) {
    setGuidedResponse(
      observation, for: GuidedLearningProjection.comparisonResponseKey(lessonID: selectedLessonID))
  }

  /// Changes guided hint depth without affecting answered prompts.
  func setHintLevel(_ level: HintLevel) { hintLevel = level }

  /// Moves within valid guided phases and records completion when advancing from a ready phase.
  func moveGuidedPhase(by offset: Int) {
    guard !guidedPhases.isEmpty else { return }
    leaveKeptLesson()
    if offset > 0, guidedPhaseReady { markCurrentGuidedPhasePassed() }
    preservedLearningPhaseIndex = min(max(guidedPhaseIndex + offset, 0), guidedPhases.count - 1)
    lastLessonScore = currentGuidedRubric.score
  }

  /// Records the steps that pass now; one lesson's steps can need different parameters.
  func checkSteps() {
    guard let report = currentLessonReport else { return }
    recordPassed(report.passedStepIDs)
  }

  /// Persists completion only when every step is recorded and the rubric meets its gate.
  func completeCurrentLesson() {
    guard canCompleteGuidedLesson else { return }
    if guidedPhaseReady { markCurrentGuidedPhasePassed() }
    lastLessonScore = currentGuidedRubric.score
    completedLessonIDs.insert(selectedLessonID)
    recordPassed([selectedLessonID])
  }

  /// Appends identifiers to the durable progress once, keeping their order.
  private func recordPassed(_ identifiers: [String]) {
    var passed = preservedPassedStepIDs ?? []
    for identifier in identifiers where !passed.contains(identifier) { passed.append(identifier) }
    preservedPassedStepIDs = passed
  }

  /// Encodes accepted education state into a validated versioned workspace document model.
  func workspace(section: WorkspaceSection) -> OtherlightWorkspacePayload {
    EducationWorkspacePayloadPolicy.make(
      section: keptSection ?? section, scenario: scenario, selectedScenarioID: selectedScenarioID,
      selectedLessonID: keptLessonID ?? selectedLessonID, interfaceTier: interfaceTier,
      runtimeMode: runtimeMode,
      referenceSubsteps: referenceSubsteps, learningStepIndex: preservedLearningStepIndex,
      learningPhaseIndex: preservedLearningPhaseIndex ?? guidedPhaseIndex,
      passedStepIDs: durablePassedStepIDs,
      lastScore: lastLessonScore, responses: guidedLabResponses, hintLevel: hintLevel,
      binaryLab: binaryLab)
  }

  /// Restores a validated education workspace and schedules a fresh accepted frame.
  /// Returns a notice when a restored setting was limited, such as more than 25 reference substeps.
  @discardableResult
  func restore(workspace: OtherlightWorkspacePayload) throws -> String? {
    try workspace.validateForEducationSession()
    let restoredScenario = try workspace.educationScenario()
    let restoredRuntime = workspace.educationRuntimeConfiguration()
    scenario = restoredScenario
    baselineScenario = restoredScenario
    pendingLessonChoice = nil
    pendingScenarioChoice = nil
    turnComparisonOff()
    selectedScenarioID = restoredScenario.identifier
    interfaceTier = workspace.productContext.ui == .essential ? .essential : .advanced
    runtimeMode = restoredRuntime.mode == .reference ? .reference : .interactive
    referenceSubsteps = restoredRuntime.referenceSubsteps
    simulationTimeSeconds = PlaybackClockPolicy.transitFocus(for: scenario)
    resetHistories()
    keptSection = workspace.productContext.mode == .lab ? .guidedLabs : .simulation
    keptLessonID = nil
    if let guidedLab = workspace.education.guidedLab {
      let lessonID = guidedLab.learning.lessonID
      let isKnown = LessonCatalog.lessons.contains { $0.id == lessonID }
      selectedLessonID = isKnown ? lessonID : LessonCatalog.lessons[0].id
      keptLessonID = isKnown ? nil : lessonID
      let passed = Set(guidedLab.learning.passedStepIDs)
      completedLessonIDs = Set(
        LessonCatalog.lessons.map(\.id).filter { id in
          passed.contains(id)
            || LessonCatalog.browserStepIDs[id].map { !$0.isEmpty && passed.isSuperset(of: $0) }
              == true
        })
      lastLessonScore = guidedLab.learning.lastScore
      preservedPassedStepIDs = guidedLab.learning.passedStepIDs
      preservedLearningStepIndex = guidedLab.learning.stepIndex
      preservedLearningPhaseIndex = guidedLab.learning.phaseIndex
      guidedLabResponses = guidedLab.responses
      hintLevel = guidedLab.hintLevel
      binaryLab = guidedLab.binaryLab
    } else {
      selectedLessonID = LessonCatalog.lessons[0].id
      completedLessonIDs = []
      guidedLabResponses = [:]
      hintLevel = .l1
      binaryLab = nil
      lastLessonScore = nil
      preservedPassedStepIDs = nil
      preservedLearningStepIndex = 0
      preservedLearningPhaseIndex = 0
    }
    binaryLab = configuredBinaryLabState(from: binaryLab)
    resetDraft()
    savedAnswers = learnerAnswers
    requestCalculation(refreshSeries: true)
    let requested = workspace.education.scenario.runtime?.referenceSubsteps ?? 0
    let maximum = EducationRuntimeConfiguration.maximumReferenceSubsteps
    return requested > maximum
      ? "Reference mode uses at most \(maximum) substeps; this workspace asks for \(requested)."
      : nil
  }

  /// Merges restored and newly completed IDs without losing durable progress ordering.
  private var durablePassedStepIDs: [String] {
    GuidedLearningProjection.durablePassedStepIDs(
      preservedPassedStepIDs, completed: completedLessonIDs)
  }

  /// Builds the evaluator input from current prompts, phase progress, and comparison text.
  private func guidedSession() -> GuidedLabSession {
    GuidedLearningProjection.session(
      lessonID: selectedLessonID, phaseIndex: guidedPhaseIndex, phases: guidedPhases,
      passedStepIDs: durablePassedStepIDs, responses: guidedLabResponses,
      comparison: guidedComparisonObservation)
  }

  /// Records the current phase exactly once after its readiness condition succeeds.
  private func markCurrentGuidedPhasePassed() {
    guard let phase = currentGuidedPhase else { return }
    recordPassed([
      GuidedLearningProjection.phaseCompletionID(lessonID: selectedLessonID, phase: phase)
    ])
  }

  /// Creates safe persisted binary-lab state while refusing a reveal that lacks a required hypothesis.
  private func configuredBinaryLabState(from restored: BinaryLabWorkspace?) -> BinaryLabWorkspace? {
    guard isDetachedBinaryLab, let configuration = scenario.binaryLab else { return nil }
    let hypothesis = restored?.hypothesis
    let revealAllowed =
      !configuration.hideSkyUntilReveal || !configuration.requireHypothesis || hypothesis != nil
    return .init(
      revealed: !configuration.hideSkyUntilReveal || (restored?.revealed == true && revealAllowed),
      hypothesis: hypothesis)
  }
}
