// Stacks the sky view, the light curve and the time controls of one transit.
import SwiftUI
import TransitVisualization

/// Stacks the sky view directly on the light curve, so that both read along one time axis.
struct TransitStage: View {
  let frame: PresentationFrame
  let session: EducationSession
  let showsSky: Bool

  /// Builds sky, curve, axis title, legend and the sentence about the shared axis.
  var body: some View {
    let comparison = session.shownComparison(in: frame)
    return VStack(alignment: .leading, spacing: 0) {
      sky.aspectRatio(3.3, contentMode: .fit)
      LightCurveCanvas(
        series: frame.series, comparison: comparison, history: session.lightCurveHistory,
        markerTimeSeconds: frame.scene.timeSeconds, markerFlux: frame.scene.flux
      )
      .frame(height: 260)
      // Model B changes the flux range only, so the time axis reads from the series.
      Text(
        LightCurveTimeUnit(domain: frame.series.lightCurveDomain, track: frame.series.track).title
      )
      .font(.caption)
      .foregroundStyle(Theme.ink2)
      .frame(maxWidth: .infinity)
      TimeControls(frame: frame, session: session).padding(.top, 8)
      legend(comparison).padding(.top, 8)
      Text(axisNote).font(.footnote).foregroundStyle(Theme.ink2).padding(.top, 8)
    }
  }

  /// Shows the sky, or says why it is hidden.
  @ViewBuilder
  private var sky: some View {
    if showsSky {
      SkyCanvas(
        scene: frame.scene, starRadiusMetres: frame.starRadiusMetres,
        bodyRadiiMetres: frame.bodyRadiiMetres, zoomMultiplier: session.sceneZoom,
        track: frame.series.track, domain: frame.series.lightCurveDomain,
        comparisonRadiusMetres: session.shownComparison(in: frame)?.radiusMetres)
    } else {
      Text("The sky is hidden. Choose a hypothesis from the light curve, then reveal it.")
        .foregroundStyle(Theme.ink2)
        .multilineTextAlignment(.center)
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay {
          Rectangle().strokeBorder(
            Theme.lineStrong, style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
        }
    }
  }

  /// Names the curves and the dots of recorded frames, on one line where it fits.
  private func legend(_ comparison: ComparisonCurve?) -> some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 16) { legendItems(comparison) }
      VStack(alignment: .leading, spacing: 4) { legendItems(comparison) }
    }
    .font(.caption)
    .foregroundStyle(Theme.ink2)
    .accessibilityElement(children: .ignore)
    // The radii are spoken once, by the comparison summary below the stage.
    .accessibilityLabel(
      comparison == nil
        ? "\(fluxName). Dots are recorded frames."
        : "\(fluxName). Model A is dashed, model B solid. Dots are recorded frames.")
  }

  /// Names what the curve measures.
  private var fluxName: String {
    session.isDetachedBinaryLab
      ? "Model flux, relative to both stars together" : "Model flux, relative to the star alone"
  }

  /// Builds the entries, with a swatch in each model's colour and line style.
  @ViewBuilder
  private func legendItems(_ comparison: ComparisonCurve?) -> some View {
    if let comparison {
      Text(fluxName)
      legendLine(
        "A \(ComparisonSummary.kilometres(session.scenario.planet.radiusMetres))",
        color: Theme.modelA, dash: [5, 3])
      legendLine(
        "B \(ComparisonSummary.kilometres(comparison.radiusMetres))", color: Theme.modelB, dash: [])
    } else {
      legendLine(fluxName, color: Theme.modelA, dash: [])
    }
    HStack(spacing: 6) {
      Circle().fill(Theme.ink3).frame(width: 5, height: 5)
      Text("Recorded frames")
    }
  }

  /// Builds one curve entry.
  private func legendLine(_ title: String, color: Color, dash: [CGFloat]) -> some View {
    HStack(spacing: 6) {
      Path {
        $0.move(to: .init(x: 0, y: 1))
        $0.addLine(to: .init(x: 22, y: 1))
      }
      .stroke(color, style: .init(lineWidth: 2, dash: dash))
      .frame(width: 22, height: 2)
      Text(title)
    }
  }

  /// Says whether both figures share the time axis, and why not otherwise.
  private var axisNote: String {
    guard showsSky else { return "The curve covers one whole orbit." }
    if session.isDetachedBinaryLab {
      return "The sky view shows both stars on their orbit. It does not share the time axis."
    }
    if session.sceneZoom != 1 { return "Manual zoom is on, so the sky view keeps its own scale." }
    guard let track = frame.series.track else {
      return "The planet does not cross the star here, so the sky view keeps its own scale."
    }
    return SkyAlignment.sharesAxis(
      track: track, domain: frame.series.lightCurveDomain, timeSeconds: frame.scene.timeSeconds)
      ? "Sky view and light curve share one time axis from first to last contact."
      : "This orbit bends too much during the transit for one time axis. The sky view keeps its own scale."
  }
}

/// Shows the stage of the current frame in a lab. It alone reads the frame there, so playback frames
/// do not re-evaluate the response editors around it.
struct LabStage: View {
  let session: EducationSession

  /// Builds the stage, or says why there is none yet.
  var body: some View {
    if let frame = session.frame {
      VStack(alignment: .leading, spacing: 12) {
        TransitStage(frame: frame, session: session, showsSky: session.isBinaryLabSkyVisible)
        SimulationFrameSummary(
          frame: frame, isRunning: session.isRunning, includesScene: session.isBinaryLabSkyVisible
        )
        .equatable()
      }
    } else if case .error(let message) = session.displayState {
      Text(message).foregroundStyle(Theme.ink).borderedNote()
    } else {
      ProgressView("Calculating the selected scenario…")
        .frame(maxWidth: .infinity, minHeight: 260)
    }
  }
}
