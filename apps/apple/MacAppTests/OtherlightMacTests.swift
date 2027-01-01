// Verifies the session-only macOS V5 publication coordinator and explicit exports.
import AppKit
import Foundation
import TransitCore
import TransitEducation
import TransitScience
import TransitScienceAuthoring
import TransitScienceContracts
import XCTest

@testable import OtherlightMac

/// Exercises cancellation, stale-result suppression, and publication integrity in the Mac host.
@MainActor
final class OtherlightMacTests: XCTestCase {
  /// Confirms explicit cancellation clears state and prevents late publication.
  func testCancelledJobCannotPublish() async throws {
    let publication = try fixturePublication(for: ScenarioCatalog.default)
    let coordinator = ScientificRunExecuting { _, _, cancelled in
      Thread.sleep(forTimeInterval: 0.08)
      if cancelled() { throw CancellationError() }
      return publication
    }
    coordinator.start(scenario: ScenarioCatalog.default)
    coordinator.cancel()
    try await Task.sleep(nanoseconds: 150_000_000)
    XCTAssertEqual(coordinator.state, .cancelled)
    XCTAssertNil(coordinator.publication)
  }

  /// Confirms that cancelling after publication (the window losing focus) keeps the result.
  func testCancelAfterPublicationKeepsResult() async throws {
    let publication = try fixturePublication(for: ScenarioCatalog.default)
    let coordinator = ScientificRunExecuting { _, _, _ in publication }
    coordinator.start(scenario: ScenarioCatalog.default)
    try await Task.sleep(nanoseconds: 100_000_000)
    XCTAssertEqual(coordinator.state, .published)
    coordinator.cancel()
    XCTAssertEqual(coordinator.state, .published)
    XCTAssertNotNil(coordinator.publication)
  }

  /// Confirms an edit to the Education scenario hides the run published for the old one.
  func testPublicationIsHiddenAfterScenarioEdit() async throws {
    let scenario = ScenarioCatalog.default
    let publication = try fixturePublication(for: scenario)
    let coordinator = ScientificRunExecuting { _, _, _ in publication }
    coordinator.start(scenario: scenario)
    try await Task.sleep(nanoseconds: 100_000_000)
    XCTAssertNotNil(coordinator.publication(matching: scenario))
    var edited = scenario
    edited.planet.radiusMetres *= 1.1
    XCTAssertNil(coordinator.publication(matching: edited))
  }

  /// Confirms the menu actions reach the Education session and its workspace files.
  func testMenuActionsDriveTheSessionAndWorkspaceFiles() {
    let session = EducationSession()
    let files = WorkspaceFiles()
    let actions = WorkspaceActions.education(
      session: session, files: files, section: { .simulation })
    actions.toggleRunning()
    XCTAssertTrue(session.isRunning)
    actions.resetSimulation()
    XCTAssertFalse(session.isRunning)
    actions.openWorkspace()
    XCTAssertTrue(files.showsImporter)
    actions.saveWorkspace()
    XCTAssertTrue(files.showsExporter)
  }

  /// The menu saves the section that is visible, and a lab workspace comes back as one.
  func testMenuSaveRecordsTheVisibleSection() {
    let session = EducationSession()
    let files = WorkspaceFiles()
    let actions = WorkspaceActions.education(
      session: session, files: files, section: { .guidedLabs })
    actions.saveWorkspace()
    XCTAssertEqual(files.document?.workspace.productContext.mode, .lab)
    if let document = files.document {
      XCTAssertEqual(files.replace(with: document, in: session), .guidedLabs)
    }
  }

  /// Closing asks only with unsaved work, and only a confirmation closes.
  func testClosingAsksOnlyForUnsavedWork() {
    XCTAssertTrue(
      UnsavedWorkPolicy.proceeds(hasUnsavedWork: false) {
        XCTFail("nothing to ask")
        return false
      })
    XCTAssertFalse(UnsavedWorkPolicy.proceeds(hasUnsavedWork: true) { false })
    XCTAssertTrue(UnsavedWorkPolicy.proceeds(hasUnsavedWork: true) { true })
  }

  /// Cancel is the first and default button of both alerts.
  func testAlertsDefaultToCancel() {
    for (request, title) in [
      (UnsavedWorkPolicy.Request.close, "Close Anyway"), (.quit, "Quit Anyway"),
    ] {
      let buttons = UnsavedWorkPolicy.alert(for: request).buttons
      XCTAssertEqual(buttons.map(\.title), ["Cancel", title])
      XCTAssertEqual(buttons.first?.keyEquivalent, "\r")
      XCTAssertEqual(buttons.last?.keyEquivalent, "")
    }
  }

  /// The guard asks before closing and hands other delegate calls to the original.
  func testCloseGuardForwardsToTheOriginalDelegate() {
    let original = RecordingWindowDelegate()
    var asked: [UnsavedWorkPolicy.Request] = []
    let closeGuard = WindowCloseGuard(
      original: original, hasUnsavedWork: { true },
      confirms: {
        asked.append($0)
        return false
      })
    let window = NSWindow()
    XCTAssertFalse(closeGuard.windowShouldClose(window))
    XCTAssertEqual(asked, [.close])
    XCTAssertTrue(closeGuard.holdsUnsavedWork)
    let resize = #selector(NSWindowDelegate.windowDidResize(_:))
    XCTAssertTrue(closeGuard.responds(to: resize))
    XCTAssertTrue(closeGuard.forwardingTarget(for: resize) as AnyObject === original)
    closeGuard.windowWillClose(Notification(name: NSWindow.willCloseNotification))
    XCTAssertEqual(original.closes, 1)
    XCTAssertFalse(closeGuard.holdsUnsavedWork)
    original.allowsClose = false
    XCTAssertFalse(closeGuard.windowShouldClose(window))
    XCTAssertEqual(asked, [.close], "a refusal by the original delegate needs no question")
  }

