// Presents the simulation dashboard, diagnostics, and calculation-state fallbacks.
import Foundation
import SwiftUI
import TransitEducation
import TransitVisualization

/// Presents the current simulation frame, diagnostics, and calculation status.
struct SimulationDashboard: View {
  let session: EducationSession

  /// Builds the scrollable dashboard from the latest valid presentation frame.
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        RunningHead(kind: .education)
        HStack(alignment: .firstTextBaseline) {
          ScreenTitle(
            title: "Planet transit",
            subtitle: "The sky view stands on the light curve of the same transit.")
          Spacer()
          Text(session.calculationStatus).font(.callout).foregroundStyle(Theme.ink2)
        }
        if let frame = session.frame {
          TransitStage(frame: frame, session: session, showsSky: true)
          SimulationFrameSummary(
            frame: frame, isRunning: session.isRunning,
            transitEventCount: session.selectedTransitEventCount,
            latestResidualMilliseconds: session.selectedTransitResidualSummary.latest
          )
          .equatable()
          EvidenceSection(title: "O-C history", note: "in milliseconds") {
            TransitOCChart(
              history: session.transitEventHistory, transitBody: session.selectedTransitBody
            )
            .frame(height: 170)
          }
          TimingHistoryControls(session: session)
        } else if case .loading = session.displayState {
          ProgressView("Calculating the selected scenario…").frame(
            maxWidth: .infinity, minHeight: 500)
        } else if case .error(let message) = session.displayState {
          ContentUnavailableView(
            "Calculation needs attention", systemImage: "exclamationmark.triangle",
            description: Text(message)
          )
          .frame(minHeight: 500)
        } else {
          ContentUnavailableView("No simulation frame", systemImage: "waveform.path")
            .frame(minHeight: 500)
        }
        FieldGuide()
      }
      .padding(20)
      .frame(maxWidth: 1_100, alignment: .leading)
      .frame(maxWidth: .infinity)
      .buttonStyle(OutlinedButtonStyle())
    }
    .background(Theme.ground)
    .accessibilityIdentifier("simulation-dashboard")
  }

}

/// Renders a portable two-star lab without representing it as a scientific execution surface.
struct DetachedBinaryLabView: View {
  let session: EducationSession

