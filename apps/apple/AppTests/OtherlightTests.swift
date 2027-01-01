// Exercises app-level runtime, session lifecycle, and presentation contracts.
import CoreGraphics
import Foundation
import TransitCore
import TransitEducation
import TransitScienceContracts
import UniformTypeIdentifiers
import XCTest

@testable import Otherlight

/// Verifies native runtime delivery, session lifecycle, persistence, and presentation policies.
@MainActor
final class OtherlightTests: XCTestCase {
  /// Ensures a normal request yields package-backed plot, scene, and timing snapshots.
  func testRuntimeProducesPackageSnapshots() async throws {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let key = SeriesKey(revision: 1, scenario: scenario, samples: 32, centerSeconds: transit)
    let frame = try await deliveredFrame(
      from: runtime, request: .init(generation: 7, seriesKey: key, timeSeconds: transit))

    XCTAssertEqual(frame.generation, 7)
    XCTAssertEqual(frame.series.key, key)
    XCTAssertEqual(frame.plot.points.count, 32)
    XCTAssertFalse(frame.scene.skyPoints.isEmpty)
    XCTAssertLessThan(frame.currentStep.fluxComponents.transitFactor, 1)
    XCTAssertEqual(Set(frame.oc.timings.map(\.transitNumber)).count, 9)
    XCTAssertEqual(frame.scene.timeSeconds, frame.currentStep.timeSeconds)
  }

  /// Ensures cache reuse requires an exact series key and revisions rebuild sampled data.
  func testRuntimeReusesSeriesOnlyForExactKey() async throws {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let firstKey = SeriesKey(
      revision: 1, scenario: scenario, samples: 16, centerSeconds: transit)

    let first = try await deliveredFrame(
      from: runtime, request: .init(generation: 1, seriesKey: firstKey, timeSeconds: transit))
    let reused = try await deliveredFrame(
      from: runtime,
      request: .init(
        generation: 2, seriesKey: firstKey,
        timeSeconds: transit + scenario.planet.orbit.periodSeconds * 0.01))
    XCTAssertEqual(first.series, reused.series)
    let reuseMetrics = await runtime.metrics()
    XCTAssertEqual(reuseMetrics.seriesBuilds, 1)
    XCTAssertEqual(reuseMetrics.engineBuilds, 1)

    let revisedKey = SeriesKey(
      revision: 2, scenario: scenario, samples: 16, centerSeconds: transit)
    let rebuilt = try await deliveredFrame(
      from: runtime, request: .init(generation: 3, seriesKey: revisedKey, timeSeconds: transit))
    XCTAssertEqual(rebuilt.series.key, revisedKey)
    let rebuildMetrics = await runtime.metrics()
    XCTAssertEqual(rebuildMetrics.seriesBuilds, 2)
    XCTAssertEqual(rebuildMetrics.engineBuilds, 1, "same scenario and mode keep the engine")
  }

  /// Ensures a reference request takes the portable reference path and cannot reuse interactive output.
  func testRuntimeBuildsModeSensitiveReferenceSeries() async throws {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let interactiveKey = SeriesKey(
      revision: 1, scenario: scenario, samples: 16, centerSeconds: transit,
      runtimeMode: .interactive)
    let referenceKey = SeriesKey(
      revision: 1, scenario: scenario, samples: 16, centerSeconds: transit, runtimeMode: .reference)

    let interactive = try await deliveredFrame(
      from: runtime, request: .init(generation: 1, seriesKey: interactiveKey, timeSeconds: transit))
    let reference = try await deliveredFrame(
      from: runtime,
      request: .init(
        generation: 2, seriesKey: referenceKey, timeSeconds: transit, runtimeMode: .reference))

    XCTAssertEqual(reference.series.key.runtimeMode, .reference)
    XCTAssertNotEqual(interactive.series, reference.series)
    let metrics = await runtime.metrics()
    XCTAssertEqual(metrics.seriesBuilds, 2)
    XCTAssertEqual(metrics.engineBuilds, 2, "a mode change builds a new engine")
  }

  /// Ensures rapid playback requests collapse behind one sampled-series calculation.
  func testRuntimeCoalescesPlaybackBehindOneSeriesBuild() async throws {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let key = SeriesKey(revision: 1, scenario: scenario, samples: 32, centerSeconds: transit)
    let latestDelivered = expectation(description: "latest frame delivered")
    var latestFrame: PresentationFrame?
    let receiver: @Sendable @MainActor (CalculationOutcome) -> Void = { outcome in
      guard case .success(let frame) = outcome, frame.generation == 3 else { return }
      latestFrame = frame
      latestDelivered.fulfill()
    }

    await runtime.submit(
      .init(generation: 1, seriesKey: key, timeSeconds: transit), deliver: receiver)
    await runtime.submit(
      .init(generation: 2, seriesKey: key, timeSeconds: transit + 1), deliver: receiver)
    await runtime.submit(
      .init(generation: 3, seriesKey: key, timeSeconds: transit + 2), deliver: receiver)

    await fulfillment(of: [latestDelivered], timeout: 6)
    XCTAssertEqual(latestFrame?.generation, 3)
    let metrics = await runtime.metrics()
    XCTAssertEqual(metrics.seriesBuilds, 1)
    XCTAssertGreaterThanOrEqual(metrics.coalescedRequests, 1)
  }

  /// Ensures an older submission cannot replace a newer queued generation inside the actor.
  func testOlderActorArrivalCannotReplaceNewerPendingGeneration() async {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let key = SeriesKey(revision: 1, scenario: scenario, samples: 32, centerSeconds: transit)
    let newestDelivered = expectation(description: "newest pending generation delivered")
    var deliveredGenerations: [Int] = []
    let receiver: @Sendable @MainActor (CalculationOutcome) -> Void = { outcome in
      guard case .success(let frame) = outcome else { return }
      deliveredGenerations.append(frame.generation)
      if frame.generation == 3 { newestDelivered.fulfill() }
    }

    await runtime.submit(
      .init(generation: 1, seriesKey: key, timeSeconds: transit), deliver: receiver)
    await runtime.submit(
      .init(generation: 3, seriesKey: key, timeSeconds: transit + 2), deliver: receiver)
    await runtime.submit(
      .init(generation: 2, seriesKey: key, timeSeconds: transit + 1), deliver: receiver)

    await fulfillment(of: [newestDelivered], timeout: 6)
    XCTAssertFalse(deliveredGenerations.contains(2))
  }

