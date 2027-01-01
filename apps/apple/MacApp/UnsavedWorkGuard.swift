// Asks before closing the window or quitting would discard unsaved work.
import AppKit
import SwiftUI

/// Decides whether a window may close or the app may quit.
enum UnsavedWorkPolicy {
  /// The two ways to lose the session's work.
  enum Request {
    case close, quit

    /// Names the button that discards the work.
    var confirmTitle: String { self == .close ? "Close Anyway" : "Quit Anyway" }
  }

  /// Proceeds without work to lose; otherwise only when the learner confirms.
  static func proceeds(hasUnsavedWork: Bool, confirms: () -> Bool) -> Bool {
    !hasUnsavedWork || confirms()
  }

  /// Builds the alert with Cancel as the default button.
  @MainActor
  static func alert(for request: Request) -> NSAlert {
    let alert = NSAlert()
    alert.messageText = "Your work is not saved."
    alert.informativeText =
      "Answers, progress or parameter changes since the last save will be lost."
    // AppKit gives a button titled Cancel the Escape key; Return makes it the default.
    alert.addButton(withTitle: "Cancel").keyEquivalent = "\r"
    alert.addButton(withTitle: request.confirmTitle).hasDestructiveAction = true
    return alert
  }

  /// Runs the alert and reports whether the discarding button was chosen.
  @MainActor
  static func confirm(_ request: Request) -> Bool {
    alert(for: request).runModal() == .alertSecondButtonReturn
  }
}

/// Stands in for the window's delegate to ask before closing, and forwards everything else to the
/// delegate SwiftUI installed.
@MainActor
final class WindowCloseGuard: NSObject, NSWindowDelegate {
  /// AppKit asks `responds(to:)` outside the actor; the reference is set once, before use.
  nonisolated(unsafe) private(set) weak var original: NSWindowDelegate?
  var hasUnsavedWork: @MainActor () -> Bool
  private let confirms: @MainActor (UnsavedWorkPolicy.Request) -> Bool
  /// Set once the window closed, so that quitting does not ask about work already discarded.
  private(set) var isClosed = false

  /// Wraps the current delegate; tests replace the alert through `confirms`.
  init(
    original: NSWindowDelegate?, hasUnsavedWork: @escaping @MainActor () -> Bool,
    confirms: @escaping @MainActor (UnsavedWorkPolicy.Request) -> Bool = UnsavedWorkPolicy.confirm
  ) {
    self.original = original
    self.hasUnsavedWork = hasUnsavedWork
    self.confirms = confirms
  }

  /// Claims the original delegate's methods as well as its own.
  nonisolated override func responds(to aSelector: Selector!) -> Bool {
    super.responds(to: aSelector) || original?.responds(to: aSelector) == true
  }

  /// Hands every method this proxy lacks to the original delegate.
  nonisolated override func forwardingTarget(for aSelector: Selector!) -> Any? {
    original?.responds(to: aSelector) == true ? original : super.forwardingTarget(for: aSelector)
  }

  /// Lets the original delegate refuse first, then asks about unsaved work.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    guard original?.windowShouldClose?(sender) ?? true else { return false }
    return UnsavedWorkPolicy.proceeds(hasUnsavedWork: hasUnsavedWork()) { confirms(.close) }
  }

  /// Remembers that the window closed.
  func windowWillClose(_ notification: Notification) {
    isClosed = true
    original?.windowWillClose?(notification)
  }

  /// A window shown again holds work again.
  func windowDidBecomeKey(_ notification: Notification) {
    isClosed = false
    original?.windowDidBecomeKey?(notification)
  }

  /// Reports whether quitting would lose the work of this window.
  var holdsUnsavedWork: Bool { !isClosed && hasUnsavedWork() }
}

/// Installs the close guard on the window that hosts the view.
struct WindowCloseGuardBridge: NSViewRepresentable {
  let hasUnsavedWork: @MainActor () -> Bool

  /// Creates the view that finds its window.
  func makeNSView(context: Context) -> WindowCloseGuardView {
    WindowCloseGuardView(hasUnsavedWork: hasUnsavedWork)
  }

  /// Puts the guard back when SwiftUI replaced the window's delegate.
  func updateNSView(_ view: WindowCloseGuardView, context: Context) {
    view.install()
  }
}

/// Holds the guard strongly, because a window does not retain its delegate.
final class WindowCloseGuardView: NSView {
  private let hasUnsavedWork: @MainActor () -> Bool
  private var closeGuard: WindowCloseGuard?

  /// Creates an empty view for one session.
  init(hasUnsavedWork: @escaping @MainActor () -> Bool) {
    self.hasUnsavedWork = hasUnsavedWork
    super.init(frame: .zero)
  }

  /// Interface Builder is not used.
  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  /// Installs the guard as soon as the view has a window.
  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    let center = NotificationCenter.default
    center.removeObserver(self, name: NSWindow.didUpdateNotification, object: nil)
    if let window {
      // SwiftUI can put its own delegate back at any time, for instance after full screen.
      center.addObserver(
        self, selector: #selector(install), name: NSWindow.didUpdateNotification, object: window)
    }
    install()
  }

  /// Wraps the window's delegate unless the guard already stands there.
  @objc func install() {
    guard let window, !(window.delegate is WindowCloseGuard) else { return }
    let next = WindowCloseGuard(original: window.delegate, hasUnsavedWork: hasUnsavedWork)
    closeGuard = next
    window.delegate = next
  }
}

/// Asks before quitting while a window holds unsaved work.
final class OtherlightMacAppDelegate: NSObject, NSApplicationDelegate {
  /// Reads the guards of the app's windows and asks once for all of them.
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    let unsaved = sender.windows.contains {
      ($0.delegate as? WindowCloseGuard)?.holdsUnsavedWork == true
    }
    let quits = UnsavedWorkPolicy.proceeds(hasUnsavedWork: unsaved) {
      UnsavedWorkPolicy.confirm(.quit)
    }
    return quits ? .terminateNow : .terminateCancel
  }
}
