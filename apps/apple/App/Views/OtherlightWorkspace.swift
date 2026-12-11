// Composes the native workspace around session state, simulations, guided labs, and export.
import Foundation
import SwiftUI
import TransitEducation
import TransitVisualization
import UniformTypeIdentifiers

/// Describes deterministic launch state used only by the maintained screenshot tour.
private struct ScreenshotConfiguration {
  let scenario: String

  /// Reads explicit capture state without changing ordinary app launches or persisted preferences.
  static var current: ScreenshotConfiguration? {
    let environment = ProcessInfo.processInfo.environment
    guard environment["OTHERLIGHT_SCREENSHOT_MODE"] == "1" else { return nil }
    let scenario = environment["OTHERLIGHT_SCREENSHOT_SCENARIO"] ?? "simulation"
    // The interface is dark only, so captures no longer choose an appearance.
    return ScreenshotConfiguration(scenario: scenario)
  }

  /// Maps capture scenarios to the same primary destinations a user selects in the interface.
  var section: WorkspaceSection {
    scenario == "guided-lab" ? .guidedLabs : .simulation
  }
}

/// Coordinates session state, workspace persistence, and platform-adaptive navigation.
struct OtherlightWorkspace: View {
  @Environment(\.scenePhase) private var scenePhase
  @State private var session = EducationSession()
  @AppStorage("Otherlight.workspaceSection") private var restoredSection =
    WorkspaceSection.simulation.rawValue
  @AppStorage("TransitLightCurveLab.workspaceSection") private var legacyRestoredSection = ""
  @State private var selection: WorkspaceSection? = nil
  @State private var showsInspector = true
  @State private var files = WorkspaceFiles()
  private let screenshotConfiguration = ScreenshotConfiguration.current

  /// Builds the scene-aware workspace and routes document import/export results to session state.
  var body: some View {
    documentPresentation
  }

  /// Selects the shared workspace shell while keeping desktop command routing platform-specific.
  @ViewBuilder
  private var platformWorkspace: some View {
    #if os(macOS)
      OtherlightWorkspaceShell(
        session: session,
        selection: $selection,
        showsInspector: $showsInspector,
        openWorkspace: files.open,
        saveWorkspace: saveWorkspace
      )
      .focusedSceneValue(
        \.workspaceActions,
        WorkspaceActions(
          openWorkspace: files.open,
          saveWorkspace: saveWorkspace,
          recalculate: session.recalculate, toggleRunning: session.toggleRunning,
          jumpToTransit: session.jumpToTransit, resetSimulation: session.resetSimulation)
      )
    #else
      OtherlightWorkspaceShell(
        session: session,
        selection: $selection,
        showsInspector: $showsInspector,
        openWorkspace: files.open,
        saveWorkspace: saveWorkspace
      )
    #endif
  }

  /// Applies scene activation and persisted section restoration independently of file presentation.
  private var lifecycleWorkspace: some View {
    platformWorkspace
      .onAppear {
        // The renamed bundle receives a distinct defaults domain. Copy this one
        // lightweight navigation preference when a legacy installation supplies it.
        if restoredSection == WorkspaceSection.simulation.rawValue,
          WorkspaceSection(rawValue: legacyRestoredSection) != nil
        {
          restoredSection = legacyRestoredSection
        }
        selection =
          screenshotConfiguration?.section
          ?? WorkspaceSection(rawValue: restoredSection)
          ?? .simulation
        if screenshotConfiguration != nil {
          showsInspector = screenshotConfiguration?.scenario == "parameters"
          session.selectScenario(
            id: screenshotConfiguration?.scenario == "detached-binary"
              ? ScenarioCatalog.detachedBinaryLab.identifier : "kepler-planet-only")
          session.jumpToTransit()
          session.recalculate()
        }
        session.setSceneActive(scenePhase == .active)
        session.start()
      }
      .onChange(of: selection) { _, newValue in
        if screenshotConfiguration == nil, let newValue { restoredSection = newValue.rawValue }
      }
      .onChange(of: scenePhase) { _, phase in
        session.setSceneActive(phase == .active)
      }
  }

  /// Attaches workspace import, export, and error presentation to the lifecycle-aware shell.
  private var documentPresentation: some View {
    lifecycleWorkspace
      .workspaceFilePresentation(files, session: session) { selection = $0 }
  }

  /// Serializes the current session state and presents the standard workspace exporter.
  private func saveWorkspace() {
    files.save(session: session, section: selection ?? .simulation)
  }
}
