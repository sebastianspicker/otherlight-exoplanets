// Shares workspace file open/save, its file panels and its alerts between the app hosts.
import Foundation
import SwiftUI
import TransitCore
import UniformTypeIdentifiers

/// Holds one host's workspace file presentation state and restores files into a session.
@MainActor @Observable
final class WorkspaceFiles {
  var document: OtherlightWorkspaceDocument?
  var showsImporter = false
  var showsExporter = false
  var errorMessage: String?
  var notice: String?
  /// A parsed workspace waiting for the learner to agree to replacing unsaved work.
  var pendingDocument: OtherlightWorkspaceDocument?
  private var exportedState:
    (answers: LearnerAnswers, scenario: EducationScenarioV4, omitsEdits: Bool)?

  /// Presents the workspace importer.
  func open() { showsImporter = true }

  /// Serializes the current session state and presents the standard workspace exporter.
  func save(session: EducationSession, section: WorkspaceSection) {
    do {
      document = try OtherlightWorkspaceDocument(workspace: session.workspace(section: section))
      exportedState = (session.learnerAnswers, session.scenario, session.hasUnappliedDrafts)
      showsExporter = true
    } catch {
      errorMessage = error.localizedDescription
    }
  }

  /// Marks the answers and parameters as saved after a successful export and says when edits were left out.
  func exportFinished(_ result: Result<URL, Error>, session: EducationSession) {
    switch result {
    case .success:
      guard let exportedState else { return }
      session.savedAnswers = exportedState.answers
      session.baselineScenario = exportedState.scenario
      if exportedState.omitsEdits {
        notice = "The saved file does not include parameter edits that were not applied."
      }
    case .failure(let error): errorMessage = error.localizedDescription
    }
  }

  /// Reads a security-scoped workspace file and restores it, or holds it for confirmation when
  /// that would discard unsaved work; returns the section the restored workspace asks for, or nil
  /// when nothing was restored.
  func restore(_ result: Result<URL, Error>, into session: EducationSession) -> WorkspaceSection? {
    do {
      let url = try result.get()
      let hasAccess = url.startAccessingSecurityScopedResource()
      defer { if hasAccess { url.stopAccessingSecurityScopedResource() } }
      // Mapped, so an oversized file is rejected by size without being read into memory.
      let document = try OtherlightWorkspaceDocument(
        data: Data(contentsOf: url, options: .mappedIfSafe))
      guard session.hasUnsavedWork else { return replace(with: document, in: session) }
      // A file that cannot be restored is rejected before the learner is asked.
      try document.workspace.validateForEducationSession()
      pendingDocument = document
    } catch {
      errorMessage = error.localizedDescription
    }
    return nil
  }

  /// Restores a parsed document, keeping the current state on failure.
  func replace(with document: OtherlightWorkspaceDocument, in session: EducationSession)
    -> WorkspaceSection?
  {
    pendingDocument = nil
    do {
      notice = try session.restore(workspace: document.workspace)
      return document.workspace.productContext.mode == .lab ? .guidedLabs : .simulation
    } catch {
      errorMessage = error.localizedDescription
      return nil
    }
  }
}

/// Adds workspace file presentation to a host view.
extension View {
  /// Attaches the workspace importer, exporter and alerts bound to `files`.
  func workspaceFilePresentation(
    _ files: WorkspaceFiles, session: EducationSession,
    onRestore: @escaping (WorkspaceSection) -> Void
  ) -> some View {
    modifier(WorkspaceFilePresentation(files: files, session: session, onRestore: onRestore))
  }
}

/// Presents the workspace file panels and their failure and notice alerts.
private struct WorkspaceFilePresentation: ViewModifier {
  @Bindable var files: WorkspaceFiles
  let session: EducationSession
  let onRestore: (WorkspaceSection) -> Void

  /// Wraps the host content with the shared file panels and alerts.
  func body(content: Content) -> some View {
    content
      // A file opened from Files or Finder takes the same path as the importer.
      .onOpenURL { url in
        if let section = files.restore(.success(url), into: session) { onRestore(section) }
      }
      .fileImporter(
        isPresented: $files.showsImporter,
        allowedContentTypes: [
          .otherlightWorkspace, .otherlightWorkspaceFile, .legacyTransitLabWorkspace,
          .legacyTransitLabWorkspaceFile,
        ]
      ) { result in
        if let section = files.restore(result, into: session) { onRestore(section) }
      }
      .fileExporter(
        isPresented: $files.showsExporter,
        document: files.document,
        contentType: .otherlightWorkspace,
        defaultFilename: "otherlight-workspace.otherlight"
      ) { result in
        files.exportFinished(result, session: session)
      }
      .alert(
        "Workspace file could not be used",
        isPresented: Binding(
          get: { files.errorMessage != nil }, set: { if !$0 { files.errorMessage = nil } })
      ) {
        Button("OK") { files.errorMessage = nil }
      } message: {
        Text(files.errorMessage ?? "The current workspace was not changed.")
      }
      .alert(
        "Replace your answers and parameter changes?",
        isPresented: Binding(
          get: { files.pendingDocument != nil },
          set: { if !$0 { files.pendingDocument = nil } }),
        presenting: files.pendingDocument
      ) { document in
        Button("Replace", role: .destructive) {
          if let section = files.replace(with: document, in: session) { onRestore(section) }
        }
        Button("Keep", role: .cancel) {}
      }
      .alert(
        "Replace your parameter changes?",
        isPresented: Binding(
          get: { session.pendingScenarioChoice != nil },
          set: { if !$0 { session.pendingScenarioChoice = nil } }),
        presenting: session.pendingScenarioChoice
      ) { choice in
        Button("Replace", role: .destructive) { session.selectScenario(id: choice.scenarioID) }
        Button("Keep", role: .cancel) {}
      } message: { _ in
        Text("To keep them, save the workspace before you load another scenario.")
      }
      .alert(
        "About this workspace",
        isPresented: Binding(get: { files.notice != nil }, set: { if !$0 { files.notice = nil } })
      ) {
        Button("OK") { files.notice = nil }
      } message: {
        Text(files.notice ?? "")
      }
  }
}
