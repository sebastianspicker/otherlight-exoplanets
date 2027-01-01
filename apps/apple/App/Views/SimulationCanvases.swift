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
  /// The radius of model B, drawn as a second outline at the planet's position.
  var comparisonRadiusMetres: Double? = nil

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
        let radius = max(3, physicalRadius * scale)
        if point.body == "planet", let comparisonRadiusMetres {
          drawComparison(
            context, center: center, radiusA: radius,
            radiusB: max(3, comparisonRadiusMetres * scale))
        } else {
          draw(context, isStar: isStar, center: center, radius: radius)
        }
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

  /// Draws the planet of model A dashed and the outline of model B solid at the same place.
  private func drawComparison(
    _ context: GraphicsContext, center: CGPoint, radiusA: Double, radiusB: Double
  ) {
    let discA = disc(center: center, radius: radiusA)
    context.fill(discA, with: .color(Theme.sky))
    context.stroke(discA, with: .color(Theme.skyA), style: .init(lineWidth: 2, dash: [5, 4]))
    context.stroke(
      disc(center: center, radius: radiusB), with: .color(Theme.skyB), lineWidth: 2)
  }

  /// Builds the circle of a body.
  private func disc(center: CGPoint, radius: Double) -> Path {
    Path(
      ellipseIn: CGRect(
        x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
  }

  /// Draws a star as a disc that dims toward its edge, any other body as a dark outlined disc.
  private func draw(_ context: GraphicsContext, isStar: Bool, center: CGPoint, radius: Double) {
    let disc = disc(center: center, radius: radius)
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
func verticalLine(at x: CGFloat, to bottom: CGFloat) -> Path {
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