  /// Confirms the run description and platform name say what ran.
  func testRunDescriptionStatesWindowAndOperatingSystem() {
    XCTAssertEqual(
      ScientificRunExecuting.windowDescription(.sessionDefault),
      "0 to 600 s, one sample every 60 s")
    XCTAssertTrue(ScientificRunExecuting.operatingSystem.hasPrefix("macOS "))
  }

  /// Confirms manifest versions come from the bundle and never come out empty.
  func testManifestVersionsComeFromTheBundle() {
    let identifier = ScientificRunExecuting.bundleValue(
      "CFBundleIdentifier", in: Bundle(for: Self.self))
    XCTAssertEqual(identifier, Bundle(for: Self.self).bundleIdentifier)
    XCTAssertEqual(ScientificRunExecuting.bundleValue("NoSuchKey"), "unknown")
  }

  /// Confirms a slower superseded job cannot overwrite the replacement result.
  func testSupersededResultCannotReplaceNewerPublication() async throws {
    var firstScenario = ScenarioCatalog.default
    firstScenario.identifier = "first"
    var secondScenario = ScenarioCatalog.default
    secondScenario.identifier = "second"
    let first = try fixturePublication(for: firstScenario)
    let second = try fixturePublication(for: secondScenario)
    let coordinator = ScientificRunExecuting { scenario, _, cancelled in
      if scenario.identifier == "first" { Thread.sleep(forTimeInterval: 0.08) }
      if cancelled() { throw CancellationError() }
      return scenario.identifier == "first" ? first : second
    }
    coordinator.start(scenario: firstScenario)
    coordinator.start(scenario: secondScenario)
    try await Task.sleep(nanoseconds: 150_000_000)
    XCTAssertEqual(coordinator.state, .published)
    XCTAssertEqual(coordinator.publication?.request.scenario.id, "education-second")
  }

  /// Rejects mismatched Arrow bytes and verifies the exported manifest remains valid.
  func testPublicationRejectsMismatchedArrowAndExportsValidatedManifest() throws {
    let publication = try fixturePublication(for: ScenarioCatalog.default)
    XCTAssertThrowsError(
      try ScientificRunPublication(
        request: publication.request, result: publication.result, arrowIPCFile: Data("other".utf8)))
    let decoded = try JSONDecoder().decode(RunManifestV2.self, from: publication.manifestData())
    XCTAssertEqual(decoded.artifact.idSha256, publication.result.arrowArtifactId)
    try decoded.validate()
  }

  /// Constructs one internally consistent publication for coordinator policy tests.
  private func fixturePublication(for scenario: EducationScenarioV4) throws
    -> ScientificRunPublication
  {
    let request = try TransitScienceAuthoring.compile(scenario)
    let arrow = Data("session-only-arrow".utf8)
    let artifactID = ScienceCanonicalJSON.artifactFingerprint(arrow)
    let integrator = request.scenario.integrator
    let manifest = RunManifestV2(
      identity: .init(
        runId: "test-run", inputHashSha256: try ScienceCanonicalJSON.requestFingerprint(request)),
      execution: .init(
        implementation: .init(
          application: .init(name: "OtherlightMac", version: "0.2.0-alpha.1", build: "1"),
          engine: .init(kind: "swift-native", name: "DOP853", version: "test"),
          runtime: .init(name: "Swift", version: "6.3.3"),
          artifactWriter: .init(name: "test", version: "1"),
          platform: .init(os: "macOS", architecture: "arm64")),
        gravitationalConstantM3KgS2: ScienceLimits.gravitationalConstant,
        epochJdTdb: request.scenario.epochJdTdb,
        startedAt: "2026-09-04T12:00:00.000Z", completedAt: "2026-09-04T12:00:01.000Z",
        capabilityManifestVersion: "0.2.0-alpha.1"),
      provenance: .init(
        modelVersions: [.init(id: "dynamics", version: "test")],
        numericalTolerances: [
          "requestedPositionToleranceM": integrator.positionToleranceM,
          "effectivePositionToleranceM": integrator.positionToleranceM,
          "requestedVelocityToleranceMps": integrator.velocityToleranceMps,
          "effectiveVelocityToleranceMps": integrator.velocityToleranceMps,
          "requestedRelativeTolerance": integrator.relativeTolerance,
          "effectiveRelativeTolerance": integrator.relativeTolerance,
          "requestedMaxStepSec": integrator.maxStepSec,
          "effectiveMaxStepSec": integrator.maxStepSec,
        ],
        datasets: [], validityDomain: ["test"], warnings: [], randomSeed: request.seed,
        artifact: .init(
          idSha256: artifactID, format: "arrow-ipc-file", schemaVersion: "radial-velocity-v1",
          rowCount: request.sampleCount)))
    let result = try LatestScientificResult(arrowArtifactId: artifactID, runManifest: manifest)
    return try ScientificRunPublication(request: request, result: result, arrowIPCFile: arrow)
  }
}

/// Records the delegate calls that the close guard passes on.
@MainActor
private final class RecordingWindowDelegate: NSObject, NSWindowDelegate {
  var allowsClose = true
  var closes = 0

  /// Answers as configured.
  func windowShouldClose(_ sender: NSWindow) -> Bool { allowsClose }
  /// Counts the notification.
  func windowWillClose(_ notification: Notification) { closes += 1 }
  /// Exists only to be forwarded.
  func windowDidResize(_ notification: Notification) {}
}
