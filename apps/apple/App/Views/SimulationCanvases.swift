// Draws the sky-plane and light-curve canvas representations of simulation snapshots.
import SwiftUI
import TransitCore
import TransitVisualization

/// Puts the sky view on the light curve's time axis, by the rule the Browser uses.
///
/// Near a transit the planet moves almost evenly, so its position can stand for the time. The view
/// is turned until the planet moves to the right and scaled until one second on the plot is the
/// distance the planet covers in it. This changes the drawing only, never the model.
struct SkyAlignment: Equatable {
  /// A planet further than this part of the plot width from its time would point at the wrong moment.
  static let maximumMismatchOfWidth = 0.01

  let pointsPerMetre: Double
  let starX: CGFloat
  let contactX: [CGFloat]
  let cursorX: CGFloat

  /// Takes over the horizontal scale of the plot below, or fails when one axis cannot serve both.
  init?(track: TransitTrack, domain: LightCurveDomain, timeSeconds: Double, width: CGFloat) {
    let plot = LightCurveCoordinateMapper(domain: domain, size: .init(width: width, height: width))
    let span = domain.lastTimeSeconds - domain.firstTimeSeconds
    guard Self.sharesAxis(track: track, domain: domain, timeSeconds: timeSeconds),
      plot.bounds.width > 0
    else { return nil }
    let pointsPerSecond = plot.bounds.width / span
    let xOf = { (time: Double) in
      plot.bounds.minX + (time - domain.firstTimeSeconds) * pointsPerSecond
    }
    pointsPerMetre = pointsPerSecond / track.speed
    starX = xOf(track.centerSeconds) - track.alongMetres * pointsPerMetre
    contactX = [xOf(track.ingressSeconds), xOf(track.egressSeconds)]
    cursorX = xOf(timeSeconds)
  }

  /// Reports whether the time is plotted and the path is straight enough, at any size.
  static func sharesAxis(track: TransitTrack, domain: LightCurveDomain, timeSeconds: Double)
    -> Bool
  {
    let span = domain.lastTimeSeconds - domain.firstTimeSeconds
    guard span > 0, (domain.firstTimeSeconds...domain.lastTimeSeconds).contains(timeSeconds) else {
      return false
    }
    return track.mismatchMetres / track.speed <= maximumMismatchOfWidth * span
  }
}

/// Draws the projected star and transiting bodies in sky-plane coordinates.
struct SkyCanvas: View {
  let scene: SceneSnapshot
  let starRadiusMetres: Double
  let bodyRadiiMetres: [String: Double]
  let zoomMultiplier: Double
  let track: TransitTrack?
  let domain: LightCurveDomain

  /// Reports whether a body is luminous; a detached binary names each of its stars.
  private nonisolated static func isStar(_ body: String) -> Bool {
    body != "planet" && body != "moon"
  }

  /// Orders bodies from far to near (larger z is nearer), so a nearer body covers a farther one. The
  /// central star joins them at the origin, so it hides a planet or moon behind it.
  nonisolated static func drawOrder(_ points: [SkyPoint]) -> [SkyPoint] {
    let hasStar = points.contains { isStar($0.body) }
    let star = SkyPoint(body: "star", position: .init(x: 0, y: 0, z: 0))
    return (hasStar ? points : points + [star]).sorted { $0.position.z < $1.position.z }
  }

  /// Builds the non-interactive Canvas on the shared time axis, or scaled to the stellar disc.
  var body: some View {
    Canvas { context, size in
      let alignment = alignment(width: size.width)
      let ownScale =
        min(size.width, size.height) * 0.34 * min(max(zoomMultiplier, 0.5), 4) / starRadiusMetres
      let scale = alignment?.pointsPerMetre ?? ownScale
      let origin = CGPoint(x: alignment?.starX ?? size.width / 2, y: size.height / 2)
      if let alignment { drawContacts(context, alignment: alignment, height: size.height) }
      var planet: CGPoint?
      for point in Self.drawOrder(scene.skyPoints) {
        let center = screenPoint(point.position, origin: origin, scale: scale)
        if point.body == "planet" { planet = center }
        let isStar = Self.isStar(point.body)
        let physicalRadius = bodyRadiiMetres[point.body] ?? (isStar ? starRadiusMetres : 0)
        draw(context, isStar: isStar, center: center, radius: max(3, physicalRadius * scale))
      }
      if let alignment, let planet {
        drawTimeLine(context, from: planet, cursorX: alignment.cursorX, height: size.height)
      }
    }
    .background(Theme.sky)
    .accessibilityHidden(true)
  }

