// Verifies durable native playback, diagnostic history, guided-state, and export behavior.
import TransitCore
import TransitEducation
import XCTest

@testable import Otherlight

/// Verifies bounded local history, playback policy, export data, and workspace restoration.
final class SimulationHistoryTests: XCTestCase {
  /// Ensures light-curve history rejects nonfinite values and preserves ordered bounded samples.
  func testLightCurveKeepsFiniteChronologicalDeduplicatedCapacity() {
    var history = LightCurveHistory()
    history.append(timeSeconds: 2, flux: 0.98)
    history.append(timeSeconds: 1, flux: 0.99)
    history.append(timeSeconds: 2, flux: 0.97)
    history.append(timeSeconds: .nan, flux: 0.5)
    for time in 3...2_002 { history.append(timeSeconds: Double(time), flux: 1) }
    XCTAssertEqual(history.samples.count, 2_000)
    XCTAssertEqual(history.samples.first?.timeSeconds, 3)
    XCTAssertEqual(history.samples.last?.timeSeconds, 2_002)
    XCTAssertEqual(history.csv.components(separatedBy: "\n").first, "time_s,flux")
    history.clear()
    history.undoClear()
    XCTAssertEqual(history.samples.count, 2_000)
    history.reset()
    XCTAssertTrue(history.samples.isEmpty)
  }

  /// Evicts the oldest recording, not the smallest time: playback wraps to earlier times.
  func testFullCurveKeepsNewlyRecordedEarlierSample() {
    var history = LightCurveHistory()
    for time in 1_000..<3_000 { history.append(timeSeconds: Double(time), flux: 1) }
    history.append(timeSeconds: 1, flux: 0.99)
    XCTAssertEqual(history.samples.count, 2_000)
    XCTAssertEqual(history.samples.first?.timeSeconds, 1)
    XCTAssertEqual(history.samples.dropFirst().first?.timeSeconds, 1_001)
  }

  /// Keeps cleared timing history cleared while playback wraps to an earlier time.
  func testPlaybackWrapBelowTheClearFloorKeepsHistoryEmpty() {
    var timing = TransitEventHistory()
    /// Builds a raw planet transit event centred at `center` seconds.
    func event(_ center: Double) -> TransitEvent {
      .init(body: .planet, centerSeconds: center, observedFlux: 0.99, series: .raw)
    }
    timing.append(event(100), currentTimeSeconds: 150)
    timing.clear()
    XCTAssertFalse(TransitEventHistory().isHeldByClear(for: .planet))
    timing.append(event(40), currentTimeSeconds: 50)
    XCTAssertTrue(timing.events.isEmpty)
    XCTAssertTrue(timing.isHeldByClear(for: .planet), "the view says how to record again")
    timing.liftClearFloor()
    XCTAssertFalse(timing.isHeldByClear(for: .planet))
  }

  /// A re-solved moon centre about 1 ms away replaces its event instead of adding one (audit V-32).
  func testNearlyEqualCentresAreOneEvent() {
    var history = TransitEventHistory()
    history.append(
      .init(body: .moon, centerSeconds: 1_000, observedFlux: 0.99, series: .raw),
      currentTimeSeconds: 2_000)
    history.append(
      .init(body: .moon, centerSeconds: 1_000.001, observedFlux: 0.99, series: .raw),
      currentTimeSeconds: 2_000)
    XCTAssertEqual(history.events[.moon]?.count, 1)
    history.clear()
    history.append(
      .init(body: .moon, centerSeconds: 1_000.002, observedFlux: 0.99, series: .raw),
      currentTimeSeconds: 2_000)
    XCTAssertNil(history.events[.moon])
  }

  /// Ensures timing history fits O-C residuals and restores exactly one cleared snapshot.
  func testTransitHistoryUsesLeastSquaresOcAndOneLevelUndo() {
    var history = TransitEventHistory()
    for ordinal in 0..<4 {
      history.append(
        .init(
          body: .planet, centerSeconds: 100 + Double(ordinal) * 10, observedFlux: 0.99, series: .raw
        ), currentTimeSeconds: 200)
    }
    history.append(
      .init(body: .planet, centerSeconds: 120, observedFlux: 0.98, series: .raw),
      currentTimeSeconds: 200)
    history.append(
      .init(body: .moon, centerSeconds: .infinity, observedFlux: 1, series: .raw),
      currentTimeSeconds: 200)
    history.append(
      .init(body: .moon, centerSeconds: 150, observedFlux: 1, series: .raw), currentTimeSeconds: 200
    )
    XCTAssertEqual(history.events[.planet]?.count, 4)
    XCTAssertEqual(history.events[.planet]?[2].observedFlux, 0.98)
    XCTAssertEqual(history.ephemeris(for: .planet)?.periodSeconds ?? .nan, 10, accuracy: 1e-10)
    XCTAssertEqual(
      history.residualSummaryMilliseconds(for: .planet).latest ?? .nan, 0, accuracy: 1e-8)
    XCTAssertEqual(history.residualSummaryMilliseconds(for: .planet).rms ?? .nan, 0, accuracy: 1e-8)
    XCTAssertTrue(history.csv.contains("center_s,oc_ms"))
    XCTAssertTrue(history.csv.contains("moon,0,150.0,,raw,1.0"))
    history.clear()
    history.undoClear()
    XCTAssertEqual(history.events[.planet]?.count, 4)
  }

