// Declares the session-only macOS host for portable Education and native Scientific V5 work.
import SwiftUI

/// Hosts the two intentionally distinct local profiles without adding workspace or network persistence.
@main
struct OtherlightMacApp: App {
  @NSApplicationDelegateAdaptor(OtherlightMacAppDelegate.self) private var appDelegate

  var body: some Scene {
    WindowGroup("OtherlightMac") {
      OtherlightMacHostView()
        .themedScene()
    }
    .defaultSize(width: 1_280, height: 800)
    .windowResizability(.contentMinSize)
    .commands { WorkspaceCommands() }
  }
}