  /// Ensures failures retain request identity and older lifecycle revisions cannot override pauses.
  func testRuntimeEnvelopesFailuresAndIgnoresOlderActivityRevisions() async {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = scenario.epochSeconds + scenario.planet.orbit.periodSeconds / 4
    let invalidKey = SeriesKey(
      revision: 1, scenario: scenario, samples: 8, centerSeconds: transit)
    let failureDelivered = expectation(description: "generation-tagged failure delivered")

    await runtime.setPaused(false, activityRevision: 2)
    await runtime.setPaused(true, activityRevision: 1)
    await runtime.submit(
      .init(generation: 9, seriesKey: invalidKey, timeSeconds: transit)
    ) { outcome in
      guard case .failure(let generation, let seriesKey, let message) = outcome else {
        return XCTFail("Expected an invalid-sample failure")
      }
      XCTAssertEqual(generation, 9)
      XCTAssertEqual(seriesKey, invalidKey)
      XCTAssertTrue(message.contains("16 samples"))
      failureDelivered.fulfill()
    }

    await fulfillment(of: [failureDelivered], timeout: 2)
  }

  /// Ensures session startup is idempotent and hidden scenes suspend playback progress.
  func testSessionStartsOnceAndPausesPlaybackWhileHidden() async throws {
    let session = EducationSession()
    session.setSampleCount(32)
    try await Task.sleep(for: .milliseconds(100))
    XCTAssertEqual(session.generation, 0)
    XCTAssertNil(session.frame)

    session.start()
    let firstGeneration = session.generation
    session.start()
    XCTAssertEqual(session.generation, firstGeneration)
    let producedInitialFrame = await waitUntil(timeout: .seconds(6)) { session.frame != nil }
    XCTAssertTrue(producedInitialFrame)

    let firstTime = try XCTUnwrap(session.frame?.scene.timeSeconds)
    session.setOccluded(true)
    session.toggleRunning()
    try await Task.sleep(for: .milliseconds(150))
    XCTAssertEqual(session.frame?.scene.timeSeconds, firstTime)

    session.setOccluded(false)
    let resumedPlayback = await waitUntil(timeout: .seconds(3)) {
      guard let time = session.frame?.scene.timeSeconds else { return false }
      return time != firstTime
    }
    XCTAssertTrue(resumedPlayback)
    session.toggleRunning()
  }

  /// Ensures a playback tick that arrives while a frame is in flight does not make that frame stale,
  /// so frames slower than a tick still reach the screen, while invalidations still drop old work.
  func testPlaybackTicksDoNotDiscardInFlightFrames() {
    // Frame 5 was in flight when ticks 6 and 7 were requested; the floor is still 5.
    XCTAssertTrue(EducationSession.accepts(generation: 5, floor: 5, shownGeneration: 4))
    // A pause, hide, seek or edit raised the floor to 8.
    XCTAssertFalse(EducationSession.accepts(generation: 7, floor: 8, shownGeneration: 4))
    // Never replace a newer frame with an older one.
    XCTAssertFalse(EducationSession.accepts(generation: 6, floor: 5, shownGeneration: 7))
    XCTAssertTrue(EducationSession.accepts(generation: 1, floor: 1, shownGeneration: nil))
  }

  /// Ensures an oversized workspace file is rejected before any JSON parsing.
  func testOversizedWorkspaceFileIsRejected() {
    let data = Data(count: OtherlightWorkspaceDocument.maximumFileBytes + 1)
    XCTAssertThrowsError(try OtherlightWorkspaceDocument(data: data)) { error in
      guard case WorkspaceDocumentError.fileTooLarge = error else {
        return XCTFail("expected fileTooLarge, got \(error)")
      }
    }
  }

  /// Ensures invalid draft text remains editable without changing accepted simulation state.
  func testInvalidDraftTextIsRetainedWithoutReplacingAcceptedScenario() {
    let session = EducationSession()
    let acceptedScenario = session.scenario
    session.draftPlanetRadiusKilometres = "not-a-number"

    session.applyDraft()

    XCTAssertEqual(session.draftPlanetRadiusKilometres, "not-a-number")
    XCTAssertEqual(session.scenario, acceptedScenario)
    XCTAssertEqual(session.draftValidationErrors[.planetRadius], "Enter a finite number.")
    XCTAssertEqual(
      session.displayState, .error("Correct the highlighted parameters before applying them."))
    XCTAssertEqual(session.calculationStatus, "Parameters need attention")
  }

  /// The cached playback policy follows scenario changes instead of keeping a stale focus (audit V-10).
  func testPlaybackPolicyCacheFollowsTheScenario() {
    let session = EducationSession()
    XCTAssertEqual(
      session.playbackPolicy.centerSeconds, PlaybackClockPolicy.transitFocus(for: session.scenario))
    var next = session.scenario
    next.planet.orbit.meanAnomalyAtEpochRadians += 0.5
    session.scenario = next
    XCTAssertEqual(
      session.playbackPolicy.centerSeconds, PlaybackClockPolicy.transitFocus(for: next))
    XCTAssertEqual(session.playbackPolicy.bounds, PlaybackClockPolicy(scenario: next).bounds)
  }

  /// Applying unedited drafts keeps a full-precision scenario, so histories are not reset (audit V-11).
  func testUneditedApplyKeepsFullPrecisionScenario() {
    let session = EducationSession()
    var scenario = session.scenario
    scenario.moon?.orbit.meanAnomalyAtEpochRadians = 0.1 + 0.2
    scenario.planet.radiusMetres = 7_000_000.000000001
    scenario.planetPhase = .init(
      enabled: true, reflectedAmplitude: 1e-4, thermalAmplitude: 0, lambertian: true,
      reflectedOffsetRadians: 0, thermalOffsetRadians: 0, constantFlux: 0,
      reflectedModel: .cosine, thermalModel: .constant, clampsWeights: true,
      usesPhysicalScaling: false)
    session.scenario = scenario
    session.resetDraft()

    session.applyDraft()

    XCTAssertEqual(session.scenario, scenario)
  }

