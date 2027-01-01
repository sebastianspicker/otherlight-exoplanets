// Draws the light curve of a series, its axes, recorded samples and time marker.
import SwiftUI
import TransitVisualization

/// Layers the reference light curve, accepted samples, and current-frame marker.
struct LightCurveCanvas: View {
  let series: SeriesSnapshot
  /// The curve of model B; the reference curve is then dashed.
  var comparison: ComparisonCurve? = nil
  let history: LightCurveHistory
  let markerTimeSeconds: Double
  let markerFlux: Double

  /// Builds the composite, accessibility-hidden light-curve drawing.
  var body: some View {
    let domain = comparison?.domain ?? series.lightCurveDomain
    return ZStack {
      StaticLightCurveCanvas(series: series, comparison: comparison)
        .equatable()
      AcceptedLightCurveHistoryCanvas(history: history, domain: domain)
      LightCurveMarkerCanvas(
        domain: domain,
        markerTimeSeconds: markerTimeSeconds,
        markerFlux: markerFlux)
    }
    .accessibilityHidden(true)
  }
}

/// Draws previously accepted light-curve samples over the static reference curve.
private struct AcceptedLightCurveHistoryCanvas: View {
  let history: LightCurveHistory
  let domain: LightCurveDomain

  /// Builds point marks only for samples inside the current plotting domain, filled in one call.
  var body: some View {
    Canvas { context, size in
      let mapper = LightCurveCoordinateMapper(domain: domain, size: size)
      var dots = Path()
      for sample in history.samples {
        guard let point = mapper.point(timeSeconds: sample.timeSeconds, flux: sample.flux) else {
          continue
        }
        dots.addEllipse(in: CGRect(x: point.x - 2, y: point.y - 2, width: 4, height: 4))
      }
      context.fill(dots, with: .color(Theme.ink3))
    }
  }
}

/// Caches the static curve drawing until the series identity changes.
@MainActor
private struct StaticLightCurveCanvas: View, Equatable {
  let series: SeriesSnapshot
  var comparison: ComparisonCurve? = nil
  /// Read in the body, so that the cached drawing follows a change of theme.
  @Environment(\.colorScheme) private var colorScheme

  /// Suppresses redundant redraws because the immutable keys cover every rendered input.
  nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.series.key == rhs.series.key && lhs.comparison?.key == rhs.comparison?.key
  }

  /// Builds the labelled axes, the contact lines and the model curve.
  var body: some View {
    let _ = colorScheme
    Canvas { context, size in
      let domain = comparison?.domain ?? series.lightCurveDomain
      let drawing = LightCurveDrawing(plot: series.plot, domain: domain, size: size)
      let axes = LightCurveAxes(domain: domain, track: series.track)
      axes.draw(context, mapper: drawing.mapper)
      guard let path = drawing.curvePath else { return }
      let dash: [CGFloat] = comparison == nil ? [] : [7, 5]
      context.stroke(path, with: .color(Theme.modelA), style: .init(lineWidth: 2, dash: dash))
      guard let comparison else { return }
      let other = LightCurveDrawing(
        plot: .init(points: comparison.points), domain: domain, size: size)
      if let path = other.curvePath {
        context.stroke(path, with: .color(Theme.modelB), lineWidth: 2)
      }
    }
    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
  }
}

/// Draws grid lines, tick labels and contact times of a light curve.
private struct LightCurveAxes {
  let domain: LightCurveDomain
  let track: TransitTrack?

  /// Draws flux labels inside the frame, below their grid line, where the curve leaves room.
  func draw(_ context: GraphicsContext, mapper: LightCurveCoordinateMapper) {
    let bounds = mapper.bounds
    let label = { (text: String) in
      context.resolve(Text(text).font(.caption2).monospacedDigit().foregroundStyle(Theme.ink3))
    }
    let fluxTicks = AxisTicks(lower: domain.lowerFlux, upper: domain.upperFlux, maximum: 5)
    for flux in fluxTicks.values {
      guard let point = mapper.point(timeSeconds: domain.firstTimeSeconds, flux: flux) else {
        continue
      }
      let grid = Path {
        $0.move(to: CGPoint(x: bounds.minX, y: point.y))
        $0.addLine(to: CGPoint(x: bounds.maxX, y: point.y))
      }
      context.stroke(grid, with: .color(Theme.line), lineWidth: 1)
      let text = label(fluxTicks.label(flux))
      if point.y + 14 < bounds.maxY {
        context.draw(text, at: CGPoint(x: bounds.minX + 4, y: point.y + 2), anchor: .topLeading)
      }
    }
    let unit = LightCurveTimeUnit(domain: domain, track: track)
    let timeTicks = AxisTicks(
      lower: unit.value(domain.firstTimeSeconds), upper: unit.value(domain.lastTimeSeconds),
      maximum: 6)
    for value in timeTicks.values {
      guard let point = mapper.point(timeSeconds: unit.seconds(value), flux: domain.lowerFlux)
      else { continue }
      let tick = Path {
        $0.move(to: CGPoint(x: point.x, y: bounds.maxY))
        $0.addLine(to: CGPoint(x: point.x, y: bounds.maxY - 5))
      }
      context.stroke(tick, with: .color(Theme.lineStrong), lineWidth: 1)
      context.draw(
        label(timeTicks.label(value)), at: CGPoint(x: point.x, y: bounds.maxY + 4), anchor: .top)
    }
    context.stroke(Path(bounds), with: .color(Theme.lineStrong), lineWidth: 1)
    drawContacts(context, mapper: mapper, label: label)
  }