  /// Shares the time axis unless the learner zooms by hand.
  private func alignment(width: CGFloat) -> SkyAlignment? {
    guard let track, zoomMultiplier == 1 else { return nil }
    return SkyAlignment(
      track: track, domain: domain, timeSeconds: scene.timeSeconds, width: width)
  }

  /// Turns a sky position so that the planet moves to the right, then scales it.
  private func screenPoint(_ position: Vector3, origin: CGPoint, scale: Double) -> CGPoint {
    let angle = track?.viewAngle ?? 0
    let x = position.x * cos(angle) + position.y * sin(angle)
    let y = position.y * cos(angle) - position.x * sin(angle)
    return CGPoint(x: origin.x + x * scale, y: origin.y - y * scale)
  }

  /// Draws a star as a disc that dims toward its edge, any other body as a dark outlined disc.
  private func draw(_ context: GraphicsContext, isStar: Bool, center: CGPoint, radius: Double) {
    let disc = Path(
      ellipseIn: CGRect(
        x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    if isStar {
      let dimmed = Gradient(stops: [
        .init(color: Theme.star, location: 0), .init(color: Theme.star, location: 0.6),
        .init(color: Self.limb, location: 1),
      ])
      context.fill(
        disc, with: .radialGradient(dimmed, center: center, startRadius: 0, endRadius: radius))
    } else {
      context.fill(disc, with: .color(Theme.sky))
    }
    // Overlapping stars and a planet off the star stay visible through their outline.
    context.stroke(disc, with: .color(isStar ? Theme.sky : Theme.skyInk3), lineWidth: 1)
  }

  /// Marks first and last contact; the lines run on through the light curve.
  private func drawContacts(_ context: GraphicsContext, alignment: SkyAlignment, height: CGFloat) {
    for x in alignment.contactX {
      context.stroke(verticalLine(at: x, to: height), with: .color(Theme.skyLine), lineWidth: 1)
    }
  }

  /// Runs down from the planet and meets the plot at the current time.
  private func drawTimeLine(
    _ context: GraphicsContext, from planet: CGPoint, cursorX: CGFloat, height: CGFloat
  ) {
    var line = Path()
    line.move(to: planet)
    line.addLine(to: CGPoint(x: planet.x, y: height - 14))
    line.addLine(to: CGPoint(x: cursorX, y: height))
    // The dark casing keeps the line readable on the bright star.
    context.stroke(line, with: .color(Theme.sky), lineWidth: 4)
    context.stroke(line, with: .color(Theme.skyInk), lineWidth: 1.25)
  }

  /// The colour of the star at its edge.
  private static let limb = Color(red: 0.8, green: 0.55, blue: 0.05)
}

/// Builds a vertical line from the top of a canvas.
private func verticalLine(at x: CGFloat, to bottom: CGFloat) -> Path {
  Path {
    $0.move(to: CGPoint(x: x, y: 0))
    $0.addLine(to: CGPoint(x: x, y: bottom))
  }
}

/// Draws a closed figure frame with inward ticks on all four sides, in the figure-frame hairline.
private func drawFigureFrame(_ context: GraphicsContext, in bounds: CGRect, ticks: Int = 5) {
  var frame = Path(bounds)
  let tick: CGFloat = 5
  for index in 1..<ticks {
    let fraction = CGFloat(index) / CGFloat(ticks)
    let x = bounds.minX + bounds.width * fraction
    let y = bounds.minY + bounds.height * fraction
    frame.move(to: CGPoint(x: x, y: bounds.maxY))
    frame.addLine(to: CGPoint(x: x, y: bounds.maxY - tick))
    frame.move(to: CGPoint(x: x, y: bounds.minY))
    frame.addLine(to: CGPoint(x: x, y: bounds.minY + tick))
    frame.move(to: CGPoint(x: bounds.minX, y: y))
    frame.addLine(to: CGPoint(x: bounds.minX + tick, y: y))
    frame.move(to: CGPoint(x: bounds.maxX, y: y))
    frame.addLine(to: CGPoint(x: bounds.maxX - tick, y: y))
  }
  context.stroke(frame, with: .color(Theme.lineStrong), lineWidth: 1)
}

/// Draws the residual figure's frame and its dotted zero line.
private func drawResidualAxes(_ context: GraphicsContext, in plot: CGRect) {
  drawFigureFrame(context, in: plot)
  context.stroke(
    Path {
      $0.move(to: CGPoint(x: plot.minX, y: plot.midY))
      $0.addLine(to: CGPoint(x: plot.maxX, y: plot.midY))
    }, with: .color(Theme.ink3), style: StrokeStyle(lineWidth: 1, dash: [1, 3]))
}

/// Displays observed-minus-calculated residuals recorded for one transiting body.
struct TransitOCChart: View {
  let history: TransitEventHistory
  let transitBody: TransitBody

  /// Builds the residual plot or its data-collection placeholder.
  var body: some View {
    let residuals = history.residualMilliseconds(for: transitBody)
    ZStack {
      Canvas { context, size in
        let plot = CGRect(origin: .zero, size: size).insetBy(dx: 24, dy: 18)
        let middle = plot.midY
        drawResidualAxes(context, in: plot)
        guard residuals.count > 1 else { return }
        let maximumMagnitude = max(
          residuals.map { abs($0.milliseconds) }.max() ?? 0, Double.leastNonzeroMagnitude)
        for residual in residuals {
          let x =
            plot.minX + CGFloat(residual.ordinal) / CGFloat(max(residuals.last?.ordinal ?? 1, 1))
            * plot.width
          let y = middle - residual.milliseconds / maximumMagnitude * plot.height * 0.42
          context.fill(
            Path(ellipseIn: CGRect(x: x - 4, y: y - 4, width: 8, height: 8)),
            with: .color(Theme.modelA))
        }
      }
      .accessibilityHidden(true)
      if residuals.count < 2 {
        Text("Collect at least two \(transitBody.rawValue) transit events to calculate O-C.")
          .font(.caption)
          .foregroundStyle(Theme.ink3)
          .multilineTextAlignment(.center)
          .padding()
      }
    }
  }
}

/// Layers the reference light curve, accepted samples, and current-frame marker.
struct LightCurveCanvas: View {
  let series: SeriesSnapshot
  let history: LightCurveHistory
  let markerTimeSeconds: Double
  let markerFlux: Double

  /// Builds the composite, accessibility-hidden light-curve drawing.
  var body: some View {
    ZStack {
      StaticLightCurveCanvas(series: series)
        .equatable()
      AcceptedLightCurveHistoryCanvas(history: history, domain: series.lightCurveDomain)
      LightCurveMarkerCanvas(
        domain: series.lightCurveDomain,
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
  /// Read in the body, so that the cached drawing follows a change of theme.
  @Environment(\.colorScheme) private var colorScheme

  /// Suppresses redundant redraws because the immutable key covers every rendered series input.
  nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.series.key == rhs.series.key
  }

  /// Builds the labelled axes, the contact lines and the model curve.
  var body: some View {
    let _ = colorScheme
    Canvas { context, size in
      let drawing = LightCurveDrawing(
        plot: series.plot,
        domain: series.lightCurveDomain,
        size: size)
      let axes = LightCurveAxes(domain: series.lightCurveDomain, track: series.track)
      axes.draw(context, mapper: drawing.mapper)
      guard let path = drawing.curvePath else { return }
      context.stroke(path, with: .color(Theme.modelA), lineWidth: 2)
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
