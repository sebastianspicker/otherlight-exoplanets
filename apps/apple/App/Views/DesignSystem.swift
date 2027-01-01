// Defines the colour roles, type, buttons and evidence marks shared by the Apple apps.
import SwiftUI

/// Names the colour roles of `design/palette.json`, which also generates the colour sets.
///
/// The interface is neutral: a hue always means starlight, model A or model B. Every set holds the
/// projector value for the light appearance and the default value for the dark one. The sky stays
/// black in both.
enum Theme {
  static let ground = Color("Palette/Ground")
  static let raised = Color("Palette/Raised")
  static let well = Color("Palette/Well")
  static let ink = Color("Palette/Ink")
  static let ink2 = Color("Palette/Ink2")
  static let ink3 = Color("Palette/Ink3")
  static let onInk = Color("Palette/OnInk")
  static let line = Color("Palette/Line")
  static let lineStrong = Color("Palette/LineStrong")
  static let field = Color("Palette/Field")
  static let modelA = Color("Palette/ModelA")
  static let modelB = Color("Palette/ModelB")
  /// The two model colours on the sky, which is black in both themes.
  static let skyA = Color("Palette/SkyA")
  static let skyB = Color("Palette/SkyB")
  static let fault = Color("Palette/Fault")
  static let onFault = Color("Palette/OnFault")
  static let sky = Color("Palette/Sky")
  static let star = Color("Palette/Star")
  static let skyInk = Color("Palette/SkyInk")
  static let skyInk3 = Color("Palette/SkyInk3")
  static let skyLine = Color("Palette/SkyLine")

  /// Corner radius of buttons, fields and notes.
  static let radius: CGFloat = 4
  /// Settings key of the light projector view; the choice stays on this device.
  static let projectorKey = "projectorView"
}

/// The New York serif sets equations only; everything else uses the system face with Dynamic Type.
extension Font {
  static let equation = Font.system(.title3, design: .serif)
}

/// Follows the stored choice between the dark default and the light projector view.
private struct ProjectorAware: ViewModifier {
  @AppStorage(Theme.projectorKey) private var projector = false

  /// Applies the colour scheme and the neutral control tint to a whole scene.
  func body(content: Content) -> some View {
    content
      .tint(Theme.ink)
      .preferredColorScheme(projector ? .light : .dark)
  }
}

/// Switches the projector view from the parameters and from the Mac View menu.
struct ProjectorToggle: View {
  @AppStorage(Theme.projectorKey) private var projector = false

  /// Builds the labelled native toggle.
  var body: some View {
    Toggle("Projector view", isOn: $projector)
      .accessibilityIdentifier("projector-view")
  }
}

/// Names the kind of evidence on screen: open for a preview, filled for a scientific run.
enum EvidenceKind {
  case education
  case scientific

  /// Supplies the emphasized lead of the evidence line.
  var lead: String {
    switch self {
    case .education: "Education preview"
    case .scientific: "Scientific workspace"
    }
  }

  /// Supplies the plain continuation of the evidence line.
  var statement: String {
    switch self {
    case .education: "A teaching model with stated limits, computed on this device."
    case .scientific:
      "A session-only V5 execution workspace on this Mac. It never substitutes the Education model."
    }
  }
}

/// States which kind of evidence the current screen shows, above a line.
struct RunningHead: View {
  let kind: EvidenceKind
  @ScaledMetric(relativeTo: .footnote) private var markSize = 10.0

  /// Builds the mark, the emphasized lead and the statement as one readable line.
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        if kind == .education {
          Circle().strokeBorder(Theme.ink, lineWidth: 2)
            .frame(width: markSize, height: markSize)
            .accessibilityHidden(true)
        }
        Text(
          "\(Text(kind.lead).fontWeight(.semibold).foregroundStyle(Theme.ink))  \(kind.statement)"
        )
        .foregroundStyle(Theme.ink2)
        .font(.footnote)
        .fixedSize(horizontal: false, vertical: true)
      }
      Theme.line.frame(height: 1)
    }
    .accessibilityElement(children: .combine)
  }
}

/// Sets a screen title with its supporting line.
struct ScreenTitle: View {
  let title: String
  let subtitle: String?

  /// Builds the title block.
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
        .accessibilityAddTraits(.isHeader)
      if let subtitle {
        Text(subtitle).foregroundStyle(Theme.ink2)
      }
    }
  }
}

/// Separates a region by a line and names it, with an optional quieter note beside the title.
struct EvidenceSection<Content: View>: View {
  let title: String
  let note: String?
  @ViewBuilder let content: Content

  /// Creates a section with an optional note.
  init(title: String, note: String? = nil, @ViewBuilder content: () -> Content) {
    self.title = title
    self.note = note
    self.content = content()
  }

  /// Builds the line, the heading and the caller-supplied content.
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Theme.line.frame(height: 1)
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(title).font(.headline).foregroundStyle(Theme.ink)
          .accessibilityAddTraits(.isHeader)
        if let note {
          Text(note).font(.footnote).foregroundStyle(Theme.ink3)
        }
      }
      content
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// Sets a text editor as a bordered field with an ink focus ring.
private struct WellField: ViewModifier {
  @FocusState private var isFocused: Bool

  /// Replaces the default editor chrome with the field and its focus-aware border.
  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: Theme.radius)
    content
      .focused($isFocused)
      .scrollContentBackground(.hidden)
      .foregroundStyle(Theme.ink)
      .padding(8)
      .background(Theme.well, in: shape)
      .overlay {
        shape.strokeBorder(isFocused ? Theme.ink : Theme.field, lineWidth: isFocused ? 2 : 1)
      }
  }
}

/// Ink-filled button for the one primary action a surface exists for.
struct PrimaryButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var isEnabled

  /// Builds an inverted label that keeps pressed and disabled states legible.
  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: Theme.radius)
    configuration.label
      .font(.body.weight(.semibold))
      .padding(.horizontal, 16)
      .padding(.vertical, 9)
      .foregroundStyle(isEnabled ? Theme.onInk : Theme.ink3)
      .background(
        isEnabled ? (configuration.isPressed ? Theme.ink2 : Theme.ink) : Color.clear, in: shape
      )
      .overlay { shape.strokeBorder(isEnabled ? Color.clear : Theme.line, lineWidth: 1) }
      .contentShape(shape)
  }
}

/// Outlined button for every non-primary action.
struct OutlinedButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var isEnabled

  /// Builds an outlined label that fills faintly while pressed.
  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: Theme.radius)
    configuration.label
      .font(.body.weight(.medium))
      .padding(.horizontal, 12)
      .padding(.vertical, 7)
      .foregroundStyle(isEnabled ? Theme.ink : Theme.ink3)
      .background(configuration.isPressed ? Theme.raised : Color.clear, in: shape)
      .overlay { shape.strokeBorder(isEnabled ? Theme.field : Theme.line, lineWidth: 1) }
      .contentShape(shape)
  }
}

/// Exposes the shared modifiers as chainable view helpers.
extension View {
  /// Sets a hint, limit or status apart with a border instead of a colour.
  func borderedNote() -> some View {
    padding(12)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay {
        RoundedRectangle(cornerRadius: Theme.radius).strokeBorder(Theme.lineStrong, lineWidth: 1)
      }
  }

  /// Applies the bordered field treatment to a text editor.
  func wellField() -> some View {
    modifier(WellField())
  }

  /// Applies the stored theme to a whole scene.
  func themedScene() -> some View {
    modifier(ProjectorAware())
  }
}