  /// Keeps the clear undo while the same frame is re-recorded, and drops it only for new data.
  func testClearUndoSurvivesRerecordingOfTheClearedFrame() {
    var curve = LightCurveHistory()
    curve.append(timeSeconds: 1, flux: 0.99)
    curve.append(timeSeconds: 2, flux: 0.98)
    curve.clear()
    curve.append(timeSeconds: 2, flux: 0.98)
    XCTAssertTrue(curve.samples.isEmpty)
    curve.undoClear()
    XCTAssertEqual(curve.samples.count, 2)
    curve.clear()
    curve.append(timeSeconds: 3, flux: 0.97)
    curve.undoClear()
    XCTAssertEqual(curve.samples.map(\.timeSeconds), [3])

    var timing = TransitEventHistory()
    /// Builds a raw planet transit event centred at `center` seconds.
    func event(_ center: Double) -> TransitEvent {
      .init(body: .planet, centerSeconds: center, observedFlux: 0.99, series: .raw)
    }
    timing.append(event(100), currentTimeSeconds: 150)
    timing.append(event(110), currentTimeSeconds: 150)
    timing.clear()
    // The policy re-emits every earlier centre each frame; none of them may refill the history.
    timing.append(event(100), currentTimeSeconds: 160)
    timing.append(event(110), currentTimeSeconds: 160)
    XCTAssertTrue(timing.events.isEmpty)
    timing.undoClear()
    XCTAssertEqual(timing.events[.planet]?.count, 2)
    timing.clear()
    timing.append(event(120), currentTimeSeconds: 160)
    timing.append(event(100), currentTimeSeconds: 160)
    XCTAssertEqual(timing.events[.planet]?.map(\.centerSeconds), [120])
    timing.undoClear()
    XCTAssertEqual(timing.events[.planet]?.map(\.centerSeconds), [120])
  }

  /// Keeps each body's cleared floor across later clears and drops it once time moves back.
  func testTimingClearFloorMergesPerBodyAndYieldsToARewind() {
    var timing = TransitEventHistory()
    /// Builds a raw event for `body` centred at `center` seconds.
    func event(_ body: TransitBody, _ center: Double) -> TransitEvent {
      .init(body: body, centerSeconds: center, observedFlux: 0.99, series: .raw)
    }
    timing.append(event(.planet, 100), currentTimeSeconds: 150)
    timing.clear()
    timing.append(event(.moon, 120), currentTimeSeconds: 150)
    timing.clear()
    timing.append(event(.planet, 100), currentTimeSeconds: 150)
    XCTAssertNil(timing.events[.planet], "a second clear must keep the planet's floor")

    timing.liftClearFloor()
    timing.append(event(.planet, 40), currentTimeSeconds: 50)
    XCTAssertEqual(
      timing.events[.planet]?.map(\.centerSeconds), [40], "a rewind records transits again")
  }

  /// Throttles summary refreshes only while playing, so a paused Jump updates the caption.
  func testFrameSummaryThrottleIsExactWhilePaused() {
    XCTAssertFalse(FrameSummaryThrottle.isSameGeneration(31, 32, isRunning: false))
    XCTAssertTrue(FrameSummaryThrottle.isSameGeneration(31, 31, isRunning: false))
    XCTAssertTrue(FrameSummaryThrottle.isSameGeneration(31, 32, isRunning: true))
    XCTAssertFalse(FrameSummaryThrottle.isSameGeneration(29, 30, isRunning: true))
  }

  /// Gives each detached-binary star its own radius, keyed by the sky-point identifiers.
  func testSkyBodyRadiiUseStarIdentifiersInTheBinaryLab() throws {
    let scenario = ScenarioCatalog.detachedBinaryLab
    let binary = try XCTUnwrap(scenario.detachedBinary)
    var engine = try SimulationEngine(scenario: scenario)
    let points = try engine.step(at: scenario.epochSeconds).skyPoints
    let radii = SkyBodyRadii.metres(for: scenario)
    for point in points { XCTAssertNotNil(radii[point.body], point.body) }
    XCTAssertEqual(radii[binary.secondary.identifier], binary.secondary.star.radiusMetres)
    XCTAssertEqual(
      SkyBodyRadii.metres(for: ScenarioCatalog.default)["planet"],
      ScenarioCatalog.default.planet.radiusMetres)
  }

  /// Names each export after its content and keeps the extension consistent with the format.
  func testExportFormatsHaveDistinctDefaultFilenames() {
    XCTAssertEqual(ExportFormat.csv.defaultFilename, "transit-light-curve.csv")
    XCTAssertEqual(Set(ExportFormat.allCases.map(\.defaultFilename)).count, 3)
  }

