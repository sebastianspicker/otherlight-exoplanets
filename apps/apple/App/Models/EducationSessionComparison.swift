// Holds the A/B comparison of the planet radius and words its numbers.
import Foundation
import TransitCore
import TransitVisualization

/// Provides the comparison of the accepted model A with another planet radius, model B.
extension EducationSession {
  /// The Browser's limits of a planet radius.
  static let comparisonBoundsKilometres: ClosedRange<Double> = 1_000...200_000

  /// The radius to compute: none in Guided Labs or in the binary lab.
  var effectiveComparisonRadiusMetres: Double? {
    shownSection == .simulation && !isDetachedBinaryLab ? comparisonRadiusMetres : nil
  }

  /// Turns the comparison on, with B at half the radius of A, or off.
  func setComparisonEnabled(_ enabled: Bool) {
    turnComparisonOff()
    if enabled {
      setComparisonRadius(kilometres: (scenario.planet.radiusMetres / 2_000).rounded())
    } else {
      requestComparison()
    }
  }

  /// Forgets model B without asking for a frame.
  func turnComparisonOff() {
    comparisonRadiusMetres = nil
    comparisonRadiusError = nil
    isDraggingComparison = false
  }

  /// Follows the slider, which moves in whole kilometres.
  func dragComparisonRadius(kilometres: Double) {
    let rounded = kilometres.rounded()
    guard rounded * 1_000 != comparisonRadiusMetres else { return }
    setComparisonRadius(kilometres: rounded, asTick: true)
  }

  /// On release, asks for the curve of exactly the final radius.
  func setComparisonDragging(_ dragging: Bool) {
    isDraggingComparison = dragging
    if !dragging { requestComparison() }
  }

  /// Accepts the typed radius within the limits; another text stays for correction.
  func commitComparisonDraft() {
    guard let current = comparisonRadiusMetres,
      draftComparisonRadiusKilometres != EducationDraftPolicy.kilometres(current)
    else {
      comparisonRadiusError = nil
      return
    }
    let bounds = Self.comparisonBoundsKilometres
    guard
      let value = EducationDraftPolicy.finiteNumber(from: draftComparisonRadiusKilometres),
      bounds.contains(value)
    else {
      comparisonRadiusError = "Enter a planet radius between 1,000 and 200,000 km."
      return
    }
    setComparisonRadius(kilometres: value)
  }

  /// Takes a radius within the limits and asks for its curve.
  private func setComparisonRadius(kilometres: Double, asTick: Bool = false) {
    let bounds = Self.comparisonBoundsKilometres
    let bounded = min(max(kilometres, bounds.lowerBound), bounds.upperBound)
    comparisonRadiusMetres = bounded * 1_000
    draftComparisonRadiusKilometres = EducationDraftPolicy.text(bounded)
    comparisonRadiusError = nil
    requestComparison(asTick: asTick)
  }

  /// Asks for a frame with the current B; series A is kept.
  func requestComparison(asTick: Bool = false) {
    requestCalculation(refreshSeries: false, announcesWork: false, isPlaybackTick: asTick)
  }

  /// An outcome shows only if it compares as asked now; a dragged radius may lag behind.
  nonisolated static func accepts(
    comparisonRadius: Double?, wanted: Double?, isDragging: Bool
  ) -> Bool {
    guard let comparisonRadius, let wanted else { return comparisonRadius == wanted }
    return isDragging || comparisonRadius == wanted
  }

  /// The curve of B to draw with a frame, if the comparison is shown and could be computed.
  func shownComparison(in frame: PresentationFrame) -> ComparisonCurve? {
    guard effectiveComparisonRadiusMetres != nil, frame.comparison?.failure == nil else {
      return nil
    }
    return frame.comparison
  }
}

/// The numbers of one comparison as text, for the table and for assistive technologies.
struct ComparisonSummary: Equatable {
  let radiusA: String
  let radiusB: String
  let ratio: String
  let geometricA: String
  let geometricB: String
  let computedA: String
  let computedB: String

  /// Words both models; a curve that has not arrived says so.
  init(
    scenario: EducationScenarioV4, radiusBMetres: Double, pointsA: [PlotPoint],
    pointsB: [PlotPoint]?
  ) {
    let radiusAMetres = scenario.planet.radiusMetres
    let factor = radiusBMetres / radiusAMetres
    radiusA = Self.kilometres(radiusAMetres)
    radiusB = Self.kilometres(radiusBMetres)
    ratio = "\(Self.number(factor))× the radius covers \(Self.number(factor * factor))× the area."
    geometricA = Self.geometricDepth(radiusAMetres, star: scenario.star.radiusMetres)
    geometricB = Self.geometricDepth(radiusBMetres, star: scenario.star.radiusMetres)
    computedA = Self.deepest(pointsA)
    computedB = pointsB.map(Self.deepest) ?? "Not computed"
  }

  /// One sentence per model and the ratio, each number once.
  var spoken: String {
    "Radius of B over radius of A: \(ratio) "
      + "Model A: radius \(radiusA), geometric depth \(geometricA), computed depth \(computedA). "
      + "Model B: radius \(radiusB), geometric depth \(geometricB), computed depth \(computedB)."
  }

  /// Formats a length in metres as grouped kilometres.
  static func kilometres(_ metres: Double) -> String { "\(number(metres / 1_000)) km" }

  /// Formats with at most three decimals, as the Browser does.
  private static func number(_ value: Double) -> String {
    value.formatted(
      .number.precision(.fractionLength(0...3)).locale(Locale(identifier: "en_US")))
  }

  /// `(Rp / R*)^2`, which holds only for a planet that fits on the star.
  private static func geometricDepth(_ radius: Double, star: Double) -> String {
    radius <= star
      ? "\(number(100 * pow(radius / star, 2)))%" : "Outside full-overlap reference"
  }

  /// How far the curve falls below the star's own light at its lowest sample.
  private static func deepest(_ points: [PlotPoint]) -> String {
    "\(number(100 * max(0, 1 - (points.map(\.flux).min() ?? 1))))%"
  }
}