  /// Confirms the shared workspace file flow saves a document and reports a failed open.
  func testWorkspaceFilesSaveAndFailedOpen() {
    let session = EducationSession()
    let files = WorkspaceFiles()
    files.save(session: session, section: .simulation)
    XCTAssertNotNil(files.document)
    XCTAssertTrue(files.showsExporter)
    XCTAssertNil(files.restore(.failure(CocoaError(.fileReadNoSuchFile)), into: session))
    XCTAssertNotNil(files.errorMessage)
  }

  /// Confirms an invalid field in a disabled phase curve is revealed instead of failing unseen.
  func testInvalidFieldInDisabledPhaseCurveIsRevealed() {
    let session = EducationSession()
    session.interfaceTier = .advanced
    session.draftPlanetPhaseEnabled = false
    session.draftPlanetPhaseReflectedAmplitude = "x"
    session.applyDraft()
    XCTAssertNotNil(session.draftValidationErrors[.planetPhaseReflectedAmplitude])
    XCTAssertTrue(session.draftPlanetPhaseEnabled)
  }

  /// Ensures reset restores every editable draft field and clears its recoverable validation display.
  func testResetDraftRestoresEveryEditableFieldAndDisplayState() {
    let session = EducationSession()
    session.draftPlanetRadiusKilometres = "1"
    session.draftMoonRadiusKilometres = "2"
    session.draftMoonPhaseRadians = "3"
    session.draftGridResolution = "4"
    session.draftLimbDarkeningU1 = "5"
    session.draftLimbDarkeningU2 = "6"
    session.draftPlanetPhaseEnabled = true
    session.draftPlanetPhaseReflectedAmplitude = "7"
    session.draftPlanetPhaseThermalAmplitude = "8"
    session.draftPlanetPhaseConstantFlux = "9"
    session.draftPlanetPhaseReflectedOffsetRadians = "10"
    session.draftPlanetPhaseThermalOffsetRadians = "11"
    session.draftPlanetPhaseReflectedModel = .cosine
    session.draftPlanetPhaseThermalModel = .lambert
    session.draftMoonPhaseEnabled = true
    session.draftMoonPhaseReflectedAmplitude = "12"
    session.draftMoonPhaseThermalAmplitude = "13"
    session.draftMoonPhaseConstantFlux = "14"
    session.draftMoonPhaseReflectedOffsetRadians = "15"
    session.draftMoonPhaseThermalOffsetRadians = "16"
    session.draftMoonPhaseReflectedModel = .cosine
    session.draftMoonPhaseThermalModel = .lambert
    session.applyDraft()

    session.resetDraft()

    let expected = EducationDraftPolicy.values(for: session.scenario)
    XCTAssertEqual(session.draftPlanetRadiusKilometres, expected.planet)
    XCTAssertEqual(session.draftMoonRadiusKilometres, expected.moon)
    XCTAssertEqual(session.draftMoonPhaseRadians, expected.phase)
    XCTAssertEqual(session.draftGridResolution, expected.gridResolution)
    XCTAssertEqual(session.draftLimbDarkeningU1, expected.limbDarkeningU1)
    XCTAssertEqual(session.draftLimbDarkeningU2, expected.limbDarkeningU2)
    XCTAssertEqual(session.draftPlanetPhaseEnabled, expected.planetPhase.enabled)
    XCTAssertEqual(
      session.draftPlanetPhaseReflectedAmplitude, expected.planetPhase.reflectedAmplitude)
    XCTAssertEqual(session.draftPlanetPhaseThermalAmplitude, expected.planetPhase.thermalAmplitude)
    XCTAssertEqual(session.draftPlanetPhaseConstantFlux, expected.planetPhase.constantFlux)
    XCTAssertEqual(
      session.draftPlanetPhaseReflectedOffsetRadians, expected.planetPhase.reflectedOffsetRadians)
    XCTAssertEqual(
      session.draftPlanetPhaseThermalOffsetRadians, expected.planetPhase.thermalOffsetRadians)
    XCTAssertEqual(session.draftPlanetPhaseReflectedModel, expected.planetPhase.reflectedModel)
    XCTAssertEqual(session.draftPlanetPhaseThermalModel, expected.planetPhase.thermalModel)
    XCTAssertEqual(session.draftMoonPhaseEnabled, expected.moonPhase.enabled)
    XCTAssertEqual(session.draftMoonPhaseReflectedAmplitude, expected.moonPhase.reflectedAmplitude)
    XCTAssertEqual(session.draftMoonPhaseThermalAmplitude, expected.moonPhase.thermalAmplitude)
    XCTAssertEqual(session.draftMoonPhaseConstantFlux, expected.moonPhase.constantFlux)
    XCTAssertEqual(
      session.draftMoonPhaseReflectedOffsetRadians, expected.moonPhase.reflectedOffsetRadians)
    XCTAssertEqual(
      session.draftMoonPhaseThermalOffsetRadians, expected.moonPhase.thermalOffsetRadians)
    XCTAssertEqual(session.draftMoonPhaseReflectedModel, expected.moonPhase.reflectedModel)
    XCTAssertEqual(session.draftMoonPhaseThermalModel, expected.moonPhase.thermalModel)
    XCTAssertTrue(session.draftValidationErrors.isEmpty)
    XCTAssertEqual(session.displayState, .empty)
  }

  /// Ensures a bad Advanced-only field switches the Essential tier so its error is visible.
  func testInvalidAdvancedFieldRevealsAdvancedTier() {
    let session = EducationSession()
    session.setInterfaceTier(.essential)
    session.draftGridResolution = "not-a-grid"

    session.applyDraft()

    XCTAssertEqual(session.interfaceTier, .advanced)
    XCTAssertEqual(session.draftGridResolution, "not-a-grid")
    XCTAssertNotNil(session.draftValidationErrors[.gridResolution])
  }

