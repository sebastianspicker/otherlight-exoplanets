// Shares workspace file open/save, its file panels and its alerts between the app hosts.
import Foundation
import SwiftUI
import UniformTypeIdentifiers

/// Holds one host's workspace file presentation state and restores files into a session.
@MainActor @Observable
final class WorkspaceFiles {
  var document: OtherlightWorkspaceDocument?
  var showsImporter = false
  var showsExporter = false
  var errorMessage: String?
  var notice: String?

  /// Presents the workspace importer.
  func open() { showsImporter = true }

  /// Serializes the current session state and presents the standard workspace exporter.
  func save(session: EducationSession, section: WorkspaceSection) {
    do {
      document = try OtherlightWorkspaceDocument(workspace: session.workspace(section: section))
      showsExporter = true
    } catch {
      errorMessage = error.localizedDescription
    }
  }

  /// Restores a security-scoped workspace file, keeping the current state on failure; returns the
  /// section the restored workspace asks for, or nil when nothing was restored.
  func restore(_ result: Result<URL, Error>, into session: EducationSession) -> WorkspaceSection? {
    do {
      let url = try result.get()
      let hasAccess = url.startAccessingSecurityScopedResource()
      defer { if hasAccess { url.stopAccessingSecurityScopedResource() } }
      // Mapped, so an oversized file is rejected by size without being read into memory.
      let document = try OtherlightWorkspaceDocument(
        data: Data(contentsOf: url, options: .mappedIfSafe))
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
        if case .failure(let error) = result { files.errorMessage = error.localizedDescription }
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
        "Workspace restored with a change",
        isPresented: Binding(get: { files.notice != nil }, set: { if !$0 { files.notice = nil } })
      ) {
        Button("OK") { files.notice = nil }
      } message: {
        Text(files.notice ?? "")
      }
  }
}
