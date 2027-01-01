// Finds the moon transit that belongs to one planet transit and the moon's closest approach.
import Foundation

/// Moon event selection for the timing diagnostics and the lesson signals.
extension SimulationEngine {
  /// Returns the moon event containing the query, reusing the last solved one.
  mutating func containingMoonEvent(at absoluteSeconds: Double) -> SolvedTransitEvent? {
    guard scenario.moon != nil else { return nil }
    if let cached = solvedMoonTransitCache,
      absoluteSeconds >= cached.ingressSeconds, absoluteSeconds <= cached.egressSeconds
    {
      return cached
    }
    solvedMoonTransitCache = Self.solveTransitEvent(
      scenario: scenario, body: .moon, containingSeconds: absoluteSeconds,
      samplingPeriodSeconds: scenario.planet.orbit.periodSeconds)
    return solvedMoonTransitCache
  }

  /// Returns the moon transit centred nearest to a planet transit, cached per transit number like
  /// the planet event, or nil when the moon does not transit in that cycle.
  mutating func moonEventNearest(_ planetCentre: Double, transitNumber: Int)
    -> SolvedTransitEvent?
  {
    if let cache = solvedMoonCycleCache, cache.number == transitNumber { return cache.event }
    let event = Self.solveMoonEvent(scenario: scenario, nearSeconds: planetCentre)
    solvedMoonCycleCache = (transitNumber, event)
    return event
  }

  /// Returns the moon's closest front-of-star approach in stellar radii (the Browser `bMoon`) in
  /// the planet cycle nearest the given absolute time, or nil without a moon in front.
  public static func moonImpactParameter(
    for scenario: EducationScenarioV4, nearSeconds: Double
  ) -> Double? {
    let period = scenario.planet.orbit.periodSeconds
    guard scenario.detachedBinary == nil, scenario.moon != nil, nearSeconds.isFinite,
      period.isFinite, period > 0
    else { return nil }
    let reference = planetClosestApproachSeconds(for: scenario)
    let centre = reference + ((nearSeconds - reference) / period).rounded() * period
    let knots = moonSearchKnots(scenario: scenario, around: centre)
    let separation = { (time: Double) in
      separationSquared(scenario: scenario, body: .moon, at: time)
    }
    let values = knots.map(separation)
    guard let best = values.indices.min(by: { values[$0] < values[$1] }), values[best].isFinite
    else { return nil }
    let refined = boundedMinimum(
      separation, lower: knots[max(best - 1, 0)], upper: knots[min(best + 1, knots.count - 1)])
    return min(values[best], separation(refined)).squareRoot() / scenario.star.radiusMetres
  }

  /// Solves the moon transit whose lowest contact value lies nearest the given time.
  static func solveMoonEvent(scenario: EducationScenarioV4, nearSeconds: Double)
    -> SolvedTransitEvent?
  {
    guard let moon = scenario.moon else { return nil }
    let contactRadius = scenario.star.radiusMetres + moon.radiusMetres
    let knots = moonSearchKnots(scenario: scenario, around: nearSeconds)
    let value = { (time: Double) in
      contactValue(scenario: scenario, body: .moon, at: time, contactRadius: contactRadius)
    }
    let values = knots.map(value)
    var candidates: [Double] = []
    for index in knots.indices.dropFirst().dropLast() {
      guard values[index] <= values[index - 1], values[index] <= values[index + 1] else { continue }
      let refined = boundedMinimum(value, lower: knots[index - 1], upper: knots[index + 1])
      let lowest = value(refined) < values[index] ? refined : knots[index]
      if value(lowest) < 0 { candidates.append(lowest) }
    }
    guard
      let nearest = candidates.min(by: { abs($0 - nearSeconds) < abs($1 - nearSeconds) })
    else { return nil }
    return solveTransitEvent(
      scenario: scenario, body: .moon, containingSeconds: nearest,
      samplingPeriodSeconds: scenario.planet.orbit.periodSeconds)
  }

  /// Returns evenly spaced times around a planet transit that cover every moon crossing of it: the
  /// planet needs about the window's half-width to cross the star widened by the moon's orbit, and
  /// the spacing resolves the moon's orbit.
  private static func moonSearchKnots(scenario: EducationScenarioV4, around centre: Double)
    -> [Double]
  {
    guard let moon = scenario.moon else { return [] }
    let period = scenario.planet.orbit.periodSeconds
    let velocity = relativeState(scenario: scenario, body: .planet, at: centre).velocity
    let speed = hypot(velocity.x, velocity.y)
    let reach =
      scenario.star.radiusMetres + moon.radiusMetres
      + moon.orbit.semiMajorAxisMetres * (1 + moon.orbit.eccentricity)
    let halfWidth = speed > 0 ? min(period / 2, 2 * reach / speed) : period / 2
    let wanted = (2 * halfWidth / (moon.orbit.periodSeconds / 64)).rounded(.up)
    let count = wanted.isFinite ? Int(max(192, min(8192, wanted))) : 192
    return (0...count).map { centre - halfWidth + 2 * halfWidth * Double($0) / Double(count) }
  }
}
