// Implements the simplified orbital, photometric, and transit-timing simulation kernel.
import Foundation

/// Computes the overlap of two circular sky-plane silhouettes in square input units.
public enum CircularOccultation {
  /// Returns zero for invalid or disjoint geometry and uses the exact two-circle intersection otherwise.
  public static func overlapArea(radius first: Double, _ second: Double, separation: Double)
    -> Double
  {
    guard first.isFinite, first > 0, second.isFinite, second > 0, separation.isFinite,
      separation >= 0
    else { return 0 }
    if separation >= first + second { return 0 }
    if separation <= abs(first - second) { return .pi * min(first, second) * min(first, second) }
    let x = (separation * separation + first * first - second * second) / (2 * separation)
    let y = sqrt(max(0, first * first - x * x))
    let a1 = acos(max(-1, min(1, x / first)))
    let a2 = acos(max(-1, min(1, (separation - x) / second)))
    return first * first * a1 + second * second * a2 - separation * y
  }
}

/// Evaluates the normalized quadratic stellar limb-darkening approximation.
public enum QuadraticLimbDarkening {
  /// Clamps `mu` and the resulting intensity to the visible stellar disk's physical range.
  public static func intensity(mu: Double, u1: Double, u2: Double) -> Double {
    let x = 1 - max(0, min(1, mu))
    return max(0, 1 - u1 * x - u2 * x * x)
  }
}

/// The shape of a transit bottom under quadratic limb darkening.
extension QuadraticLimbDarkening {
  /// Returns the mid-transit depth over the depth a quarter duration later, relative to a uniform
  /// star (then 1), as the Browser `transitCurvatureRatio`; nil without a transit.
  ///
  /// `impactParameter` and `radiusRatio` are in stellar radii.
  public static func transitCurvatureRatio(
    u1: Double, u2: Double, impactParameter b: Double, radiusRatio k: Double
  ) -> Double? {
    guard b.isFinite, k.isFinite, k > 0, b < 1 + k else { return nil }
    let halfChord = sqrt(max(0, (1 + k) * (1 + k) - b * b))
    /// Returns the depth at mid-transit over the depth half-way to last contact.
    func bottomRatio(_ u1: Double, _ u2: Double) -> Double? {
      /// Returns the blocked fraction at a projected distance in stellar radii.
      func depth(_ distance: Double) -> Double {
        1 - DiskIntegration.limbDarkenedCircleVisibility(p: k, d: distance, u1: u1, u2: u2)
      }
      let quarter = depth(hypot(b, halfChord / 2))
      return quarter > 0 ? depth(b) / quarter : nil
    }
    guard let law = bottomRatio(u1, u2), let uniform = bottomRatio(0, 0) else { return nil }
    return law / uniform
  }
}

/// Produces educational transit snapshots from Keplerian sky-plane geometry in SI units.
///
/// The engine uses fixed Kepler orbits, a sampled limb-darkened stellar disk, circular or oblate
/// opaque occulters, and additive phase terms. It intentionally omits N-body evolution and detailed
/// radiative transfer so results stay deterministic and responsive for the teaching workspace.
public struct SimulationEngine: Sendable {
  public let scenario: EducationScenarioV4
  var transitReferenceCache: TransitReferenceEphemeris?
  var solvedTransitCache: (number: Int, event: SolvedTransitEvent?)?
  var solvedMoonTransitCache: SolvedTransitEvent?
  var solvedMoonCycleCache: (number: Int, event: SolvedTransitEvent?)?
  /// The unocculted limb-darkened grid flux of the last patch set; the rest of it is immutable.
  var unionTotalCache: (patches: [BrightnessPatch], total: Double)?

  /// Validates the scenario before accepting it; invalid physical inputs throw `ValidationError`.
  public init(scenario: EducationScenarioV4) throws {
    let issues = Self.validate(scenario)
    guard issues.isEmpty else { throw ValidationError(issues) }
    self.scenario = scenario
    self.transitReferenceCache = Self.referenceEphemeris(for: scenario)
    self.solvedTransitCache = nil
    self.solvedMoonTransitCache = nil
    self.solvedMoonCycleCache = nil
    self.unionTotalCache = nil
  }

