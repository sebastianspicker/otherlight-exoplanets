// Declares the iPhone and iPad app scene.
import SwiftUI
import TransitCore
import TransitEducation
import TransitVisualization

/// Declares one native scene for iPhone and iPad.
@main
struct OtherlightApp: App {
  /// Builds the shared workspace.
  var body: some Scene {
    WindowGroup("Otherlight") {
      OtherlightWorkspace()
        .tint(DeepField.accent)
        .preferredColorScheme(.dark)
    }
  }
}