  /// Names first and last contact at the foot of the plot, outside the dip.
  private func drawContacts(
    _ context: GraphicsContext, mapper: LightCurveCoordinateMapper,
    label: (String) -> GraphicsContext.ResolvedText
  ) {
    guard let track else { return }
    let contacts = [
      (track.ingressSeconds, "First contact", UnitPoint.bottomTrailing, -5.0),
      (track.egressSeconds, "Last contact", UnitPoint.bottomLeading, 5.0),
    ]
    for (time, name, anchor, offset) in contacts {
      guard let point = mapper.point(timeSeconds: time, flux: domain.lowerFlux) else { continue }
      context.stroke(
        verticalLine(at: point.x, to: mapper.bounds.maxY), with: .color(Theme.lineStrong),
        lineWidth: 1)
      context.draw(
        label(name), at: CGPoint(x: point.x + offset, y: mapper.bounds.maxY - 4), anchor: anchor)
    }
  }
}

/// Chooses round tick values and the decimals that tell them apart.
struct AxisTicks {
  let values: [Double]
  private let decimals: Int

  /// Uses steps of one, two or five times a power of ten.
  init(lower: Double, upper: Double, maximum: Int) {
    let rough = (upper - lower) / Double(max(maximum, 1))
    guard rough > 0, rough.isFinite else {
      values = []
      decimals = 0
      return
    }
    let magnitude = pow(10, floor(log10(rough)))
    let step = [1, 2, 5, 10].map { $0 * magnitude }.first { $0 >= rough * 0.999 } ?? rough
    let first = Int((lower / step).rounded(.up))
    let last = Int((upper / step).rounded(.down))
    values = first <= last ? (first...last).map { Double($0) * step } : []
    decimals = min(max(0, Int(-floor(log10(step * 1.001)))), 8)
  }

  /// Formats a tick with the decimals its step needs.
  func label(_ value: Double) -> String {
    String(format: "%.\(decimals)f", value == 0 ? 0 : value)
  }
}

/// Counts time in hours from mid-transit, or in days or hours of model time.
struct LightCurveTimeUnit {
  let title: String
  private let origin: Double
  private let scale: Double

  /// Chooses the origin and unit for the plotted span.
  init(domain: LightCurveDomain, track: TransitTrack?) {
    let days = domain.lastTimeSeconds - domain.firstTimeSeconds >= 2 * 86_400
    scale = track == nil && days ? 86_400 : 3_600
    origin = track?.centerSeconds ?? 0
    title = track != nil ? "Hours from mid-transit" : days ? "Time in days" : "Time in hours"
  }

  /// Converts a model time into the axis unit.
  func value(_ seconds: Double) -> Double { (seconds - origin) / scale }
  /// Converts an axis value back into a model time.
  func seconds(_ value: Double) -> Double { origin + value * scale }
}

/// Draws the vertical time cursor and marker for the currently displayed frame.
private struct LightCurveMarkerCanvas: View {
  let domain: LightCurveDomain
  let markerTimeSeconds: Double
  let markerFlux: Double

  /// Builds the marker only when its physical values map into the plotting domain.
  var body: some View {
    Canvas { context, size in
      let mapper = LightCurveCoordinateMapper(domain: domain, size: size)
      guard let marker = mapper.point(timeSeconds: markerTimeSeconds, flux: markerFlux) else {
        return
      }
      context.stroke(
        verticalLine(at: marker.x, to: mapper.bounds.maxY), with: .color(Theme.ink),
        lineWidth: 1.25)
      let dot = Path(ellipseIn: CGRect(x: marker.x - 5, y: marker.y - 5, width: 10, height: 10))
      context.fill(dot, with: .color(Theme.modelA))
      context.stroke(dot, with: .color(Theme.ground), lineWidth: 2)
    }
  }
}

/// Precomputes the coordinate conversion and path inputs for a light-curve Canvas.
private struct LightCurveDrawing {
  let mapper: LightCurveCoordinateMapper
  private let points: [PlotPoint]

  /// Captures the plot points and coordinate domain for a specific Canvas size.
  init(plot: PlotSnapshot, domain: LightCurveDomain, size: CGSize) {
    mapper = LightCurveCoordinateMapper(domain: domain, size: size)
    points = plot.points
  }

  /// Produces a continuous path when every plotted sample lies within the domain.
  var curvePath: Path? {
    guard points.count > 1 else { return nil }
    var path = Path()
    for (index, point) in points.enumerated() {
      guard let position = mapper.point(timeSeconds: point.timeSeconds, flux: point.flux) else {
        return nil
      }
      index == 0 ? path.move(to: position) : path.addLine(to: position)
    }
    return path
  }
}

/// Maps physical time and normalized flux values into inset Canvas coordinates.
struct LightCurveCoordinateMapper {
  let bounds: CGRect
  let domain: LightCurveDomain

  /// Defines the inset plotting bounds for a domain at the given Canvas size.
  init(domain: LightCurveDomain, size: CGSize) {
    self.domain = domain
    bounds = CGRect(origin: .zero, size: size).insetBy(dx: 24, dy: 24)
  }

  /// Converts a domain-valid light-curve sample into a Canvas point, or rejects it.
  func point(timeSeconds: Double, flux: Double) -> CGPoint? {
    let timeSpanSeconds = domain.lastTimeSeconds - domain.firstTimeSeconds
    guard timeSpanSeconds > 0 else { return nil }
    let normalizedTime = (timeSeconds - domain.firstTimeSeconds) / timeSpanSeconds
    guard (0...1).contains(normalizedTime) else { return nil }
    let normalizedFlux = min(
      max(
        (domain.upperFlux - flux)
          / max(domain.upperFlux - domain.lowerFlux, 1e-8),
        0),
      1)
    return CGPoint(
      x: bounds.minX + normalizedTime * bounds.width,
      y: bounds.minY + normalizedFlux * bounds.height)
  }
}
