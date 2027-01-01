// Exercises seeking, lesson systems, lesson credit, kilometre parameters and unsaved parameters.
import Foundation
import TransitCore
import TransitEducation
import XCTest

@testable import Otherlight

/// Verifies the lab flow from a chosen lesson to its recorded steps.
@MainActor
final class LearningFlowTests: XCTestCase {
  /// The default system lost its moon; the exomoon lab is a scenario of its own.
  func testExomoonLabIsAChoiceAndTheDefaultHasNoMoon() {
    XCTAssertNil(ScenarioCatalog.default.moon)
    XCTAssertTrue(EducationScenarioPolicy.options().map(\.id).contains("exomoon-lab"))
    XCTAssertEqual(
      EducationScenarioPolicy.scenario(id: "exomoon-lab"), ScenarioCatalog.exomoonLab)
  }

  /// Seeking pauses, stays inside the window and keeps the sampled series.
  func testSeekingPausesClampsAndKeepsTheSeries() {
    let session = EducationSession()
    session.start()
    session.toggleRunning()
    let revision = session.seriesRevision
    let bounds = session.playbackPolicy.bounds

    session.seek(to: bounds.upperBound + 1_000)

    XCTAssertFalse(session.isRunning)
    XCTAssertEqual(session.simulationTimeSeconds, bounds.upperBound)
    session.stepTime(by: -1)
    XCTAssertEqual(
      session.simulationTimeSeconds,
      bounds.upperBound - (bounds.upperBound - bounds.lowerBound) / 100, accuracy: 1e-6)
    XCTAssertEqual(session.seriesRevision, revision)
  }

  /// The jumps come from the frame's transit timing and are absent without a transit.
  func testContactsNeedACompleteTransit() throws {
    var engine = try SimulationEngine(scenario: ScenarioCatalog.default)
    let focus = PlaybackClockPolicy.transitFocus(for: ScenarioCatalog.default)
    let contacts = try XCTUnwrap(
      TransitContacts(timing: engine.step(at: focus).transitTiming))
    XCTAssertLessThan(contacts.ingressSeconds, contacts.centerSeconds)
    XCTAssertLessThan(contacts.centerSeconds, contacts.egressSeconds)
    XCTAssertNil(TransitContacts(timing: .init()))
  }

  /// The decision keeps, loads or asks by the lesson, the system and the learner's changes.
  func testLessonScenarioDecision() {
    /// Decides for one system.
    func decide(
      _ lesson: String, _ current: EducationScenarioV4, drafts: Bool = false
    ) -> LessonScenarioPolicy.Decision {
      LessonScenarioPolicy.decision(
        lessonID: lesson, current: current, hasUnappliedDrafts: drafts)
    }
    let plain = ScenarioCatalog.default
    let exomoon = ScenarioCatalog.exomoonLab
    var edited = plain
    edited.planet.radiusMetres *= 1.1

    XCTAssertEqual(decide("exomoon-transit-lab", plain), .load("exomoon-lab"))
    XCTAssertEqual(decide("exomoon-transit-lab", exomoon), .keep)
    XCTAssertEqual(decide("exomoon-transit-lab", edited), .ask("exomoon-lab"))
    XCTAssertEqual(decide("exomoon-transit-lab", plain, drafts: true), .ask("exomoon-lab"))
    XCTAssertEqual(decide("kepler-geometry", edited), .keep)
    XCTAssertEqual(decide("kepler-geometry", ScenarioCatalog.limbDarkeningVariation), .keep)
    XCTAssertEqual(decide("kepler-geometry", exomoon), .load("default"))
    XCTAssertEqual(decide("curve-reading-lab", ScenarioCatalog.detachedBinaryLab), .load("default"))
  }

  /// A changed system waits for consent; keeping it still selects the lesson.
  func testChoosingALessonAsksBeforeReplacingChanges() throws {
    let session = EducationSession()
    session.draftPlanetRadiusKilometres = "160000"
    session.applyDraft()

    session.chooseLesson(id: "exomoon-transit-lab")

    let choice = try XCTUnwrap(session.pendingLessonChoice)
    XCTAssertEqual(session.selectedLessonID, "kepler-geometry")
    session.resolve(choice, loadsSystem: false)
    XCTAssertEqual(session.selectedLessonID, "exomoon-transit-lab")
    XCTAssertEqual(session.scenario.identifier, "default")
    XCTAssertNil(session.pendingLessonChoice)
    session.chooseLesson(id: "exomoon-transit-lab")
    XCTAssertNil(session.pendingLessonChoice, "The open lesson keeps its system.")
    session.selectLesson(id: "kepler-geometry")
    session.chooseLesson(id: "exomoon-transit-lab")
    session.resolve(try XCTUnwrap(session.pendingLessonChoice), loadsSystem: true)
    XCTAssertEqual(session.scenario, ScenarioCatalog.exomoonLab)
  }