  /// Fits O-C over transit epochs, as the Browser does, when recorded events skip epochs.
  func testOCFitUsesTransitEpochsNotEventIndices() {
    var history = TransitEventHistory()
    for epoch in 0..<4 {
      history.append(
        .init(
          body: .planet, centerSeconds: 100 + Double(epoch) * 10, observedFlux: 0.99, series: .raw),
        currentTimeSeconds: 200)
    }
    for epoch in [0.0, 2, 3] {
      history.append(
        .init(body: .moon, centerSeconds: 101 + epoch * 10, observedFlux: 0.99, series: .raw),
        currentTimeSeconds: 200)
    }
    XCTAssertEqual(history.epochs(for: .moon), [0, 2, 3])
    XCTAssertEqual(history.ephemeris(for: .moon)?.periodSeconds ?? .nan, 10, accuracy: 1e-10)
    XCTAssertEqual(history.residualSummaryMilliseconds(for: .moon).rms ?? .nan, 0, accuracy: 1e-8)
    XCTAssertTrue(history.csv.contains("moon,2,121.0,"))
  }

  /// Ensures playback policy honors pause and wrapping.
  func testPlaybackSpeedCanPauseOrWrap() {
    let policy = PlaybackClockPolicy(scenario: ScenarioCatalog.default)
    XCTAssertEqual(policy.advancedTime(from: 1, elapsedSeconds: 0.1, speed: .paused), 1)
    XCTAssertLessThan(
      policy.advancedTime(from: policy.bounds.upperBound, elapsedSeconds: 0.25, speed: .oneX),
      policy.bounds.upperBound)
  }

  /// Ensures accepted frames populate diagnostic histories used by real export formats.
  @MainActor
  func testAcceptedFrameFeedsDiagnosticHistoriesAndRealExports() async throws {
    let session = EducationSession()
    session.setSampleCount(32)
    session.start()
    for _ in 0..<120 where session.frame == nil {
      try await Task.sleep(for: .milliseconds(50))
    }

    XCTAssertNotNil(session.frame)
    XCTAssertTrue(session.canExport)
    XCTAssertEqual(session.lightCurveHistory.samples.count, 1)
    XCTAssertGreaterThanOrEqual(session.transitEventCount, 2)
    XCTAssertEqual(session.exportDocument.csv.components(separatedBy: "\n").first, "time_s,flux")
    XCTAssertEqual(
      session.exportDocument.oc.components(separatedBy: "\n").first,
      "body,ordinal,center_s,oc_ms,series,flux")
    XCTAssertFalse(session.exportDocument.oc.contains("illustrative_timing_proxy"))
    session.selectScenario(id: ScenarioCatalog.keplerPlanetOnly.identifier)
    XCTAssertFalse(session.canExport)
  }

  /// Ensures a pasted response longer than the document limit still lets the workspace save.
  @MainActor
  func testOverlongGuidedResponseIsCappedSoTheWorkspaceSaves() throws {
    let session = EducationSession()
    let prompt = try XCTUnwrap(session.currentGuidedPhase?.prompts.first)
    session.setGuidedResponse(String(repeating: "a", count: 25_000), for: prompt.responseKey)
    XCTAssertEqual(session.guidedResponse(for: prompt.responseKey).unicodeScalars.count, 20_000)
    XCTAssertNoThrow(
      try OtherlightWorkspaceDocument(workspace: session.workspace(section: .guidedLabs))
        .encodedData())
  }

  /// Ensures durable guided state round-trips while ephemeral playback history does not.
  @MainActor
  func testGuidedStateAndAdvancedTierRoundTripWithoutPlaybackHistory() throws {
    let session = EducationSession()
    let firstPrompt = try XCTUnwrap(session.currentGuidedPhase?.prompts.first)
    session.setGuidedResponse("The flux falls during overlap.", for: firstPrompt.responseKey)
    session.moveGuidedPhase(by: 1)
    let secondPrompt = try XCTUnwrap(session.currentGuidedPhase?.prompts.first)
    session.setGuidedResponse(
      "Projected occultation removes stellar light.", for: secondPrompt.responseKey)
    session.setGuidedComparisonObservation("The larger radius produces the deeper dip.")
    session.setHintLevel(.l3)
    session.setInterfaceTier(.advanced)

    let workspace = session.workspace(section: .guidedLabs)
    let data = try OtherlightWorkspaceDocument(workspace: workspace).encodedData()
    let restored = EducationSession()
    try restored.restore(workspace: OtherlightWorkspaceDocument(data: data).workspace)

    XCTAssertEqual(restored.interfaceTier, .advanced)
    XCTAssertEqual(restored.hintLevel, .l3)
    XCTAssertEqual(restored.guidedPhaseIndex, 1)
    XCTAssertEqual(
      restored.guidedResponse(for: firstPrompt.responseKey), "The flux falls during overlap.")
    XCTAssertEqual(
      restored.guidedComparisonObservation, "The larger radius produces the deeper dip.")
    XCTAssertEqual(restored.currentGuidedRubric.score, 1)
    XCTAssertTrue(restored.lightCurveHistory.samples.isEmpty)
    XCTAssertEqual(restored.transitEventCount, 0)
  }
}
