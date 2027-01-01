// Derives the numbers the lesson rules read, mirroring the Browser engineNumericSignals.ts.
import TransitCore

/// The signals of one snapshot, computed on demand; NaN marks an undefined one.
struct LessonSignals {
  let step: EducationStep
  let scenario: EducationScenarioV4

  /// The planet's closest approach in stellar radii (the companion's in a binary).
  var bPlanet: Double { SimulationEngine.impactParameter(for: scenario) ?? .nan }

  /// The moon's closest approach in the planet cycle of this snapshot.
  var bMoon: Double {
    SimulationEngine.moonImpactParameter(for: scenario, nearSeconds: step.timeSeconds) ?? .nan
  }

  /// `R_p / R*`, or `R_B / R_A` in a binary, with the authored radius of an oblate body.
  var radiusRatio: Double {
    if let binary = scenario.detachedBinary {
      return binary.secondary.star.radiusMetres / binary.primary.star.radiusMetres
    }
    let planet = scenario.planet
    return (planet.shape?.equatorialRadiusMetres ?? planet.radiusMetres)
      / scenario.star.radiusMetres
  }

  /// `R_m / R*`.
  private var moonRadiusRatio: Double {
    guard let moon = scenario.moon else { return .nan }
    return (moon.shape?.equatorialRadiusMetres ?? moon.radiusMetres) / scenario.star.radiusMetres
  }

  /// The planet overlaps the star for `b` below this.
  var transitContactLimit: Double { 1 + radiusRatio }

  /// The moon overlaps the star for `b` below this.
  var moonContactLimit: Double { 1 + moonRadiusRatio }

  /// The fraction of the star's light blocked now.
  var depthObserved: Double { max(0, 1 - step.fluxComponents.transitFactor) }

  /// `(R_p / R*)^2`, plus the moon's share while it is in transit; undefined for a binary.
  var depthApprox: Double {
    guard scenario.detachedBinary == nil else { return .nan }
    let moon = moonRadiusRatio
    return radiusRatio * radiusRatio + (moonInTransit && moon > 0 ? moon * moon : 0)
  }

  /// `1 - I(limb) / I(centre)` of the primary star's law; 0 for a uniform disk.
  var limbDarkeningStrength: Double {
    let star = primaryStar
    guard star.limbDarkeningLawPresent else { return 0 }
    return 1
      - QuadraticLimbDarkening.intensity(
        mu: 0, u1: star.limbDarkeningU1, u2: star.limbDarkeningU2)
  }

  /// The roundness of the transit bottom that limb darkening causes.
  var transitCurvatureRatio: Double {
    let star = primaryStar
    let law = star.limbDarkeningLawPresent
    return QuadraticLimbDarkening.transitCurvatureRatio(
      u1: law ? star.limbDarkeningU1 : 0, u2: law ? star.limbDarkeningU2 : 0,
      impactParameter: bPlanet, radiusRatio: radiusRatio) ?? .nan
  }

  /// Moon minus planet transit centre, defined only while the moon is in transit.
  var moonLeadLagSec: Double {
    guard moonInTransit, let moon = step.transitTiming.moonTransitCenterSec,
      let planet = step.transitTiming.planetTransitCenterSec
    else { return .nan }
    return moon - planet
  }

  /// Reports whether the snapshot lies between the moon's contacts.
  private var moonInTransit: Bool {
    guard let ingress = step.transitTiming.moonIngressSec,
      let egress = step.transitTiming.moonEgressSec
    else { return false }
    return step.timeSeconds >= ingress && step.timeSeconds <= egress
  }

  /// The occulted star.
  private var primaryStar: Star { scenario.detachedBinary?.primary.star ?? scenario.star }
}
