// Presents the controls and the numbers of the A/B planet radius comparison.
import SwiftUI

/// Turns the comparison on and sets the radius of B. It reads no frame, so playback does not
/// re-evaluate the field.
struct RadiusComparisonControls: View {
  let session: EducationSession
  @FocusState private var isEditing: Bool

  /// Builds the toggle and, while comparing, the field and slider of B.
  var body: some View {
    EvidenceSection(title: "Compare planet radius") {
      Toggle(
        "Show model B with another planet radius",
        isOn: Binding(
          get: { session.comparisonRadiusMetres != nil },
          set: { session.setComparisonEnabled($0) })
      )
      .accessibilityIdentifier("comparison-toggle")
      if session.comparisonRadiusMetres != nil {
        radiusField
        radiusSlider
        Text("B is not saved in the workspace and does not count as unsaved work.")
          .font(.footnote)
          .foregroundStyle(Theme.ink2)
      }
    }
  }

  /// The typed radius with its error at the field.
  private var radiusField: some View {
    @Bindable var session = session
    return VStack(alignment: .leading, spacing: 4) {
      LabeledContent("Radius of B (km)") {
        TextField("Radius of B (km)", text: $session.draftComparisonRadiusKilometres)
          .labelsHidden()
          .focused($isEditing)
          .onSubmit { session.commitComparisonDraft() }
          .onChange(of: isEditing) { _, editing in
            if !editing { session.commitComparisonDraft() }
          }
          .frame(maxWidth: 160)
          .accessibilityIdentifier("comparison-radius")
      }
      if let error = session.comparisonRadiusError {
        Text(error)
          .font(.footnote)
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .foregroundStyle(Theme.onFault)
          .background(Theme.fault)
          .accessibilityIdentifier("comparison-radius-error")
      }
    }
  }

  /// The same radius as a slider over the Browser's limits.
  private var radiusSlider: some View {
    Slider(
      value: Binding(
        get: { (session.comparisonRadiusMetres ?? 0) / 1_000 },
        set: { session.dragComparisonRadius(kilometres: $0) }),
      in: EducationSession.comparisonBoundsKilometres
    ) {
      Text("Radius of B")
    } onEditingChanged: {
      session.setComparisonDragging($0)
    }
    .labelsHidden()
    .accessibilityLabel("Radius of planet B")
    .accessibilityValue(ComparisonSummary.kilometres(session.comparisonRadiusMetres ?? 0))
    .accessibilityIdentifier("comparison-slider")
  }
}

/// Shows the ratio and both depths of the frame on screen, spoken as one summary.
struct RadiusComparisonResults: View {
  let session: EducationSession
  let frame: PresentationFrame

  /// Builds the table while comparing, and says when B could not be computed.
  var body: some View {
    if let radius = session.effectiveComparisonRadiusMetres {
      // The numbers of B follow the curve on screen, so that the figure and the table agree.
      let curve = session.shownComparison(in: frame)
      let summary = ComparisonSummary(
        scenario: frame.series.key.scenario, radiusBMetres: curve?.radiusMetres ?? radius,
        pointsA: frame.plot.points, pointsB: curve?.points)
      VStack(alignment: .leading, spacing: 8) {
        table(summary)
        if let failure = frame.comparison?.failure {
          Text("B could not be computed: \(failure)")
            .foregroundStyle(Theme.ink)
            .borderedNote()
        }
      }
    }
  }

  /// Sets radius, geometric depth and computed depth of both models.
  private func table(_ summary: ComparisonSummary) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 4) {
        GridRow {
          Text("Model")
          Text("Radius")
          Text("Geometric depth (Rp/R★)²")
          Text("Computed depth at deepest point")
        }
        .foregroundStyle(Theme.ink2)
        GridRow {
          Text("A")
          Text(summary.radiusA)
          Text(summary.geometricA)
          Text(summary.computedA)
        }
        GridRow {
          Text("B")
          Text(summary.radiusB)
          Text(summary.geometricB)
          Text(summary.computedB)
        }
      }
      Text(summary.ratio)
    }
    .font(.callout)
    .foregroundStyle(Theme.ink)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(summary.spoken)
    .accessibilityIdentifier("comparison-results")
  }
}