  /// Evaluates positions, flux components, and timing diagnostics at an absolute SI time in seconds.
  public mutating func step(at timeSeconds: Double) throws -> EducationStep {
    guard timeSeconds.isFinite else { throw ValidationError([.nonFinite(field: "timeSeconds")]) }
    let elapsed = timeSeconds - scenario.epochSeconds
    if let binary = scenario.detachedBinary {
      return binaryStep(binary, elapsed: elapsed, at: timeSeconds)
    }
    let parts = fluxParts(at: timeSeconds)
    let state = parts.state
    let stellar = parts.stellar
    let transitFactor = stellar.transitFactor
    let visibility = parts.visibility
    let total = parts.total
    var points = [SkyPoint(body: "planet", position: state.planet)]
    if let moonPosition = state.moon, scenario.moon != nil {
      points.append(SkyPoint(body: "moon", position: moonPosition))
    }
    let solvedTiming = timingSample(at: timeSeconds)
    let diagnostics = solvedTiming.diagnostics
    let timingAvailable = solvedTiming.signal.isValid || diagnostics.moonTransitCenterSec != nil
    let events = [
      RenderEvent(
        id: "transit", kind: "transit", label: "Transit attenuation active",
        active: transitFactor < 0.999999),
      RenderEvent(
        id: "mutual", kind: "mutual-event", label: "Mutual event active",
        active: visibility.mutualFraction > 1e-4),
      RenderEvent(
        id: "timing-correction", kind: "timing", label: "Timing diagnostics available",
        active: timingAvailable),
      RenderEvent(
        id: "conjunction", kind: "conjunction", label: "Conjunction",
        active: conjunctionActive(state)),
      RenderEvent(
        id: "secondary-eclipse", kind: "secondary-eclipse", label: "Secondary eclipse active",
        active: visibility.secondaryEclipseFraction > 1e-4),
    ]
    let period = scenario.planet.orbit.periodSeconds
    let phase = Self.orbitalPhase(elapsed: elapsed, period: period)
    return EducationStep(
      timeSeconds: timeSeconds, skyPoints: points, flux: total,
      fluxComponents: .init(
        total: total, transitFactor: transitFactor, stellarPreTransit: stellar.preTransit,
        planetPhase: parts.planetPhase, moonPhase: parts.moonPhase),
      timing: solvedTiming.signal, transitTiming: diagnostics,
      renderSignals: .init(
        phase: phase, dayNightFraction: 0.5 * (1 + cos(2 * .pi * phase)),
        occultedFraction: 1 - transitFactor, events: events), warnings: [],
      observables: observables(state, patches: parts.patches))
  }

  /// Wraps elapsed time into an orbital phase in [0, 1); a tiny negative remainder rounds to 1.
  static func orbitalPhase(elapsed: Double, period: Double) -> Double {
    let remainder = (elapsed / period).truncatingRemainder(dividingBy: 1)
    let wrapped = remainder < 0 ? remainder + 1 : remainder
    return wrapped < 1 ? wrapped : 0
  }

  /// Evaluates independent snapshots for each absolute SI time in seconds.
  public mutating func sample(times: [Double]) throws -> [EducationStep] {
    try times.map { try step(at: $0) }
  }

  /// Evaluates barycentric star positions and normalized luminous-disk overlap for a detached binary.
  private func binaryStep(_ binary: DetachedBinary, elapsed: Double, at timeSeconds: Double)
    -> EducationStep
  {
    let primaryMass = binary.primary.star.massKilograms
    let secondaryMass = binary.secondary.star.massKilograms
    let totalMass = primaryMass + secondaryMass
    let (primary, secondary) = Self.binaryPositions(binary, elapsed: elapsed)
    let relativeVelocity = binary.relativeOrbit.velocity(at: elapsed)
    // As the Browser `planetBody`, the companion star takes the planet's place in the observables.
    let observables = StepObservables(
      rvStar: Self.radialVelocity(
        relativeVelocity * (totalMass > 0 ? -secondaryMass / totalMass : 0)),
      rvPlanet: Self.radialVelocity(
        relativeVelocity * (totalMass > 0 ? primaryMass / totalMass : 1)),
      astrometricOffsetStar: SkyOffset(x: primary.x, y: primary.y))
    let (baseline, normalized) = binaryFlux(binary, primary: primary, secondary: secondary)
    let phase = Self.orbitalPhase(elapsed: elapsed, period: binary.relativeOrbit.periodSeconds)
    return EducationStep(
      timeSeconds: timeSeconds,
      skyPoints: [
        .init(body: binary.primary.identifier, position: primary),
        .init(body: binary.secondary.identifier, position: secondary),
      ], flux: normalized,
      fluxComponents: .init(
        total: normalized, transitFactor: normalized, stellarPreTransit: baseline, planetPhase: 0,
        moonPhase: 0),
      timing: .unavailable,
      renderSignals: .init(
        phase: phase, dayNightFraction: 0, occultedFraction: 1 - normalized,
        events: [
          .init(
            id: "binary-eclipse", kind: "binary-eclipse", label: "Binary eclipse active",
            active: normalized < 0.999999)
        ]),
      warnings: [], observables: observables)
  }

}