  /// Ensures supported advanced V4 photometry remains a recoverable draft until Apply succeeds.
  func testAdvancedPhotometryDraftPreservesInvalidTextAndAppliesSupportedValues() {
    let session = EducationSession()
    let acceptedScenario = session.scenario
    session.draftGridResolution = "not-a-grid"

    session.applyDraft()

    XCTAssertEqual(session.draftGridResolution, "not-a-grid")
    XCTAssertEqual(session.scenario, acceptedScenario)
    XCTAssertEqual(session.draftValidationErrors[.gridResolution], "Enter a finite number.")

    session.draftGridResolution = "300"
    session.draftLimbDarkeningU1 = "0.42"
    session.draftLimbDarkeningU2 = "0.18"
    session.draftPlanetPhaseEnabled = true
    session.draftPlanetPhaseReflectedAmplitude = "0.004"
    session.draftPlanetPhaseThermalAmplitude = "0.002"
    session.draftPlanetPhaseConstantFlux = "0.0001"
    session.draftPlanetPhaseReflectedOffsetRadians = "0.15"
    session.draftPlanetPhaseThermalOffsetRadians = "-0.2"
    session.draftPlanetPhaseReflectedModel = .cosine
    session.draftPlanetPhaseThermalModel = .lambert

    session.applyDraft()

    XCTAssertEqual(session.scenario.gridResolution, 300)
    XCTAssertEqual(session.scenario.star.limbDarkeningU1, 0.42)
    XCTAssertEqual(session.scenario.star.limbDarkeningU2, 0.18)
    XCTAssertEqual(session.scenario.planetPhase?.reflectedAmplitude, 0.004)
    XCTAssertEqual(session.scenario.planetPhase?.thermalModel, .lambert)
    XCTAssertEqual(session.scenario.planetPhase?.reflectedOffsetRadians, 0.15)
  }

