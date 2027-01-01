// Presents local Education authoring beside the session-only Scientific V5 execution and export surface.
import SwiftUI
import TransitCore
import TransitEducation
import TransitScienceAuthoring
import UniformTypeIdentifiers

/// Separates portable Education editing from the explicit macOS-only scientific execution profile.
struct OtherlightMacHostView: View {
  /// Names the two intentionally separate local workflows in the Mac sidebar.
  private enum Profile: String, CaseIterable, Identifiable {
    case education
    case scientific
    var id: Self { self }
    var title: String { rawValue.capitalized }
    var symbol: String { self == .education ? "graduationcap" : "waveform.path.ecg" }
  }

  @Environment(\.scenePhase) private var scenePhase
  @State private var profile = Profile.education
  @State private var section = WorkspaceSection.simulation
  @State private var session = EducationSession()
  @State private var scientificRun = ScientificRunExecuting()
  @State private var files = WorkspaceFiles()

  /// Keeps the accepted V4 session owner in memory and gives each profile an explicit native surface.
  var body: some View {
    NavigationSplitView {
      List(Profile.allCases, selection: $profile) { item in
        Label(item.title, systemImage: item.symbol).tag(item)
      }
      .listStyle(.sidebar)
      .navigationSplitViewColumnWidth(min: 170, ideal: 190)
    } detail: {
      switch profile {
      case .education:
        EducationProfileView(session: session, files: files, section: $section)
      case .scientific:
        ScientificProfileView(scenario: session.scenario, scientificRun: scientificRun)
      }
    }
    .onAppear {
      session.setSceneActive(profile == .education && scenePhase == .active)
      session.start()
    }
    .onChange(of: scenePhase) { _, phase in
      session.setSceneActive(profile == .education && phase == .active)
      if phase != .active { scientificRun.cancel() }
    }
    // The Scientific profile shows no Education frames, so playback pauses until it returns.
    .onChange(of: profile) { _, shown in
      session.setSceneActive(shown == .education && scenePhase == .active)
    }
    .background(PlatformActivityBridge { session.setOccluded($0) }.frame(width: 0, height: 0))
    .background(
      WindowCloseGuardBridge { session.hasUnsavedWork }.frame(width: 0, height: 0)
    )
    .workspaceFilePresentation(files, session: session) { restored in
      profile = .education
      section = restored
    }
  }
}

/// Reuses native Education views, the desktop inspector, the shared toolbar and workspace files while
/// keeping their accepted V4 authoring state in the host session.
private struct EducationProfileView: View {
  let session: EducationSession
  let files: WorkspaceFiles
  @Binding var section: WorkspaceSection
  @State private var showsInspector = true

  var body: some View {
    VStack(spacing: 0) {
      Picker("Section", selection: $section) {
        ForEach(WorkspaceSection.allCases) { item in
          Text(item.title).tag(item)
        }
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .frame(maxWidth: 280)
      .padding(8)
      .accessibilityIdentifier("education-section")
      sectionContent
    }
    .background(Theme.ground)
    .frame(minWidth: 680)
    .onChange(of: section, initial: true) { _, shown in session.showSection(shown) }
    .inspector(isPresented: $showsInspector) {
      ParameterInspector(session: session)
    }
    .toolbar {
      OtherlightWorkspaceToolbar(
        session: session, showsInspector: $showsInspector, openWorkspace: files.open,
        saveWorkspace: { files.save(session: session, section: section) },
        showParameters: { showsInspector.toggle() })
    }
    // Only this profile publishes actions, so the menus cannot run Education work elsewhere.
    .focusedSceneValue(
      \.workspaceActions, .education(session: session, files: files, section: { section })
    )
    .navigationTitle("Education")
  }

  /// Shows the simulation, the binary lab or the guided labs with the same session.
  @ViewBuilder
  private var sectionContent: some View {
    if section == .guidedLabs {
      GuidedLabsView(session: session)
    } else if session.isDetachedBinaryLab {
      DetachedBinaryLabView(session: session)
    } else {
      SimulationDashboard(session: session)
    }
  }
}

/// Presents run state and separate explicit user-selected Arrow and manifest exports.
private struct ScientificProfileView: View {
  let scenario: EducationScenarioV4
  let scientificRun: ScientificRunExecuting
  // One exporter for both files: SwiftUI may honour only one fileExporter per view.
  @State private var showsExporter = false
  @State private var exportDocument: ScientificExportDocument?
  @State private var exportContentType = UTType.data
  @State private var exportFilename = ""
  @State private var exportError: String?

