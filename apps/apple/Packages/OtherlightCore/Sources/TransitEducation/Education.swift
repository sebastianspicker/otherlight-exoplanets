// Provides curated scenarios, compatible decoding, and lesson-evaluation models for education UI.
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
  public static let `default` = EducationScenarioV4(
    identifier: "default", star: star, planet: planet, moon: moon, planetPhase: planetPhase,
    moonPhase: moonPhase)
  public static let keplerPlanetOnly = EducationScenarioV4(
    identifier: "kepler-planet-only", star: star, planet: planet)
  public static let limbDarkeningVariation = EducationScenarioV4(
    identifier: "limb-darkening-variation",
    star: .init(
      radiusMetres: star.radiusMetres, massKilograms: star.massKilograms, limbDarkeningU1: 0.55,
      limbDarkeningU2: 0.15), planet: planet, moon: moon, planetPhase: planetPhase,
    moonPhase: moonPhase)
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
    let primary = BinaryStar(
      identifier: "star-a",
      star: .init(
        radiusMetres: 1.15 * solarRadius, massKilograms: primaryMass, limbDarkeningU1: 0.44,
        limbDarkeningU2: 0.21), luminosityScale: 1)
    // The Browser resolves this from Teff 6450 K and 5450 K in band g.
    let secondary = BinaryStar(
      identifier: "star-b",
      star: .init(
        radiusMetres: 0.82 * solarRadius, massKilograms: secondaryMass, limbDarkeningU1: 0.44,
        limbDarkeningU2: 0.21), luminosityScale: 0.21378944739779632)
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
/// Captures the outcome and explanatory message for one lesson evaluation criterion.
public struct LessonCheck: Codable, Sendable, Hashable {
  public var id: String
  public var passed: Bool
  public var message: String
  /// Creates a check result with a stable criterion identifier and learner-facing message.
  public init(id: String, passed: Bool, message: String) {
    self.id = id
    self.passed = passed
    self.message = message
  }
}
/// Aggregates lesson checks into a portable completion report.
public struct LessonReport: Codable, Sendable, Hashable {
  public var lessonID: String
  public var checks: [LessonCheck]
  /// Reports completion only when every required lesson check passed.
  public var isComplete: Bool { checks.allSatisfy(\.passed) }
  /// Creates the report for one lesson from its evaluated checks.
  public init(lessonID: String, checks: [LessonCheck]) {
    self.lessonID = lessonID
    self.checks = checks
  }
}
/// Adds presentation-independent export for lesson reports.
extension LessonReport {
  /// Renders the report as portable Markdown for sharing outside the native UI.
  public var markdown: String {
    let status = isComplete ? "Complete" : "In progress"
    let lines = checks.map { "- [\($0.passed ? "x" : " ")] \($0.id): \($0.message)" }.joined(
      separator: "\n")
    return
      "# Guided Lab Report\n\n- Lesson: `\(lessonID)`\n- Status: \(status)\n\n## Checks\n\n\(lines)\n"
  }
}
/// Evaluates simulation snapshots against each catalogue lesson's minimal objective.
public enum LessonEvaluator {
  /// Produces the check set for a lesson from the current simulation snapshot and its scenario.
  public static func report(
    for lessonID: String, step: EducationStep, scenario: EducationScenarioV4
  ) -> LessonReport {
    let check: LessonCheck
    switch lessonID {
    case "kepler-geometry":
      check = .init(
        id: "sky-points",
        passed: SimulationEngine.impactParameter(for: scenario).map { $0 < 0.2 } ?? false,
        message: "The planet's impact parameter is below 0.2.")
    case "curve-reading-lab":
      check = .init(
        id: "flux", passed: step.fluxComponents.transitFactor < 1,
        message: "A measurable transit is present.")
    case "exomoon-transit-lab":
      check = .init(
        id: "moon", passed: hasSeparatedMoonTransit(step.transitTiming),
        message: "The moon's transit centre is at least 600 s from the planet's.")
    case "limb-darkening-lab":
      check = .init(
        id: "occultation", passed: step.renderSignals.occultedFraction > 0,
        message: "A transit is crossing the limb-darkened disk.")
    default: check = .init(id: "unknown-lesson", passed: false, message: "Unknown lesson.")
    }
    return .init(lessonID: lessonID, checks: [check])
  }

  /// Requires a moon transit whose centre is at least 600 s away from the planet's, the limit of the
  /// Browser step `exomoon-step-2` that completing this lesson records.
  private static func hasSeparatedMoonTransit(_ timing: TransitTimingDiagnostics) -> Bool {
    guard let moon = timing.moonTransitCenterSec, let planet = timing.planetTransitCenterSec
    else { return false }
    return abs(moon - planet) >= 600
  }
}