  /// Builds the hypothesis, reveal, sky, and light-curve learning surface.
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        RunningHead(kind: .education)
        header
        hypothesisCard
        if let frame = session.frame {
          TransitStage(frame: frame, session: session, showsSky: session.isBinaryLabSkyVisible)
          SimulationFrameSummary(
            frame: frame, isRunning: session.isRunning, includesScene: session.isBinaryLabSkyVisible
          )
          .equatable()
          .accessibilityIdentifier("detached-binary-figure-summary")
        } else if case .loading = session.displayState {
          ProgressView("Calculating the detached-binary Education preview…")
            .frame(maxWidth: .infinity, minHeight: 360)
        } else if case .error(let message) = session.displayState {
          ContentUnavailableView(
            "Education preview needs attention", systemImage: "exclamationmark.triangle",
            description: Text(message)
          )
          .frame(maxWidth: .infinity, minHeight: 360)
        } else {
          ContentUnavailableView("No simulation frame", systemImage: "waveform.path")
            .frame(maxWidth: .infinity, minHeight: 360)
        }
        FieldGuide()
      }
      .padding(20)
      .frame(maxWidth: 1_100, alignment: .leading)
      .frame(maxWidth: .infinity)
      .buttonStyle(OutlinedButtonStyle())
    }
    .background(Theme.ground)
    .accessibilityIdentifier("detached-binary-lab")
  }

  /// Labels the bounded mode and its live calculation state without implying scientific execution.
  private var header: some View {
    HStack(alignment: .firstTextBaseline) {
      ScreenTitle(
        title: "Eclipses of a double star",
        subtitle: "Two-star barycentric geometry and luminous-disk overlap.")
      Spacer()
      Text(session.calculationStatus).font(.callout).foregroundStyle(Theme.ink2)
    }
  }

  /// Requires an explicit learner hypothesis before guarded reveal and locked controls can advance.
  private var hypothesisCard: some View {
    EvidenceSection(title: "Hypothesis and reveal") {
      VStack(alignment: .leading, spacing: 10) {
        Picker(
          "Hypothesis",
          selection: Binding(
            get: { session.binaryLab?.hypothesis },
            set: { if let hypothesis = $0 { session.setBinaryLabHypothesis(hypothesis) } })
        ) {
          Text("Choose a hypothesis").tag(BinaryLabWorkspace.Hypothesis?.none)
          Text("Primary eclipse is deepest")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.primaryEclipseDeepest))
          Text("Secondary eclipse dominates")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.secondaryEclipseDominates))
          Text("Eccentricity shifts eclipse spacing")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.eccentricityShiftsEclipseSpacing))
        }
        .accessibilityIdentifier("binary-lab-hypothesis")

        if session.isBinaryLabSkyVisible {
          Label("Sky view revealed", systemImage: "eye")
            .foregroundStyle(Theme.ink2)
        } else {
          Text("The sky view remains hidden until the V4 reveal condition is satisfied.")
            .font(.footnote)
            .foregroundStyle(Theme.ink2)
          Button("Reveal sky view") { session.revealBinaryLabSky() }
            .disabled(!session.canRevealBinaryLabSky)
            .accessibilityIdentifier("binary-lab-reveal")
        }
        Label(
          session.isParameterEditingLocked
            ? "Parameters are locked until a hypothesis is selected."
            : "Parameters are unlocked. Use the inspector for primary-star photometry.",
          systemImage: session.isParameterEditingLocked ? "lock.fill" : "lock.open"
        )
        .font(.footnote)
        .foregroundStyle(Theme.ink2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Stacks the sky view directly on the light curve, so that both read along one time axis.
private struct TransitStage: View {
  let frame: PresentationFrame
  let session: EducationSession
  let showsSky: Bool

  /// Builds sky, curve, axis title, legend and the sentence about the shared axis.
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      sky.aspectRatio(3.3, contentMode: .fit)
      LightCurveCanvas(
        series: frame.series, history: session.lightCurveHistory,
        markerTimeSeconds: frame.scene.timeSeconds, markerFlux: frame.scene.flux
      )
      .frame(height: 260)
      Text(LightCurveTimeUnit(domain: frame.series.lightCurveDomain, track: frame.series.track).title)
        .font(.caption)
        .foregroundStyle(Theme.ink2)
        .frame(maxWidth: .infinity)
      legend.padding(.top, 8)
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
        track: frame.series.track, domain: frame.series.lightCurveDomain)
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

  /// Names the curve and the dots of recorded frames.
  private var legend: some View {
    HStack(spacing: 16) {
      HStack(spacing: 6) {
        Theme.modelA.frame(width: 22, height: 2)
        Text(
          session.isDetachedBinaryLab
            ? "Model flux, relative to both stars together" : "Model flux, relative to the star alone")
      }
      HStack(spacing: 6) {
        Circle().fill(Theme.ink3).frame(width: 5, height: 5)
        Text("Recorded frames")
      }
    }
    .font(.caption)
    .foregroundStyle(Theme.ink2)
    .accessibilityElement(children: .combine)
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

/// Decides when two frame generations leave the accessibility summary unchanged.
enum FrameSummaryThrottle {
  /// Buckets generations by 15 while playing; when paused every generation, such as a Jump, counts.
  static func isSameGeneration(_ lhs: Int, _ rhs: Int, isRunning: Bool) -> Bool {
    isRunning ? lhs / 15 == rhs / 15 : lhs == rhs
  }
}

/// Summarizes visual simulation data in text for assistive technologies.
@MainActor
private struct SimulationFrameSummary: View, Equatable {
  let frame: PresentationFrame
  let isRunning: Bool
  let includesScene: Bool
  let transitEventCount: Int?
  let latestResidualMilliseconds: Double?

  /// Creates a visual-evidence summary, with timing evidence when the dashboard provides it.
  init(
    frame: PresentationFrame, isRunning: Bool, includesScene: Bool = true,
    transitEventCount: Int? = nil, latestResidualMilliseconds: Double? = nil
  ) {
    self.frame = frame
    self.isRunning = isRunning
    self.includesScene = includesScene
    self.transitEventCount = transitEventCount
    self.latestResidualMilliseconds = latestResidualMilliseconds
  }

  /// Compares data that changes the accessibility summary while throttling frame churn.
  nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.frame.series.key == rhs.frame.series.key
      && FrameSummaryThrottle.isSameGeneration(
        lhs.frame.generation, rhs.frame.generation, isRunning: rhs.isRunning)
      && lhs.includesScene == rhs.includesScene
      && lhs.transitEventCount == rhs.transitEventCount
      && lhs.latestResidualMilliseconds == rhs.latestResidualMilliseconds
  }

  /// Builds the visible caption and consolidated accessibility label.
  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if includesScene { Text(AccessibleSummary.scene(frame.scene)) }
      Text(AccessibleSummary.plot(frame.plot))
      if let timingSummary { Text(timingSummary) }
    }
    .font(.caption)
    .foregroundStyle(Theme.ink2)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(accessibilitySummary)
  }

  /// Combines scene, light-curve, and timing values into one spoken summary.
  private var accessibilitySummary: String {
    (includesScene ? "Sky view. \(AccessibleSummary.scene(frame.scene)) " : "")
      + "Light-curve marker: time \(String(format: "%.0f", frame.scene.timeSeconds)) seconds, "
      + "normalized flux "
      + "\(String(format: "%.6f", frame.scene.flux)). "
      + AccessibleSummary.plot(frame.plot)
      + (timingSummary.map { " \($0)" } ?? "")
  }

  /// Describes whether enough event history exists to calculate an O-C residual.
  private var timingSummary: String? {
    guard let transitEventCount else { return nil }
    guard let latestResidualMilliseconds else {
      return "\(transitEventCount) diagnostic transit events; at least two are needed for O-C."
    }
    return String(
      format: "%d diagnostic transit events; latest O-C %.3f milliseconds.",
      transitEventCount, latestResidualMilliseconds)
  }
}

