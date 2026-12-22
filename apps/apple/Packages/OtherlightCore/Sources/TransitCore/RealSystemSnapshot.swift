// Converts the bundled Browser-owned real-system snapshot into native SI scenarios.
import Foundation

/// Mirrors a compact real-system catalogue snapshot before its values are converted to SI units.
public struct RealSystemSnapshotDTO: Codable, Sendable, Hashable {
  /// Mirrors one real-system catalogue entry and its source units.
  public struct SystemDTO: Codable, Sendable, Hashable {
    public let id: String
    public let label: String
    public let starRadiusSolar: Double
    public let semiMajorAxisAu: Double
    public let periodDays: Double
    public let planetRadiusJupiter: Double?
    public let planetRadiusEarth: Double?
    public let starMassSolar: Double?
    public let planetMassJupiter: Double?
    public let planetMassEarth: Double?
    public let eccentricity: Double?
    public let inclinationDeg: Double?
  }
  public let systems: [SystemDTO]
}

/// Reports a catalogue row that cannot be converted to a scenario.
public enum RealSystemSnapshotError: Error, Sendable, Equatable {
  /// The row has neither a Jupiter nor an Earth planet radius.
  case missingPlanetRadius(String)
}

/// Converts real-system catalogue units into a native education scenario.
public enum RealSystemSnapshotImport {
  /// Reports whether `scenario(from:)` replaces the listed inclination, which would miss the star.
  public static func isShownEdgeOn(_ system: RealSystemSnapshotDTO.SystemDTO) -> Bool {
    guard let listed = system.inclinationDeg, listed != 90,
      let orbit = try? scenario(from: system).planet.orbit
    else { return false }
    return orbit.inclinationRadians == .pi / 2
  }

  /// Converts catalog-scale solar, AU, day, and Jupiter-radius values to the engine's SI scenario.
  public static func scenario(from system: RealSystemSnapshotDTO.SystemDTO) throws
    -> EducationScenarioV4
  {
    let solarRadius = 6.957e8
    let solarMass = 1.98847e30
    let au = 1.495978707e11
    // Equal to the Browser G_SI and ScienceLimits.gravitationalConstant, which TransitCore cannot import.
    let gravitationalConstant = 6.67430e-11
    // NASA archive pl_radj / pl_rade use IAU nominal equatorial radii; keep equal to the Browser units.
    let jupiterRadius = 7.1492e7
    let earthRadius = 6.3781e6
    let planetRadius: Double
    if let jupiter = system.planetRadiusJupiter {
      planetRadius = jupiter * jupiterRadius
    } else if let earth = system.planetRadiusEarth {
      planetRadius = earth * earthRadius
    } else {
      throw RealSystemSnapshotError.missingPlanetRadius(system.id)
    }
    // Mirrors normalizedEccentricity / normalizedInclinationRad in the Browser catalog.
    let eccentricity =
      system.eccentricity.flatMap { $0.isFinite ? min(max($0, 0), 0.999) : nil } ?? 0
    let inclinationDeg =
      system.inclinationDeg.flatMap { $0.isFinite ? min(max($0, 0), 180) : nil } ?? 90
    // Mirrors planetMassKg in the Browser catalog: Jupiter masses first, then Earth masses.
    let planetMass =
      [
        system.planetMassJupiter.map { $0 * 1.89813e27 },
        system.planetMassEarth.map { $0 * 5.9722e24 },
      ]
      .compactMap { $0 }.first { $0.isFinite && $0 > 0 } ?? 0
    let periodSeconds = system.periodDays * 86_400
    // Mirrors keplerSemiMajorAxis in the Browser catalog: archive a and P disagree by up to ~11% and
    // Scientific authoring allows 1e-4, so keep the measured period and derive a from the masses.
    let semiMajorAxis =
      system.starMassSolar.flatMap { $0.isFinite && $0 > 0 ? $0 : nil }.map {
        cbrt(
          gravitationalConstant * ($0 * solarMass + planetMass) * periodSeconds
            * periodSeconds / (4 * Double.pi * Double.pi))
      } ?? system.semiMajorAxisAu * au
    let starRadius = system.starRadiusSolar * solarRadius
    // The catalogue lists transiting planets only, but a few inclinations come from another paper
    // than the radii and would miss the star; such a system is shown edge-on.
    var orbit = KeplerOrbit(
      semiMajorAxisMetres: semiMajorAxis, periodSeconds: periodSeconds,
      eccentricity: eccentricity, inclinationRadians: inclinationDeg * .pi / 180)
    // The impact parameter at transit uses the star-planet distance there, not the semi-major axis.
    let transitDistance =
      semiMajorAxis * (1 - eccentricity * eccentricity)
      / (1 + eccentricity * sin(orbit.argumentOfPeriapsisRadians))
    if transitDistance / starRadius * abs(cos(orbit.inclinationRadians))
      >= 1 + planetRadius / starRadius
    {
      orbit.inclinationRadians = .pi / 2
    }
    return EducationScenarioV4(
      identifier: system.id,
      star: .init(
        radiusMetres: starRadius,
        massKilograms: (system.starMassSolar ?? 1) * solarMass, limbDarkeningU1: 0.35,
        limbDarkeningU2: 0.25),
      planet: .init(
        radiusMetres: planetRadius, massKilograms: planetMass,
        orbit: orbit))
  }
}