  /// Verifies detached-binary V4 gates preserve drafts, guard reveal, unlock controls, and round-trip state.
  func testDetachedBinaryLabGuardsRevealAndRestoresWorkspaceState() throws {
    let session = EducationSession()
    session.selectScenario(id: ScenarioCatalog.detachedBinaryLab.identifier)

    XCTAssertTrue(session.isDetachedBinaryLab)
    XCTAssertFalse(session.isBinaryLabSkyVisible)
    XCTAssertTrue(session.isParameterEditingLocked)
    XCTAssertFalse(session.canRevealBinaryLabSky)
    let accepted = session.scenario
    session.draftGridResolution = "not-a-grid"
    session.applyDraft()
    XCTAssertEqual(session.draftGridResolution, "not-a-grid")
    XCTAssertEqual(session.scenario, accepted)

    session.setBinaryLabHypothesis(.primaryEclipseDeepest)
    XCTAssertFalse(session.isParameterEditingLocked)
    XCTAssertTrue(session.canRevealBinaryLabSky)
    session.revealBinaryLabSky()
    XCTAssertTrue(session.isBinaryLabSkyVisible)
    session.draftGridResolution = "300"
    session.draftLimbDarkeningU1 = "0.4"
    session.draftLimbDarkeningU2 = "0.2"
    session.applyDraft()
    XCTAssertEqual(session.scenario.gridResolution, 300)
    XCTAssertEqual(session.scenario.detachedBinary?.primary.star.limbDarkeningU1, 0.4)
    // The Browser V4 binary has one law; the secondary must match before and after a round trip.
    XCTAssertEqual(session.scenario.detachedBinary?.secondary.star.limbDarkeningU1, 0.4)
    XCTAssertEqual(session.scenario.detachedBinary?.secondary.star.limbDarkeningU2, 0.2)

    let document = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .simulation))
    let restored = EducationSession()
    try restored.restore(workspace: document.workspace)
    XCTAssertTrue(restored.isDetachedBinaryLab)
    XCTAssertTrue(restored.isBinaryLabSkyVisible)
    XCTAssertEqual(restored.binaryLab?.hypothesis, .primaryEclipseDeepest)
    XCTAssertEqual(document.workspace.productContext.lab, "binary-stars")
    XCTAssertEqual(restored.scenario.detachedBinary, session.scenario.detachedBinary)
  }

  /// Writes a Browser workspace's unknown lesson, phase index and lab mode back unchanged.
  func testBrowserLabPositionSurvivesARoundTrip() throws {
    let source = EducationSession()
    source.selectScenario(id: ScenarioCatalog.detachedBinaryLab.identifier)
    let written = try OtherlightWorkspaceDocument(
      workspace: source.workspace(section: .guidedLabs)
    ).encodedData()
    var root = try XCTUnwrap(JSONSerialization.jsonObject(with: written) as? [String: Any])
    var product = try XCTUnwrap(root["productContext"] as? [String: Any])
    var education = try XCTUnwrap(root["education"] as? [String: Any])
    var guided = try XCTUnwrap(education["guidedLab"] as? [String: Any])
    var learning = try XCTUnwrap(guided["learning"] as? [String: Any])
    product["lesson"] = "binary-eclipse-lab"
    learning["lessonId"] = "binary-eclipse-lab"
    learning["stepIndex"] = 2
    learning["phaseIndex"] = 4
    guided["learning"] = learning
    education["guidedLab"] = guided
    root["education"] = education
    root["productContext"] = product
    let document = try OtherlightWorkspaceDocument(
      data: JSONSerialization.data(withJSONObject: root))

    let session = EducationSession()
    try session.restore(workspace: document.workspace)
    XCTAssertEqual(session.selectedLessonID, LessonCatalog.lessons[0].id)
    // The kept section wins over the one the host asks for.
    let saved = session.workspace(section: .simulation)
    XCTAssertEqual(saved.productContext.mode, .lab)
    XCTAssertEqual(saved.productContext.lesson, "binary-eclipse-lab")
    XCTAssertEqual(
      saved.education.guidedLab?.learning, document.workspace.education.guidedLab?.learning)
  }

  /// Applies photometry edits to a binary whose lab gates are switched off.
  func testDisabledBinaryLabStillAppliesParameterEdits() {
    let session = EducationSession()
    session.selectScenario(id: ScenarioCatalog.detachedBinaryLab.identifier)
    session.scenario.binaryLab?.enabled = false
    session.draftLimbDarkeningU1 = "0.4"
    session.applyDraft()
    XCTAssertEqual(session.scenario.detachedBinary?.primary.star.limbDarkeningU1, 0.4)
  }

  /// Asks before replacing unsaved answers or edits, and not for a clean or saved session.
  func testOpeningAWorkspaceConfirmsOnlyUnsavedWork() throws {
    let session = EducationSession()
    let files = WorkspaceFiles()
    let folder = ProcessInfo.processInfo.environment["TMPDIR"] ?? NSTemporaryDirectory()
    let url = URL(fileURLWithPath: folder)
      .appendingPathComponent("confirm-\(UUID().uuidString).otherlight")
    try OtherlightWorkspaceDocument(workspace: session.workspace(section: .guidedLabs))
      .encodedData().write(to: url)
    defer { try? FileManager.default.removeItem(at: url) }
    XCTAssertFalse(session.hasUnsavedWork)
    XCTAssertEqual(files.restore(.success(url), into: session), .guidedLabs)
    XCTAssertNil(files.pendingDocument)

    session.setGuidedResponse("an answer", for: "kepler-geometry.observe")
    XCTAssertNil(files.restore(.success(url), into: session))
    XCTAssertEqual(session.guidedResponse(for: "kepler-geometry.observe"), "an answer")
    let pending = try XCTUnwrap(files.pendingDocument)
    XCTAssertEqual(files.replace(with: pending, in: session), .guidedLabs)
    XCTAssertEqual(session.guidedResponse(for: "kepler-geometry.observe"), "")

    session.draftPlanetRadiusKilometres = "1.6e5"
    XCTAssertTrue(session.hasUnsavedWork)
    session.applyDraft()
    XCTAssertTrue(session.hasUnsavedWork, "applied parameters are not saved yet")

    session.setGuidedResponse("another", for: "kepler-geometry.observe")
    session.draftPlanetRadiusKilometres = "1.7e5"
    files.save(session: session, section: .simulation)
    files.exportFinished(.success(url), session: session)
    XCTAssertEqual(session.savedAnswers, session.learnerAnswers)
    XCTAssertNotNil(files.notice)
  }

  /// Choosing another scenario leaves the lesson, section and hypothesis of an opened file behind.
  func testSelectingAScenarioDropsWhatBelongedToTheOpenedFile() throws {
    let session = EducationSession()
    session.selectScenario(id: "default")
    session.keptLessonID = "binary-eclipse-lab"
    session.keptSection = .guidedLabs
    session.savedAnswers.hypothesis = .primaryEclipseDeepest
    session.selectScenario(id: "kepler-planet-only")
    let saved = session.workspace(section: .simulation)
    XCTAssertEqual(saved.productContext.lesson, session.selectedLessonID)
    XCTAssertEqual(saved.productContext.mode, .simulation)
    XCTAssertFalse(session.hasUnsavedWork)
  }

  /// Draws the body with the larger z, which is nearer to the observer, last.
  func testSkyBodiesAreDrawnFarToNear() {
    let points = [
      SkyPoint(body: "planet", position: .init(x: 0, y: 0, z: 2)),
      SkyPoint(body: "moon", position: .init(x: 0, y: 0, z: 1)),
    ]
    XCTAssertEqual(SkyCanvas.drawOrder(points).map(\.body), ["star", "moon", "planet"])
    let behind = SkyPoint(body: "planet", position: .init(x: 0, y: 0, z: -1))
    XCTAssertEqual(
      SkyCanvas.drawOrder([behind, points[1]]).map(\.body), ["planet", "star", "moon"])
    let binary = ["starA", "starB"].enumerated().map { index, name in
      SkyPoint(body: name, position: .init(x: 0, y: 0, z: 1 - Double(index) * 2))
    }
    XCTAssertEqual(SkyCanvas.drawOrder(binary).map(\.body), ["starB", "starA"])
  }

  /// Keeps an imported grid outside the editable range when only another field changes.
  func testUnchangedImportedGridResolutionDoesNotBlockApply() {
    let session = EducationSession()
    session.scenario.gridResolution = 40
    session.resetDraft()
    session.draftPlanetRadiusKilometres = String(session.scenario.planet.radiusMetres * 1.1 / 1_000)
    let expectedRadius = session.scenario.planet.radiusMetres * 1.1
    session.applyDraft()
    XCTAssertEqual(session.scenario.planet.radiusMetres, expectedRadius, accuracy: 1e-6)
    XCTAssertEqual(session.scenario.gridResolution, 40)
    session.draftGridResolution = "41"
    session.applyDraft()
    XCTAssertEqual(session.scenario.gridResolution, 40, "an edited grid still needs 60...1024")
  }

  /// Ensures accepted workspace state round-trips and unsupported schema versions fail clearly.
  func testWorkspaceDocumentRoundTripsAcceptedStateAndRejectsUnknownVersion() throws {
    let session = EducationSession()
    session.selectScenario(id: ScenarioCatalog.limbDarkeningVariation.identifier)
    session.completeCurrentLesson()
    XCTAssertTrue(session.completedLessonIDs.isEmpty)
    session.draftPlanetRadiusKilometres = "not-a-number"
    session.applyDraft()

    let document = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .guidedLabs))
    let data = try document.encodedData()
    let decoded = try OtherlightWorkspaceDocument(data: data)

    XCTAssertEqual(decoded.workspace.schemaVersion, "workspace-v1")
    XCTAssertEqual(decoded.workspace.productContext.mode, .lab)
    XCTAssertEqual(try decoded.workspace.educationScenario(), session.scenario)
    XCTAssertEqual(
      decoded.workspace.education.guidedLab?.learning.lessonID, session.selectedLessonID)
    XCTAssertEqual(decoded.workspace.education.guidedLab?.learning.passedStepIDs, [])
    XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("not-a-number"))

    let unsupported = Data(
      String(decoding: data, as: UTF8.self)
        .replacingOccurrences(of: "workspace-v1", with: "workspace-v0")
        .utf8)
    XCTAssertThrowsError(try OtherlightWorkspaceDocument(data: unsupported)) { error in
      XCTAssertEqual(
        error.localizedDescription, "Unsupported workspace schema version: workspace-v0.")
    }
  }

  /// Ensures Browser step ids restore lesson completion, legacy lesson ids still do, and labs are checked.
  func testGuidedProgressIDsAndLabIDsFollowBrowserContract() throws {
    let session = EducationSession()
    session.preservedPassedStepIDs = ["kepler-step-1", "kepler-step-2"]
    let browserStyle = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .guidedLabs))
    let restored = EducationSession()
    try restored.restore(workspace: browserStyle.workspace)
    XCTAssertEqual(restored.completedLessonIDs, ["kepler-geometry"])

    session.preservedPassedStepIDs = ["curve-reading-lab"]
    let legacy = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .guidedLabs))
    try restored.restore(workspace: legacy.workspace)
    XCTAssertEqual(restored.completedLessonIDs, ["curve-reading-lab"])

    let data = try browserStyle.encodedData()
    let text = String(decoding: data, as: UTF8.self)
    let alias = Data(
      text.replacingOccurrences(of: "\"transit-exomoon\"", with: "\"binary-lab\"").utf8)
    XCTAssertEqual(
      try OtherlightWorkspaceDocument(data: alias).workspace.productContext.lab, "binary-stars")
    let unknown = Data(
      text.replacingOccurrences(of: "\"transit-exomoon\"", with: "\"mystery-lab\"").utf8)
    XCTAssertThrowsError(try OtherlightWorkspaceDocument(data: unknown))
  }

  /// Ensures new exports advertise Otherlight while legacy workspace files remain importable.
  func testWorkspaceDocumentRetainsLegacyImportTypes() {
    XCTAssertEqual(
      UTType.otherlightWorkspace.identifier, "com.sebastianspicker.Otherlight.workspace")
    XCTAssertEqual(UTType.otherlightWorkspaceFile.preferredFilenameExtension, "otherlight")
    // Type identifiers ignore case, and the system returns imported ones in lower case.
    XCTAssertEqual(
      UTType.legacyTransitLabWorkspace.identifier.lowercased(),
      "com.sebastianspicker.transitlightcurvelab.workspace")
    XCTAssertEqual(UTType.legacyTransitLabWorkspaceFile.preferredFilenameExtension, "transitlab")
    XCTAssertTrue(
      OtherlightWorkspaceDocument.readableContentTypes.contains(.legacyTransitLabWorkspace))
    XCTAssertTrue(
      OtherlightWorkspaceDocument.readableContentTypes.contains(.legacyTransitLabWorkspaceFile))
  }

  /// Ensures canonical browser V4 scenarios import through the workspace boundary unchanged.
  func testWorkspaceDocumentImportsCanonicalBrowserV4Scenario() throws {
    let repositoryRoot = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
    let fixtureURL = repositoryRoot.appendingPathComponent(
      "contracts/education-v4/fixtures/scenarios.json")
    let fixture = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: Data(contentsOf: fixtureURL)) as? [String: Any])
    let scenarios = try XCTUnwrap(fixture["scenarios"] as? [[String: Any]])
    let browserScenario = try XCTUnwrap(scenarios.first?["scenario"] as? [String: Any])
    let workspace: [String: Any] = [
      "schemaVersion": "workspace-v1",
      "productContext": [
        "profile": "education", "mode": "simulation", "ui": "essential",
        "source": "preset", "scenario": "default", "lab": "transit-exomoon",
        "lesson": "kepler-geometry", "runtime": "interactive",
      ],
      "education": ["scenario": browserScenario],
    ]

    let document = try OtherlightWorkspaceDocument(
      data: JSONSerialization.data(withJSONObject: workspace, options: [.sortedKeys]))

    var expected = ScenarioCatalog.default
    // The Browser fixture keeps the moon that the app's default system no longer has.
    expected.moon = ScenarioCatalog.limbDarkeningVariation.moon
    expected.moonPhase = ScenarioCatalog.limbDarkeningVariation.moonPhase
    expected.planetPhase?.thermalModel = .cosine
    expected.moonPhase?.thermalModel = .cosine
    expected.dayNightVisibility = .init(
      enabled: true, reflectedModel: .lambert, thermalModel: .constant, clamp: true)
    // The canonical Browser fixture carries its exposure settings; the import keeps them for re-save.
    expected.browserPhotometryPassthrough = .init(cadenceSec: 60, nSubsamples: 9, baselineFlux: 1)
    XCTAssertEqual(try document.workspace.educationScenario(), expected)
  }

  /// Ensures the scenario key check matches the Browser: `runtime` optional, `baselineFlux` unknown.
  func testWorkspaceScenarioRuntimeIsOptionalAndBaselineFluxRejected() throws {
    var scenario = try XCTUnwrap(
      JSONSerialization.jsonObject(
        with: JSONEncoder().encode(BrowserV4Export.scenario(from: ScenarioCatalog.default)))
        as? [String: Any])
    /// Wraps a scenario object in a minimal workspace document.
    func data(_ scenario: [String: Any]) throws -> Data {
      try JSONSerialization.data(
        withJSONObject: [
          "schemaVersion": "workspace-v1",
          "productContext": [
            "profile": "education", "mode": "simulation", "ui": "essential",
            "source": "preset", "scenario": "default", "lab": "transit-exomoon",
            "lesson": "kepler-geometry", "runtime": "interactive",
          ],
          "education": ["scenario": scenario],
        ] as [String: Any])
    }
    scenario["runtime"] = nil
    _ = try OtherlightWorkspaceDocument(data: data(scenario))
    scenario["baselineFlux"] = 1
    XCTAssertThrowsError(try OtherlightWorkspaceDocument(data: data(scenario)))
  }

  /// Ensures a workspace asking for more than 25 reference substeps restores clamped and says so (D-5).
  func testRestoringTooManyReferenceSubstepsReturnsANotice() throws {
    let session = EducationSession()
    session.setRuntimeMode(.reference)
    let fitting = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .simulation)
    )
    .encodedData()
    // A hand-edited or Browser-written file can carry more substeps than the app writes.
    var root = try XCTUnwrap(JSONSerialization.jsonObject(with: fitting) as? [String: Any])
    var education = try XCTUnwrap(root["education"] as? [String: Any])
    var scenario = try XCTUnwrap(education["scenario"] as? [String: Any])
    var runtime = try XCTUnwrap(scenario["runtime"] as? [String: Any])
    runtime["referenceSubsteps"] = 30
    scenario["runtime"] = runtime
    education["scenario"] = scenario
    root["education"] = education
    let data = try JSONSerialization.data(withJSONObject: root)
    let restored = EducationSession()
    let notice = try restored.restore(workspace: OtherlightWorkspaceDocument(data: data).workspace)
    XCTAssertEqual(restored.referenceSubsteps, 25)
    XCTAssertEqual(notice, "Reference mode uses at most 25 substeps; this workspace asks for 30.")
    XCTAssertNil(
      try restored.restore(workspace: OtherlightWorkspaceDocument(data: fitting).workspace))
  }

  /// Ensures a valid reference workspace restores its execution semantics without history state.
  func testReferenceWorkspaceRoundTripsModeWithoutHistories() throws {
    let session = EducationSession()
    session.setRuntimeMode(.reference)
    let data = try OtherlightWorkspaceDocument(workspace: session.workspace(section: .simulation))
      .encodedData()
    let restored = EducationSession()
    try restored.restore(workspace: OtherlightWorkspaceDocument(data: data).workspace)

    XCTAssertEqual(restored.runtimeMode, .reference)
    XCTAssertEqual(
      restored.referenceSubsteps, EducationRuntimeConfiguration.defaultReferenceSubsteps)
    XCTAssertTrue(restored.lightCurveHistory.samples.isEmpty)
    XCTAssertEqual(restored.transitEventCount, 0)
  }

  /// Ensures scientific profile claims require their matching scientific payload.
  func testWorkspaceDocumentRequiresScientificPayloadExactlyForScientificProfile() throws {
    let session = EducationSession()
    let data = try OtherlightWorkspaceDocument(workspace: session.workspace(section: .simulation))
      .encodedData()
    let object = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: data) as? [String: Any])
    var scientificWithoutRequest = object
    var productContext = try XCTUnwrap(object["productContext"] as? [String: Any])
    productContext["profile"] = "scientific"
    scientificWithoutRequest["productContext"] = productContext

    XCTAssertThrowsError(
      try OtherlightWorkspaceDocument(
        data: JSONSerialization.data(withJSONObject: scientificWithoutRequest))
    ) { error in
      XCTAssertEqual(
        error.localizedDescription,
        "This workspace is not supported by the native education app.")
    }
  }

  /// Ensures validated scientific requests import and unsupported fields are rejected.
  func testWorkspaceDocumentStrictlyImportsValidatedScientificRequest() throws {
    let session = EducationSession()
    let educationData = try OtherlightWorkspaceDocument(
      workspace: session.workspace(section: .simulation)
    ).encodedData()
    var workspace = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: educationData) as? [String: Any])
    var productContext = try XCTUnwrap(workspace["productContext"] as? [String: Any])
    productContext["profile"] = "scientific"
    workspace["productContext"] = productContext

    let contractURL = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .appendingPathComponent("contracts/science-v5/contract-cases.json")
    let contract = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: Data(contentsOf: contractURL)) as? [String: Any])
    let request = try XCTUnwrap(contract["validForwardRequest"] as? [String: Any])
    workspace["scientific"] = ["request": request]

    let document = try OtherlightWorkspaceDocument(
      data: JSONSerialization.data(withJSONObject: workspace, options: [.sortedKeys]))
    let decodedRequest = try XCTUnwrap(document.workspace.scientific?.request)
    let expectedFingerprint = try XCTUnwrap(
      contract["validForwardRequestCanonicalSha256"] as? String)
    XCTAssertEqual(
      try ScienceCanonicalJSON.requestFingerprint(decodedRequest),
      expectedFingerprint)

    var unknownRequest = request
    unknownRequest["unsupported"] = true
    workspace["scientific"] = ["request": unknownRequest]
    XCTAssertThrowsError(
      try OtherlightWorkspaceDocument(
        data: JSONSerialization.data(withJSONObject: workspace, options: [.sortedKeys]))
    ) { error in
      XCTAssertTrue(error.localizedDescription.contains("unsupported"))
    }

    var nullDistanceRequest = request
    var nullDistanceScenario = try XCTUnwrap(nullDistanceRequest["scenario"] as? [String: Any])
    var nullDistanceObserver = try XCTUnwrap(nullDistanceScenario["observer"] as? [String: Any])
    nullDistanceObserver["distanceM"] = NSNull()
    nullDistanceScenario["observer"] = nullDistanceObserver
    nullDistanceRequest["scenario"] = nullDistanceScenario
    workspace["scientific"] = ["request": nullDistanceRequest]
    XCTAssertThrowsError(
      try OtherlightWorkspaceDocument(
        data: JSONSerialization.data(withJSONObject: workspace, options: [.sortedKeys])))
  }

  /// Ensures an edit during initial calculation schedules a replacement series request.
  func testChangingSamplesDuringInitialBuildSchedulesReplacement() async {
    let session = EducationSession()
    session.start()
    session.setSampleCount(32)

    let producedReplacement = await waitUntil(timeout: .seconds(8)) {
      session.frame?.plot.points.count == 32
    }
    XCTAssertTrue(producedReplacement)
    XCTAssertEqual(session.frame?.series.key.samples, 32)
  }

  /// Ensures sampled light-curve endpoints align with the shared playback domain.
  func testPlaybackDomainMatchesLightCurveDomain() async throws {
    let runtime = SimulationRuntime()
    let scenario = ScenarioCatalog.default
    let transit = PlaybackClockPolicy.transitFocus(for: scenario)
    let key = SeriesKey(revision: 1, scenario: scenario, samples: 32, centerSeconds: transit)
    let frame = try await deliveredFrame(
      from: runtime, request: .init(generation: 1, seriesKey: key, timeSeconds: transit))
    let bounds = PlaybackClockPolicy(scenario: scenario).bounds
    let firstTime = try XCTUnwrap(frame.plot.points.first?.timeSeconds)
    let lastTime = try XCTUnwrap(frame.plot.points.last?.timeSeconds)

    XCTAssertEqual(firstTime, bounds.lowerBound, accuracy: 1e-9)
    XCTAssertEqual(lastTime, bounds.upperBound, accuracy: 1e-9)
    XCTAssertEqual(
      frame.series.lightCurveDomain.firstTimeSeconds, bounds.lowerBound, accuracy: 1e-9)
    XCTAssertEqual(
      frame.series.lightCurveDomain.lastTimeSeconds, bounds.upperBound, accuracy: 1e-9)
  }

  /// Ensures request building preserves generation, revision, scenario, and transit-centered key.
  func testCalculationRequestBuilderProducesCurrentSeriesRequest() {
    let scenario = ScenarioCatalog.default
    let request = CalculationRequestBuilder(
      generation: 7, seriesRevision: 3, scenario: scenario, sampleCount: 64, timeSeconds: 42
    ).build()

    XCTAssertEqual(request.generation, 7)
    XCTAssertEqual(request.seriesKey.revision, 3)
    XCTAssertEqual(request.seriesKey.scenario, scenario)
    XCTAssertEqual(request.seriesKey.samples, 64)
    XCTAssertEqual(
      request.seriesKey.centerSeconds,
      SimulationEngine.estimatedTransitCentreSeconds(for: scenario), accuracy: 1e-9)
    XCTAssertEqual(request.timeSeconds, 42)
  }

  /// Ensures playback caps delayed ticks and keeps wrapped time inside policy bounds.
  func testPlaybackClockPolicyWrapsAndCapsElapsedTime() {
    let policy = PlaybackClockPolicy(scenario: ScenarioCatalog.default)
    let nearEnd = policy.bounds.upperBound - 1
    let expected = policy.advancedTime(
      from: nearEnd, elapsedSeconds: PlaybackClockPolicy.maximumElapsedSeconds)

    XCTAssertEqual(
      policy.advancedTime(from: nearEnd, elapsedSeconds: 10), expected, accuracy: 1e-9)
    XCTAssertTrue(policy.bounds.contains(expected))
    XCTAssertEqual(
      policy.advancedTime(from: policy.bounds.lowerBound, elapsedSeconds: -1),
      policy.bounds.lowerBound,
      accuracy: 1e-9)
  }

  /// Ensures coordinate mapping rejects invalid domains and clamps valid flux values.
  func testLightCurveCoordinateMapperHandlesZeroSpanDomainBoundsAndFluxClamping() throws {
    let bounds = CGRect(x: 24, y: 24, width: 120, height: 60)
    let zeroSpan = LightCurveCoordinateMapper(
      domain: .init(
        firstTimeSeconds: 5, lastTimeSeconds: 5, lowerFlux: 0.9, upperFlux: 1.1),
      size: CGSize(width: 168, height: 108))
    XCTAssertNil(zeroSpan.point(timeSeconds: 5, flux: 1))

    let mapper = LightCurveCoordinateMapper(
      domain: .init(
        firstTimeSeconds: 10, lastTimeSeconds: 20, lowerFlux: 0.9, upperFlux: 1.1),
      size: CGSize(width: 168, height: 108))
    XCTAssertNil(mapper.point(timeSeconds: 9.999, flux: 1))
    XCTAssertNil(mapper.point(timeSeconds: 20.001, flux: 1))

    let highFlux = try XCTUnwrap(mapper.point(timeSeconds: 10, flux: 2))
    let lowFlux = try XCTUnwrap(mapper.point(timeSeconds: 20, flux: 0))
    XCTAssertEqual(highFlux.x, bounds.minX, accuracy: 1e-9)
    XCTAssertEqual(highFlux.y, bounds.minY, accuracy: 1e-9)
    XCTAssertEqual(lowFlux.x, bounds.maxX, accuracy: 1e-9)
    XCTAssertEqual(lowFlux.y, bounds.maxY, accuracy: 1e-9)
  }

  /// Ensures the packaged real-system catalog can populate native scenario selection.
  func testBundledSnapshotIsAvailable() throws {
    XCTAssertEqual(BundledRealSystems.labels.count, 17)
    XCTAssertNoThrow(try BundledRealSystems.scenario(id: "ph2-b"))
  }

  /// Awaits a single successful runtime delivery while failing the test on an outcome error.
  private func deliveredFrame(
    from runtime: SimulationRuntime, request: CalculationRequest
  ) async throws -> PresentationFrame {
    let delivered = expectation(description: "frame \(request.generation) delivered")
    var captured: PresentationFrame?
    await runtime.submit(request) { outcome in
      switch outcome {
      case .success(let frame): captured = frame
      case .failure(_, _, let message): XCTFail(message)
      }
      delivered.fulfill()
    }
    await fulfillment(of: [delivered], timeout: 6)
    return try XCTUnwrap(captured)
  }

  /// Polls a main-actor condition until its bounded test deadline expires.
  private func waitUntil(
    timeout: Duration, condition: @escaping @MainActor () -> Bool
  ) async -> Bool {
    let clock = ContinuousClock()
    let deadline = clock.now.advanced(by: timeout)
    while clock.now < deadline {
      if condition() { return true }
      try? await Task.sleep(for: .milliseconds(20))
    }
    return condition()
  }
}