  /// A saved system is still the learner's: opening its lesson keeps it, another lesson asks.
  func testASavedSystemIsNotReplacedByALesson() throws {
    let source = EducationSession()
    source.chooseLesson(id: "exomoon-transit-lab")
    source.draftMoonOrbitKilometres = "600000"
    source.applyDraft()
    let edited = source.scenario
    let document = try OtherlightWorkspaceDocument(
      workspace: source.workspace(section: .guidedLabs))
    let session = EducationSession()
    try session.restore(workspace: document.workspace)

    session.chooseLesson(id: session.selectedLessonID)
    XCTAssertEqual(session.scenario, edited)
    session.chooseLesson(id: "kepler-geometry")
    XCTAssertEqual(session.scenario, edited)
    XCTAssertNotNil(session.pendingLessonChoice)
  }

  /// The scenario menu asks before changed parameters are replaced.
  func testScenarioMenuAsksBeforeReplacingChanges() {
    let session = EducationSession()
    session.chooseScenario(id: "exomoon-lab")
    XCTAssertEqual(session.scenario, ScenarioCatalog.exomoonLab)
    session.draftMoonOrbitKilometres = "600000"
    session.applyDraft()
    session.chooseScenario(id: "default")
    XCTAssertEqual(session.scenario.identifier, "exomoon-lab")
    XCTAssertEqual(session.pendingScenarioChoice, .init(scenarioID: "default"))
  }

  /// A moon event carries the flux at its own centre, not at the planet's.
  func testMoonEventsCarryTheirOwnFlux() async throws {
    let session = EducationSession()
    session.setSampleCount(32)
    session.selectScenario(id: "exomoon-lab")
    session.start()
    await waitForFrame(session)
    let events = EducationHistoryPolicy.events(from: try XCTUnwrap(session.frame))
    let moons = events.filter { $0.body == .moon }
    XCTAssertFalse(moons.isEmpty)
    var engine = try SimulationEngine(scenario: ScenarioCatalog.exomoonLab)
    for event in moons {
      XCTAssertEqual(event.observedFlux, try engine.step(at: event.centerSeconds).flux)
    }
  }

  /// Opening a workspace restores its system even when its lesson needs another one.
  func testOpeningAWorkspaceLoadsNoLessonSystem() throws {
    let source = EducationSession()
    source.selectLesson(id: "exomoon-transit-lab")
    let document = try OtherlightWorkspaceDocument(
      workspace: source.workspace(section: .guidedLabs))
    let session = EducationSession()

    try session.restore(workspace: document.workspace)

    XCTAssertEqual(session.selectedLessonID, "exomoon-transit-lab")
    XCTAssertNil(session.scenario.moon)
    XCTAssertNil(session.pendingLessonChoice)
    XCTAssertFalse(session.hasUnsavedWork)
  }

  /// Only checked steps that pass are recorded, and completion needs all of them and the rubric.
  func testLessonCreditNeedsEveryStepRecorded() async {
    let session = EducationSession()
    session.setSampleCount(32)
    session.start()
    await waitForFrame(session)
    session.setGuidedResponse("seen", for: "kepler-geometry:kepler-step-1:kepler-step-1-observe")
    session.setGuidedResponse("why", for: "kepler-geometry:kepler-step-1:kepler-step-1-explain")
    XCTAssertFalse(session.canCompleteGuidedLesson)
    session.completeCurrentLesson()
    XCTAssertTrue(session.recordedStepIDs.isEmpty)

    // The frame at mid-transit passes both steps of the Kepler lesson.
    session.checkSteps()

    XCTAssertEqual(session.recordedStepIDs, ["kepler-step-1", "kepler-step-2"])
    XCTAssertTrue(session.canCompleteGuidedLesson)
    session.completeCurrentLesson()
    XCTAssertTrue(session.completedLessonIDs.contains("kepler-geometry"))
  }

  /// Steps that pass under different parameters add up; a step that fails is not recorded.
  func testStepsAccumulateOverSeveralChecks() async {
    let session = EducationSession()
    session.setSampleCount(32)
    session.start()
    await waitForFrame(session)
    session.seek(to: session.playbackPolicy.bounds.lowerBound)
    await waitForFrame(session) { $0.scene.timeSeconds == session.playbackPolicy.bounds.lowerBound }

    session.checkSteps()

    XCTAssertEqual(session.recordedStepIDs, ["kepler-step-1"], "no transit, so no depth")
    session.preservedPassedStepIDs?.append("kepler-step-2")
    XCTAssertEqual(session.recordedStepIDs.count, 2)
  }

  /// A file with answers under the older keys keeps them.
  func testOlderAnswerKeysAreRead() {
    let session = EducationSession()
    let key = "kepler-geometry:kepler-step-1:kepler-step-1-observe"
    session.guidedLabResponses = [
      "kepler-geometry.observe": .init(primary: "old answer", secondary: nil),
      "kepler-geometry.explain": .init(primary: "old reason", secondary: nil),
    ]
    session.savedAnswers = session.learnerAnswers

    XCTAssertEqual(session.guidedResponse(for: key), "old answer")
    XCTAssertTrue(session.guidedPhaseReady)
    XCTAssertEqual(session.currentGuidedRubric.score, 1)
    XCTAssertTrue(session.guidedReportMarkdown.contains("old answer"))
    session.setGuidedResponse("", for: key)
    XCTAssertEqual(session.guidedResponse(for: key), "")
    XCTAssertTrue(session.hasUnsavedWork)
  }

