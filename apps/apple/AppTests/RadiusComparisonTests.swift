// Exercises the A/B radius comparison and the edit of an oblate radius.
import Foundation
import TransitCore
import TransitEducation
import TransitVisualization
import XCTest

@testable import Otherlight

/// Verifies model B in the runtime and the session.
@MainActor
final class RadiusComparisonTests: XCTestCase {
  private let scenario = ScenarioCatalog.default

  /// Another radius of B keeps series A; another A rebuilds B; without B nothing is computed.
  func testRuntimeCachesBSeparatelyFromA() async throws {
    let runtime = SimulationRuntime()
    let half = scenario.planet.radiusMetres / 2

    let plain = try await frame(runtime, generation: 1, radiusB: nil)
    XCTAssertNil(plain.comparison)
    var metrics = await runtime.metrics()
    XCTAssertEqual(metrics.comparisonBuilds, 0)

    let first = try await frame(runtime, generation: 2, radiusB: half)
    _ = try await frame(runtime, generation: 3, radiusB: half, offset: 100)
    let moved = try await frame(runtime, generation: 4, radiusB: half * 1.5)
    metrics = await runtime.metrics()
    XCTAssertEqual(metrics.seriesBuilds, 1)
    XCTAssertEqual(metrics.comparisonBuilds, 2)
    XCTAssertNotEqual(first.comparison?.points, moved.comparison?.points)
    XCTAssertEqual(
      first.comparison?.points.map(\.timeSeconds), first.plot.points.map(\.timeSeconds))

    _ = try await frame(runtime, generation: 5, radiusB: half * 1.5, revision: 2)
    metrics = await runtime.metrics()
    XCTAssertEqual(metrics.seriesBuilds, 2)
    XCTAssertEqual(metrics.comparisonBuilds, 3, "a changed A rebuilds B")
  }

  /// B with A's own radius is A in both modes, and the domain covers both curves.
  func testBUsesTheModeOfAAndTheDomainCoversBoth() async throws {
    for mode in [NativeRuntimeMode.interactive, .reference] {
      let runtime = SimulationRuntime()
      let same = try await frame(
        runtime, generation: 1, radiusB: scenario.planet.radiusMetres, mode: mode)
      XCTAssertEqual(same.comparison?.points, same.plot.points, "\(mode)")
      let larger = try await frame(
        runtime, generation: 2, radiusB: scenario.planet.radiusMetres * 1.3, mode: mode)
      let curve = try XCTUnwrap(larger.comparison)
      let lowest = try XCTUnwrap((larger.plot.points + curve.points).map(\.flux).min())
      XCTAssertLessThan(curve.domain.lowerFlux, lowest)
      XCTAssertLessThan(curve.domain.lowerFlux, larger.series.lightCurveDomain.lowerFlux)
      XCTAssertGreaterThanOrEqual(curve.domain.upperFlux, larger.series.lightCurveDomain.upperFlux)
    }
  }

  /// A failure of B keeps the frame of A and says why.
  func testFailureOfBKeepsA() async throws {
    let failed = try await frame(SimulationRuntime(), generation: 1, radiusB: -1)
    XCTAssertFalse(failed.plot.points.isEmpty)
    XCTAssertNotNil(failed.comparison?.failure)
    XCTAssertTrue(failed.comparison?.points.isEmpty == true)
  }

  /// An outcome of another radius, or of a comparison no longer asked for, is stale.
  func testStaleBIsRejected() {
    XCTAssertFalse(EducationSession.accepts(comparisonRadius: 1, wanted: 2, isDragging: false))
    XCTAssertTrue(EducationSession.accepts(comparisonRadius: 1, wanted: 2, isDragging: true))
    XCTAssertFalse(EducationSession.accepts(comparisonRadius: 1, wanted: nil, isDragging: true))
    XCTAssertFalse(EducationSession.accepts(comparisonRadius: nil, wanted: 2, isDragging: true))
    XCTAssertTrue(EducationSession.accepts(comparisonRadius: nil, wanted: nil, isDragging: false))
  }

  /// B starts at half of A, keeps to the limits and survives Apply.
  func testBStartsAtHalfAndStaysThroughApply() {
    let session = EducationSession()
    session.setComparisonEnabled(true)
    XCTAssertEqual(session.comparisonRadiusMetres, 75_000_000)
    XCTAssertEqual(session.draftComparisonRadiusKilometres, "75000")

    session.dragComparisonRadius(kilometres: 80_000.4)
    XCTAssertEqual(session.comparisonRadiusMetres, 80_000_000)
    session.draftComparisonRadiusKilometres = "999"
    session.commitComparisonDraft()
    XCTAssertEqual(
      session.comparisonRadiusError, "Enter a planet radius between 1,000 and 200,000 km.")
    XCTAssertEqual(session.comparisonRadiusMetres, 80_000_000)
    XCTAssertEqual(session.draftComparisonRadiusKilometres, "999")
    session.draftComparisonRadiusKilometres = "90000"
    session.commitComparisonDraft()
    XCTAssertNil(session.comparisonRadiusError)

    session.draftPlanetRadiusKilometres = "160000"
    session.applyDraft()
    XCTAssertEqual(session.comparisonRadiusMetres, 90_000_000)
  }

