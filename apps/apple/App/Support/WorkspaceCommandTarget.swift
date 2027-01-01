// Publishes macOS workspace commands through the focused-value responder chain.
#if os(macOS)
  import SwiftUI

  /// Groups focused workspace commands so menus invoke the active session only.
  struct WorkspaceActions {
    let openWorkspace: @MainActor () -> Void
    let saveWorkspace: @MainActor () -> Void
    let recalculate: @MainActor () -> Void
    let toggleRunning: @MainActor () -> Void
    let jumpToTransit: @MainActor () -> Void
    let resetSimulation: @MainActor () -> Void
  }

  /// Builds the command target of an Education session and its workspace files.
  extension WorkspaceActions {
    /// Routes the menu commands to one session; saving records the section that is visible then.
    @MainActor
    static func education(
      session: EducationSession, files: WorkspaceFiles,
      section: @escaping @MainActor () -> WorkspaceSection
    ) -> Self {
      .init(
        openWorkspace: { files.open() },
        saveWorkspace: { files.save(session: session, section: section()) },
        recalculate: { session.recalculate() }, toggleRunning: { session.toggleRunning() },
        jumpToTransit: { session.jumpToTransit() },
        resetSimulation: { session.resetSimulation() })
    }
  }

  /// Adds the projector view and the Workspace and Simulation menus, enabled while a view publishes
  /// its actions.
  struct WorkspaceCommands: Commands {
    @FocusedValue(\.workspaceActions) private var actions

    /// Builds the menus and removes the unused New Window item.
    var body: some Commands {
      CommandGroup(replacing: .newItem) {}
      CommandGroup(after: .toolbar) { ProjectorToggle() }
      CommandMenu("Workspace") {
        button("Open Workspace…", key: "o") { $0.openWorkspace() }
        button("Save Workspace…", key: "s") { $0.saveWorkspace() }
      }
      CommandMenu("Simulation") {
        button("Start or Pause", key: "p") { $0.toggleRunning() }
        button("Jump to Transit", key: "t") { $0.jumpToTransit() }
        button("Reset Simulation", key: "0") { $0.resetSimulation() }
        button("Recalculate", key: "r") { $0.recalculate() }
      }
    }

    /// Creates one menu item with its Command shortcut.
    private func button(
      _ title: String, key: KeyEquivalent,
      perform: @escaping @MainActor (WorkspaceActions) -> Void
    ) -> some View {
      Button(title) { if let actions { perform(actions) } }
        .keyboardShortcut(key, modifiers: [.command])
        .disabled(actions == nil)
    }
  }

  /// Keys workspace actions in SwiftUI's focused-value responder chain.
  private struct WorkspaceActionsKey: FocusedValueKey {
    typealias Value = WorkspaceActions
  }

  /// Adds the focused workspace command bundle used by app commands.
  extension FocusedValues {
    /// Reads or updates the command target for the currently focused workspace.
    var workspaceActions: WorkspaceActions? {
      get { self[WorkspaceActionsKey.self] }
      set { self[WorkspaceActionsKey.self] = newValue }
    }
  }
#endif