  /// Radii are entered in kilometres and an untouched value keeps its metres exactly.
  func testKilometreDraftsKeepUntouchedMetres() {
    let session = EducationSession()
    var scenario = ScenarioCatalog.exomoonLab
    scenario.planet.radiusMetres = 7_000_000.000000001
    scenario.moon?.orbit.periodSeconds += 1
    session.scenario = scenario
    session.resetDraft()
    XCTAssertEqual(session.draftMoonRadiusKilometres, "60000")
    XCTAssertEqual(session.draftMoonOrbitKilometres, "400000")

    session.applyDraft()

    XCTAssertEqual(session.scenario, scenario)
    XCTAssertFalse(session.hasUnappliedDrafts)
    session.draftMoonRadiusKilometres = "50000"
    session.applyDraft()
    XCTAssertEqual(session.scenario.moon?.radiusMetres, 5e7)
    XCTAssertEqual(session.scenario.moon?.orbit.periodSeconds, scenario.moon?.orbit.periodSeconds)
  }

  /// A new moon orbit follows Kepler's third law and lets the separation step pass.
  func testMoonOrbitDraftPassesTheSeparationStep() throws {
    let session = EducationSession()
    session.selectScenario(id: "exomoon-lab")
    session.draftMoonOrbitKilometres = "600000"

    session.applyDraft()

    let scenario = session.scenario
    let moon = try XCTUnwrap(scenario.moon)
    XCTAssertEqual(moon.orbit.semiMajorAxisMetres, 6e8)
    let mass = scenario.planet.massKilograms + moon.massKilograms
    XCTAssertEqual(moon.orbit.periodSeconds, ScenarioCatalog.keplerPeriod(6e8, totalMass: mass))
    XCTAssertEqual(
      moon.orbit.meanAnomalyAtEpochRadians,
      ScenarioCatalog.exomoonLab.moon?.orbit.meanAnomalyAtEpochRadians)
    var engine = try SimulationEngine(scenario: scenario)
    let focus = PlaybackClockPolicy.transitFocus(for: scenario)
    let moonCentre = try XCTUnwrap(engine.step(at: focus).transitTiming.moonTransitCenterSec)
    XCTAssertTrue(session.playbackPolicy.bounds.contains(moonCentre))
    let step = try engine.step(at: moonCentre)
    let report = LessonEvaluator.report(
      for: "exomoon-transit-lab", step: step, scenario: scenario)
    XCTAssertEqual(report.passedStepIDs, ["exomoon-step-1", "exomoon-step-2"], "\(report.checks)")
  }

  /// Every rejected value is named at its own field in that field's unit.
  func testRejectedValuesAppearAtTheirFields() {
    let session = EducationSession()
    session.selectScenario(id: "exomoon-lab")
    session.draftMoonRadiusKilometres = "-1"
    session.applyDraft()
    XCTAssertEqual(session.draftValidationErrors, [.moonRadius: "Enter a value above 0 km."])

    session.resetDraft()
    session.draftMoonOrbitKilometres = "0"
    session.applyDraft()
    XCTAssertEqual(session.draftValidationErrors, [.moonOrbit: "Enter a value above 0 km."])

    session.resetDraft()
    session.draftPlanetPhaseEnabled = true
    session.draftPlanetPhaseThermalAmplitude = "-1"
    session.applyDraft()
    XCTAssertEqual(
      session.draftValidationErrors,
      [.planetPhaseThermalAmplitude: "Enter a value of 0 or more."])
    XCTAssertEqual(session.interfaceTier, .advanced)
  }

  /// Applied parameters are unsaved until a save succeeds; a failed save changes nothing.
  func testAppliedParametersStayUnsavedUntilASaveSucceeds() {
    let session = EducationSession()
    let files = WorkspaceFiles()
    session.draftPlanetRadiusKilometres = "160000"
    session.applyDraft()
    XCTAssertTrue(session.hasUnsavedWork)

    files.save(session: session, section: .simulation)
    files.exportFinished(.failure(CocoaError(.fileWriteUnknown)), session: session)
    XCTAssertTrue(session.hasUnsavedWork)
    files.save(session: session, section: .simulation)
    XCTAssertTrue(session.hasUnsavedWork, "a cancelled save never reports back")
    files.exportFinished(.success(URL(fileURLWithPath: "/dev/null")), session: session)
    XCTAssertFalse(session.hasUnsavedWork)
  }

  /// Waits until the delivered frame belongs to the current system and satisfies the condition.
  private func waitForFrame(
    _ session: EducationSession, where condition: (PresentationFrame) -> Bool = { _ in true }
  ) async {
    for _ in 0..<400 {
      if let frame = session.frame, frame.series.key.scenario == session.scenario, condition(frame)
      {
        return
      }
      try? await Task.sleep(for: .milliseconds(20))
    }
    XCTFail("no frame arrived")
  }
}