  /// B is display only, and another scenario or an opened file turns it off.
  func testBIsNotSavedAndResetsWithTheSystem() throws {
    let session = EducationSession()
    let saved = session.workspace(section: .simulation)
    session.setComparisonEnabled(true)
    XCTAssertEqual(session.workspace(section: .simulation), saved)
    XCTAssertFalse(session.hasUnsavedWork)

    session.selectScenario(id: "kepler-planet-only")
    XCTAssertNil(session.comparisonRadiusMetres)
    session.setComparisonEnabled(true)
    try session.restore(workspace: saved)
    XCTAssertNil(session.comparisonRadiusMetres)
  }

  /// No curve of B is asked for in Guided Labs or in the binary lab.
  func testNoBIsComputedInLabs() {
    let session = EducationSession()
    session.setComparisonEnabled(true)
    session.showSection(.guidedLabs)
    XCTAssertNil(session.effectiveComparisonRadiusMetres)
    session.showSection(.simulation)
    XCTAssertEqual(session.effectiveComparisonRadiusMetres, 75_000_000)
    session.scenario = ScenarioCatalog.detachedBinaryLab
    XCTAssertNil(session.effectiveComparisonRadiusMetres)
  }

  /// The summary names each number once and marks a radius larger than the star.
  func testSummaryWordsBothModels() {
    let points = [PlotPoint(timeSeconds: 0, flux: 1), PlotPoint(timeSeconds: 1, flux: 0.99)]
    let summary = ComparisonSummary(
      scenario: scenario, radiusBMetres: 75_000_000, pointsA: points, pointsB: nil)
    XCTAssertEqual(summary.radiusB, "75,000 km")
    XCTAssertEqual(summary.ratio, "0.5× the radius covers 0.25× the area.")
    XCTAssertEqual(summary.computedA, "1%")
    XCTAssertEqual(summary.computedB, "Not computed")
    XCTAssertEqual(summary.spoken.components(separatedBy: "75,000 km").count, 2)
    let huge = ComparisonSummary(
      scenario: scenario, radiusBMetres: 1e9, pointsA: points, pointsB: points)
    XCTAssertEqual(huge.geometricB, "Outside full-overlap reference")
  }

  /// An edited radius of an oblate planet and moon is still there after save and reopen.
  func testOblateRadiusEditSurvivesARoundTrip() throws {
    var oblate = ScenarioCatalog.exomoonLab
    let shape = BodyShape(oblateness: 0.1, equatorialRadiusMetres: 1e8)
    oblate.planet = Planet(
      radiusMetres: shape.circularRadiusMetres, massKilograms: oblate.planet.massKilograms,
      orbit: oblate.planet.orbit, shape: shape)
    oblate.moon?.shape = BodyShape(oblateness: 0.1, equatorialRadiusMetres: 6e7 / 0.95)
    let session = EducationSession()
    session.scenario = oblate
    session.resetDraft()
    session.draftPlanetRadiusKilometres = "120000"
    session.draftMoonRadiusKilometres = "50000"
    session.applyDraft()

    let data = try OtherlightWorkspaceDocument(workspace: session.workspace(section: .simulation))
      .encodedData()
    let restored = EducationSession()
    try restored.restore(workspace: OtherlightWorkspaceDocument(data: data).workspace)

    XCTAssertEqual(restored.scenario.planet.radiusMetres, 1.2e8, accuracy: 1e-3)
    XCTAssertEqual(
      restored.scenario.planet.shape?.equatorialRadiusMetres ?? 0, 1.2e8 / 0.95, accuracy: 1e-3)
    XCTAssertEqual(restored.scenario.moon?.radiusMetres ?? 0, 5e7, accuracy: 1e-3)
    XCTAssertEqual(
      oblate.withPlanetRadius(metres: 1.2e8).planet.shape, session.scenario.planet.shape)
  }

  /// Submits one request at a time and returns its frame.
  private func frame(
    _ runtime: SimulationRuntime, generation: Int, radiusB: Double?, offset: Double = 0,
    revision: Int = 1, mode: NativeRuntimeMode = .interactive
  ) async throws -> PresentationFrame {
    let centre = PlaybackClockPolicy.transitFocus(for: scenario)
    let key = SeriesKey(
      revision: revision, scenario: scenario, samples: 32, centerSeconds: centre,
      runtimeMode: mode)
    let delivered = expectation(description: "frame \(generation)")
    var captured: PresentationFrame?
    await runtime.submit(
      .init(
        generation: generation, seriesKey: key, timeSeconds: centre + offset, runtimeMode: mode,
        comparisonRadiusMetres: radiusB)
    ) { outcome in
      if case .success(let frame) = outcome { captured = frame }
      delivered.fulfill()
    }
    await fulfillment(of: [delivered], timeout: 20)
    return try XCTUnwrap(captured)
  }
}