/// Controls selection, inspection, and clearing of accepted light-curve and timing history.
private struct TimingHistoryControls: View {
  let session: EducationSession

  #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
  #endif

  /// Builds compact history metrics and destructive actions with their undo controls.
  var body: some View {
    #if os(iOS)
      if horizontalSizeClass == .compact {
        compactHistoryControls
      } else {
        regularHistoryControls
      }
    #else
      regularHistoryControls
    #endif
  }

  /// Counts what was recorded and says how to go on after a clear.
  private var historyStatus: String {
    let counts =
      "\(session.selectedTransitEventCount) \(session.selectedTransitBody.rawValue) events, \(session.lightCurveHistory.samples.count) accepted frames"
    return session.transitEventHistory.isHeldByClear(for: session.selectedTransitBody)
      ? counts + ". Cleared transits are recorded again after Jump to Transit or Reset." : counts
  }

  /// Preserves the desktop grid while allowing aligned metrics on ample horizontal space.
  private var regularHistoryControls: some View {
    let residuals = session.selectedTransitResidualSummary
    return Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
      GridRow {
        Picker(
          "Timing body",
          selection: Binding(
            get: { session.selectedTransitBody },
            set: { session.setSelectedTransitBody($0) })
        ) {
          ForEach(TransitBody.allCases, id: \.self) { body in
            Text(body.rawValue.capitalized).tag(body)
          }
        }
        .frame(maxWidth: 240)
        Text(historyStatus)
          .foregroundStyle(Theme.ink2)
      }
      GridRow {
        Text("Latest O-C")
        Text(formatted(residuals.latest))
      }
      GridRow {
        Text("RMS O-C")
        Text(formatted(residuals.rms))
      }
      GridRow {
        HStack {
          Button("Clear light history") { session.clearLightCurveHistory() }
          Button("Undo") { session.undoClearLightCurveHistory() }
            .accessibilityLabel("Undo light history clear")
        }
        HStack {
          Button("Clear timing history") { session.clearTransitEventHistory() }
          Button("Undo") { session.undoClearTransitEventHistory() }
            .accessibilityLabel("Undo timing history clear")
        }
      }
    }
    .font(.caption)
    .borderedNote()
  }

  #if os(iOS)
    /// Stacks history metrics and actions so controls remain legible in compact widths.
    private var compactHistoryControls: some View {
      let residuals = session.selectedTransitResidualSummary
      return VStack(alignment: .leading, spacing: 10) {
        Picker(
          "Timing body",
          selection: Binding(
            get: { session.selectedTransitBody },
            set: { session.setSelectedTransitBody($0) })
        ) {
          ForEach(TransitBody.allCases, id: \.self) { body in
            Text(body.rawValue.capitalized).tag(body)
          }
        }
        .pickerStyle(.segmented)
        Text(historyStatus)
          .foregroundStyle(Theme.ink2)
        LabeledContent(
          "Latest O-C", value: formatted(residuals.latest))
        LabeledContent("RMS O-C", value: formatted(residuals.rms))
        VStack(alignment: .leading, spacing: 6) {
          Button("Clear light history") { session.clearLightCurveHistory() }
          Button("Undo light history clear") { session.undoClearLightCurveHistory() }
          Button("Clear timing history") { session.clearTransitEventHistory() }
          Button("Undo timing history clear") { session.undoClearTransitEventHistory() }
        }
      }
      .font(.caption)
      .borderedNote()
    }
  #endif

  /// Formats an O-C metric or explains the minimum event requirement.
  private func formatted(_ value: Double?) -> String {
    guard let value else { return "Needs at least two events" }
    return String(format: "%.3f ms", value)
  }
}