  var body: some View {
    @Bindable var scientificRun = scientificRun
    VStack(alignment: .leading, spacing: 24) {
      RunningHead(kind: .scientific)
      ScreenTitle(
        title: "Scientific workspace",
        subtitle:
          "Session-only native DOP853 and Arrow execution. No network, cache, workspace persistence, or Education fallback is used."
      )
      EvidenceSection(title: "Accepted Education authoring", note: "the input of a run") {
        LabeledContent("Scenario", value: scenario.identifier)
        LabeledContent(
          "Bodies",
          value: scenario.mode == .detachedBinaryLab
            ? "star and companion"
            : scenario.moon == nil ? "star and planet" : "star, planet, and moon")
        LabeledContent("Output", value: "radial velocity only")
        LabeledContent(
          "Run window", value: ScientificRunExecuting.windowDescription(.sessionDefault))
      }
      EvidenceSection(title: "Native run", note: "radial velocity only") {
        VStack(alignment: .leading, spacing: 10) {
          runStatus
          HStack {
            Button("Run Scientific V5") {
              scientificRun.start(scenario: scenario)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(scientificRun.state == .running)
            Button("Cancel") { scientificRun.cancel() }
              .disabled(scientificRun.state != .running)
          }
          if let publication = scientificRun.publication(matching: scenario) {
            Theme.line.frame(height: 1)
            LabeledContent("Arrow SHA-256", value: publication.result.arrowArtifactId)
              .font(.callout.monospaced())
              .textSelection(.enabled)
            LabeledContent("Samples", value: "\(publication.result.runManifest.artifact.rowCount)")
            LabeledContent("Run ID", value: publication.result.runManifest.runId)
              .font(.callout.monospaced())
              .textSelection(.enabled)
            HStack {
              Button("Export Arrow…") { prepareArrowExport() }
              Button("Export Manifest…") { prepareManifestExport() }
            }
          }
        }
      }
      Spacer()
    }
    .padding(24)
    .buttonStyle(OutlinedButtonStyle())
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(Theme.ground)
    .navigationTitle("Scientific")
    .fileExporter(
      isPresented: $showsExporter,
      document: exportDocument, contentType: exportContentType,
      defaultFilename: exportFilename
    ) { result in
      exportDocument = nil
      if case .failure(let error) = result { exportError = error.localizedDescription }
    }
    .alert(
      "Export failed",
      isPresented: Binding(get: { exportError != nil }, set: { if !$0 { exportError = nil } })
    ) {
      Button("OK") { exportError = nil }
    } message: {
      Text(exportError ?? "The selected file was not written.")
    }
  }

  @ViewBuilder
  private var runStatus: some View {
    switch scientificRun.state {
    case .idle: Label("Ready to compile the accepted Education state.", systemImage: "circle")
    case .running: Label("Running one cancellable native job…", systemImage: "progress.indicator")
    case .published where scientificRun.publication(matching: scenario) == nil:
      Label(
        "The Education scenario changed after this run. Run again to publish it.",
        systemImage: "arrow.triangle.2.circlepath")
    case .published:
      Label(
        "Scientific run. Published in memory after request, Arrow, manifest, and SHA agreement.",
        systemImage: "circle.fill")
    case .cancelled: Label("Run cancelled. No result was published.", systemImage: "xmark.circle")
    case .failed(let message): Label(message, systemImage: "exclamationmark.triangle")
    }
  }

  /// Snapshots already validated Arrow bytes before presenting a user-selected destination.
  private func prepareArrowExport() {
    guard let publication = scientificRun.publication(matching: scenario) else {
      exportError = "No validated scientific run is available to export."
      return
    }
    present(
      ScientificExportDocument(data: publication.arrowIPCFile), type: .data,
      filename: "otherlight-radial-velocity.arrow")
  }

  /// Encodes and snapshots the manifest before presenting a user-selected destination.
  private func prepareManifestExport() {
    guard let publication = scientificRun.publication(matching: scenario) else {
      exportError = "No validated scientific run is available to export."
      return
    }
    do {
      present(
        ScientificExportDocument(data: try publication.manifestData()), type: .json,
        filename: "otherlight-science-run-manifest.json")
    } catch {
      exportError = error.localizedDescription
    }
  }

  /// Opens the save panel for one snapshotted export.
  private func present(_ document: ScientificExportDocument, type: UTType, filename: String) {
    exportDocument = document
    exportContentType = type
    exportFilename = filename
    showsExporter = true
  }
}

/// Holds bytes for a single user-selected export without writing any implicit cache or workspace file.
private struct ScientificExportDocument: FileDocument {
  static var readableContentTypes: [UTType] { [.data, .json] }
  let data: Data

  /// Captures immutable validated bytes before the save panel is presented.
  init(data: Data) { self.data = data }
  /// Reads an explicitly selected file when SwiftUI reconstructs the document.
  init(configuration: ReadConfiguration) throws {
    data = configuration.file.regularFileContents ?? Data()
  }
  /// Supplies the captured bytes to the explicitly selected export destination.
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    .init(regularFileWithContents: data)
  }
}
