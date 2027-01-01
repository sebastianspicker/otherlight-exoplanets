// Provides curated scenarios and the lesson catalogue for education UI.
import Foundation
import TransitCore

/// Supplies bounded scenarios and learning materials used by the native education experience.
public enum ScenarioCatalog {
  private static let orbit = KeplerOrbit(
    semiMajorAxisMetres: 2.4e9, periodSeconds: 63_569.015297886115,
    inclinationRadians: 1.5603243512829308)
  private static let star = Star(
    radiusMetres: 695_700_000, massKilograms: 1.98847e30, limbDarkeningU1: 0.35,
    limbDarkeningU2: 0.25)
  private static let planet = Planet(
    radiusMetres: 150_000_000, massKilograms: 3.5e28, orbit: orbit)
  private static let moon = Moon(
    radiusMetres: 50_000_000, massKilograms: 5.9722e24,
    orbit: .init(
      semiMajorAxisMetres: 210_000_000, periodSeconds: 12_509.353831060787, inclinationRadians: 0))
  private static let planetPhase = PhaseCurve(
    enabled: true, reflectedAmplitude: 0.006, thermalAmplitude: 0.0003)
  private static let moonPhase = PhaseCurve(
    enabled: true, reflectedAmplitude: 0.002, thermalAmplitude: 0.00015)
  /// As the Browser default preset, one planet without a moon.
  public static let `default` = EducationScenarioV4(
    identifier: "default", star: star, planet: planet, planetPhase: planetPhase)
  public static let keplerPlanetOnly = EducationScenarioV4(
    identifier: "kepler-planet-only", star: star, planet: planet)
  public static let limbDarkeningVariation = EducationScenarioV4(
    identifier: "limb-darkening-variation",
    star: .init(
      radiusMetres: star.radiusMetres, massKilograms: star.massKilograms, limbDarkeningU1: 0.55,
      limbDarkeningU2: 0.15), planet: planet, moon: moon, planetPhase: planetPhase,
    moonPhase: moonPhase)
  /// The Browser `exomoon-lab` preset: a moon that leads its planet by about 110 s on a planet
  /// orbit wide enough to hold it, without phase curves.
  public static let exomoonLab: EducationScenarioV4 = {
    let planetAxis = orbit.semiMajorAxisMetres * 4
    let moonRadius = 6e7
    let moonMass = 1.8e27
    let moonAxis = 4e8
    let moonPeriod = keplerPeriod(moonAxis, totalMass: planet.massKilograms + moonMass)
    let moonEpoch = 0.7 * moonPeriod
    var wide = planet
    wide.orbit = KeplerOrbit(
      semiMajorAxisMetres: planetAxis,
      periodSeconds: keplerPeriod(
        planetAxis, totalMass: star.massKilograms + planet.massKilograms + moonMass),
      inclinationRadians: acos(0.08 * star.radiusMetres / planetAxis))
    return .init(
      identifier: "exomoon-lab", star: star, planet: wide,
      moon: .init(
        radiusMetres: moonRadius, massKilograms: moonMass,
        orbit: .init(
          semiMajorAxisMetres: moonAxis, periodSeconds: moonPeriod, inclinationRadians: 0,
          meanAnomalyAtEpochRadians: -2 * .pi * moonEpoch / moonPeriod)))
  }()
  /// Returns the Kepler period of an orbit with the Browser's `G_SI`.
  public static func keplerPeriod(_ axis: Double, totalMass: Double) -> Double {
    2 * Double.pi * sqrt(pow(axis, 3) / (6.6743e-11 * totalMass))
  }
  /// Provides the portable two-star V4 teaching scenario used by the detached-binary lab.
  public static let detachedBinaryLab: EducationScenarioV4 = {
    let solarRadius = 6.957e8
    let solarMass = 1.98847e30
    let primaryMass = 1.35 * solarMass
    let secondaryMass = 0.95 * solarMass
    let semiMajorAxis = 0.12 * 1.495978707e11
    let period =
      2 * Double.pi
      * sqrt(
        pow(semiMajorAxis, 3) / (6.67430e-11 * (primaryMass + secondaryMass)))
    let eclipsePhase = 186_278.4 / (9.6 * 86_400)
    let relativeOrbit = KeplerOrbit(
      semiMajorAxisMetres: semiMajorAxis, periodSeconds: period, eccentricity: 0.07,
      inclinationRadians: 88.8 * Double.pi / 180,
      meanAnomalyAtEpochRadians: 2 * Double.pi * eclipsePhase)
    // As the Browser lab, the band g flux of 6450 K and 5450 K stars sets the luminosity ratio.
    let luminosities = StellarBandFlux.detachedBinaryLuminosities(
      primary: .init(radiusMetres: 1.15 * solarRadius, teffK: 6450, passband: "g"),
      secondary: .init(radiusMetres: 0.82 * solarRadius, teffK: 5450, passband: "g"),
      secondaryFallbackLuminosityScale: 0.3)
    let primary = BinaryStar(
      identifier: "star-a",
      star: .init(
        radiusMetres: 1.15 * solarRadius, massKilograms: primaryMass, limbDarkeningU1: 0.44,
        limbDarkeningU2: 0.21), luminosityScale: luminosities.primary)
    let secondary = BinaryStar(
      identifier: "star-b",
      star: .init(
        radiusMetres: 0.82 * solarRadius, massKilograms: secondaryMass, limbDarkeningU1: 0.44,
        limbDarkeningU2: 0.21), luminosityScale: luminosities.secondary)
    return .init(
      identifier: "detached-binary-lab", star: primary.star,
      planet: .init(radiusMetres: 1, orbit: relativeOrbit), gridResolution: 280,
      mode: .detachedBinaryLab,
      detachedBinary: .init(
        primary: primary, secondary: secondary, relativeOrbit: relativeOrbit),
      binaryLab: .default)
  }()
}

/// Describes one catalogued lesson so UI and reports share stable learning metadata.
public struct LessonDefinition: Codable, Sendable, Hashable {
  public var id: String
  public var title: String
  public var objective: String
  /// Creates the lesson record from its stable identifier and learner-facing copy.
  public init(id: String, title: String, objective: String) {
    self.id = id
    self.title = title
    self.objective = objective
  }
}
/// Provides the fixed lesson sequence used to align navigation and evaluation.
public enum LessonCatalog {
  public static let lessons: [LessonDefinition] = [
    .init(
      id: "kepler-geometry", title: "Kepler geometry",
      objective: "Relate orbit position to the sky plane."),
    .init(
      id: "curve-reading-lab", title: "Curve reading",
      objective: "Connect occultation area to flux."),
    .init(
      id: "exomoon-transit-lab", title: "Exomoon transit", objective: "Inspect the moon geometry."),
    .init(
      id: "limb-darkening-lab", title: "Limb darkening",
      objective: "Compare centre and limb transit depth."),
  ]

  /// Maps each lesson id to its Browser step ids (source: apps/browser/src/domain/education/lessonsPresetCatalog.ts).
  public static let browserStepIDs: [String: [String]] = [
    "kepler-geometry": ["kepler-step-1", "kepler-step-2"],
    "curve-reading-lab": ["curve-reading-step-1"],
    "exomoon-transit-lab": ["exomoon-step-1", "exomoon-step-2"],
    "limb-darkening-lab": ["ld-step-1", "ld-step-2"],
  ]
}
