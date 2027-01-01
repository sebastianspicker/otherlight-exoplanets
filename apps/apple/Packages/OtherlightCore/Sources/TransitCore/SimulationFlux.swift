// Composes the flux of one instant from the occulted stellar disk and the bodies' phase terms.
import Foundation

/// Flux evaluation shared by the full step and the flux-only series sample.
extension SimulationEngine {
  /// The kinematics, evolved patches, and flux terms of one general-lab instant.
  struct FluxParts {
    var state: SystemKinematics
    var patches: [BrightnessPatch]
    var stellar: (preTransit: Double, transitFactor: Double)
    var visibility: VisibilityFractions
    var planetPhase: Double
    var moonPhase: Double
    var total: Double { stellar.preTransit * stellar.transitFactor + planetPhase + moonPhase }
  }

  /// Returns the flux of `step(at:)` at an absolute SI time in seconds without solving any
  /// transit timing, for curve series.
  public mutating func flux(at timeSeconds: Double) throws -> Double {
    guard timeSeconds.isFinite else { throw ValidationError([.nonFinite(field: "timeSeconds")]) }
    guard let binary = scenario.detachedBinary else { return fluxParts(at: timeSeconds).total }
    let positions = Self.binaryPositions(binary, elapsed: timeSeconds - scenario.epochSeconds)
    return binaryFlux(binary, primary: positions.primary, secondary: positions.secondary)
      .normalized
  }

  /// Evaluates the general-lab flux terms at an absolute time.
  mutating func fluxParts(at timeSeconds: Double) -> FluxParts {
    let state = Self.kinematics(of: scenario, elapsed: timeSeconds - scenario.epochSeconds)
    let relativePlanet = state.planet - state.star
    var occluders = [
      Occulter.body(
        at: relativePlanet, radius: scenario.planet.radiusMetres, shape: scenario.planet.shape,
        nonSphericalFlux: scenario.nonSphericalFlux)
    ]
    let relativeMoon = state.moon.map { $0 - state.star }
    if let relativeMoon, let moon = scenario.moon {
      occluders.append(
        .body(
          at: relativeMoon, radius: moon.radiusMetres, shape: moon.shape,
          nonSphericalFlux: scenario.nonSphericalFlux))
    }

    // Patches evolve with absolute observer time, as the Browser's `tObsSec`.
    let patches = StellarSurface.evolvedPatches(
      scenario.brightnessPatches, spotEvolution: scenario.spotEvolution,
      starRadius: scenario.star.radiusMetres, atAbsoluteSeconds: timeSeconds)
    let unionFlux = transitVisibility(occluders, patches: patches)
    let stellar = stellarComponents(
      unionFlux: unionFlux, patches: patches,
      variability: stellarSurfaceVariability(state, atAbsoluteSeconds: timeSeconds))
    let visibility = visibilityFractions(state)
    let planetPhase =
      visibility.planet
      * phaseFlux(
        scenario.planetPhase, at: relativePlanet,
        velocity: state.planetVelocity - state.starVelocity,
        bodyRadius: scenario.planet.radiusMetres)
    var moonPhase = 0.0
    if let relativeMoon, let moon = scenario.moon {
      moonPhase =
        visibility.moon
        * phaseFlux(
          scenario.moonPhase, at: relativeMoon,
          velocity: state.moonVelocity.map { $0 - state.starVelocity },
          bodyRadius: moon.radiusMetres)
    }
    return FluxParts(
      state: state, patches: patches, stellar: stellar, visibility: visibility,
      planetPhase: planetPhase, moonPhase: moonPhase)
  }

  /// Places both stars about their barycentre; without any mass the primary stays fixed.
  static func binaryPositions(_ binary: DetachedBinary, elapsed: Double) -> (
    primary: Vector3, secondary: Vector3
  ) {
    let primaryMass = binary.primary.star.massKilograms
    let secondaryMass = binary.secondary.star.massKilograms
    let totalMass = primaryMass + secondaryMass
    let relative = binary.relativeOrbit.position(at: elapsed)
    return (
      relative * (totalMass > 0 ? -secondaryMass / totalMass : 0),
      relative * (totalMass > 0 ? primaryMass / totalMass : 1)
    )
  }

  /// Returns the summed luminosity and the visible fraction of it for two placed stars.
  func binaryFlux(_ binary: DetachedBinary, primary: Vector3, secondary: Vector3) -> (
    baseline: Double, normalized: Double
  ) {
    let primaryVisible = binaryVisibleFlux(
      source: binary.primary, position: primary, foreground: binary.secondary,
      foregroundPosition: secondary)
    let secondaryVisible = binaryVisibleFlux(
      source: binary.secondary, position: secondary, foreground: binary.primary,
      foregroundPosition: primary)
    let baseline = binary.primary.luminosityScale + binary.secondary.luminosityScale
    return (baseline, baseline > 0 ? (primaryVisible + secondaryVisible) / baseline : 1)
  }

  /// Integrates the source disk once, masking it only when the other luminous star is in front.
  private func binaryVisibleFlux(
    source: BinaryStar, position: Vector3, foreground: BinaryStar, foregroundPosition: Vector3
  ) -> Double {
    guard source.luminosityScale > 0 else { return 0 }
    guard foregroundPosition.z > position.z else { return source.luminosityScale }
    if !source.star.limbDarkeningLawPresent {
      let occulter = (
        x: foregroundPosition.x - position.x, y: foregroundPosition.y - position.y,
        radius: foreground.star.radiusMetres
      )
      return source.luminosityScale
        * DiskIntegration.uniformDiskHardOcculterFlux(
          starRadius: source.star.radiusMetres, occulters: [occulter], patches: [],
          gridResolution: scenario.gridResolution)
    }
    let radius = source.star.radiusMetres
    // As the Browser `singleCircleVisibility`, one limb-darkened companion is integrated radially.
    return source.luminosityScale
      * DiskIntegration.limbDarkenedCircleVisibility(
        p: foreground.star.radiusMetres / radius,
        d: hypot(foregroundPosition.x - position.x, foregroundPosition.y - position.y) / radius,
        u1: source.star.limbDarkeningU1, u2: source.star.limbDarkeningU2)
  }

  /// Composes the primary star's pre- and post-transit flux with the spot modulation S(t) and the
  /// additive stellar variability `var`.
  ///
  /// As the Browser `computeStellarComponents`, S multiplies the primary luminosity only with spot
  /// evolution (static patches give S = 1) and `var` is weighted by the primary's visibility:
  /// `pre = S + var`, `after = S · unionFlux + var · unionFlux`, and
  /// `transitFactor = clamp01(after / pre)`, or 1 for a non-positive `pre`.
  private func stellarComponents(
    unionFlux: Double, patches: [BrightnessPatch], variability: Double
  ) -> (preTransit: Double, transitFactor: Double) {
    let spot =
      scenario.spotEvolution == nil
      ? 1
      : StellarSurface.spottedDiskFluxFactor(
        starRadius: scenario.star.radiusMetres, patches: patches,
        u1: scenario.star.limbDarkeningU1, u2: scenario.star.limbDarkeningU2,
        gridResolution: scenario.gridResolution)
    let preTransit = spot + variability
    let afterTransit = spot * unionFlux + variability * unionFlux
    let transitFactor = preTransit > 0 ? min(1, max(0, afterTransit / preTransit)) : 1
    return (preTransit, transitFactor)
  }

  /// Returns the primary star's visible fraction behind the planet and moon silhouettes in front.
  ///
  /// As the Browser `starVisibilityFromOcculters`, occulters that do not reach the disk are dropped
  /// first. A star without a resolved limb-darkening law and only circular occulters then takes the
  /// uniform-disk Cartesian integrator; a law or an oblate ellipse takes the midpoint chord grid.
  private mutating func transitVisibility(_ input: [Occulter], patches: [BrightnessPatch])
    -> Double
  {
    let radius = scenario.star.radiusMetres
    let reaching = input.filter {
      $0.center.z > 0 && hypot($0.center.x, $0.center.y) < radius + $0.reach
    }
    guard !reaching.isEmpty, radius > 0 else { return 1 }
    var circles: [(x: Double, y: Double, radius: Double)] = []
    for occulter in reaching {
      guard case .circle(let center, let radius) = occulter else {
        return limbDarkenedUnionFlux(reaching, patches: patches)
      }
      circles.append((center.x, center.y, radius))
    }
    guard scenario.star.limbDarkeningLawPresent else {
      return DiskIntegration.uniformDiskHardOcculterFlux(
        starRadius: radius, occulters: circles, patches: StellarSurface.prepared(patches),
        gridResolution: scenario.gridResolution)
    }
    // As the Browser: circles that do not overlap each other, without patches, are integrated
    // radially and their losses add up; unions, ellipses and patches take the grid.
    guard patches.isEmpty, DiskIntegration.areMutuallyDisjoint(circles) else {
      return limbDarkenedUnionFlux(reaching, patches: patches)
    }
    let blocked = circles.reduce(0.0) { sum, circle in
      sum + 1
        - DiskIntegration.limbDarkenedCircleVisibility(
          p: circle.radius / radius, d: hypot(circle.x, circle.y) / radius,
          u1: scenario.star.limbDarkeningU1, u2: scenario.star.limbDarkeningU2)
    }
    return min(1, max(0, 1 - blocked))
  }

  /// Samples the stellar disk so overlapping occulters do not double-count blocked flux.
  ///
  /// As the Browser mixed-shape integrator, a cell is blocked when it lies strictly inside any
  /// opaque circle or oblate ellipse; the grid is the same for both shapes. Brightness patches
  /// multiply the limb-darkened intensity and the flux is normalised to the same patched star:
  /// `1 − blocked / total` for circles (`normalizedLimbFlux`) and `(total − blocked) / total` with
  /// an ellipse (`starVisibilityWithShapeOcculters`). Only cells that an occulter can reach are
  /// visited for `blocked`, in grid order, so the sum equals a walk over every cell.
  private mutating func limbDarkenedUnionFlux(
    _ input: [Occulter], patches: [BrightnessPatch]
  ) -> Double {
    let prepared = StellarSurface.prepared(patches)
    let total = unoccultedGridFlux(patches: patches, prepared: prepared)
    // As the Browser `normalizedLimbFlux`, a fully dark patched disk counts as unobscured.
    guard total > 1e-12 else { return 1 }
    let star = scenario.star
    let occulters = input.map(PreparedOcculter.init)
    let bounds = input.map { (x: $0.center.x, y: $0.center.y, reach: $0.reach) }
    var blocked = 0.0
    DiskIntegration.forEachChordRow(
      starRadius: star.radiusMetres,
      resolution: DiskIntegration.resolution(scenario.gridResolution)
    ) { row in
      var next = 0
      for columns in row.columns(within: bounds) {
        for ix in stride(from: max(next, columns.lowerBound), to: columns.upperBound, by: 1) {
          let x = row.x(ix)
          guard occulters.contains(where: { $0.blocks(x: x, y: row.y) }) else { continue }
          blocked +=
            Self.cellIntensity(of: star, x: x, y: row.y, mu: row.mu(x), patches: prepared)
            * row.area
        }
        next = max(next, columns.upperBound)
      }
    }
    let hasEllipse = input.contains {
      if case .ellipse = $0 { return true }
      return false
    }
    return min(1, max(0, hasEllipse ? (total - blocked) / total : 1 - blocked / total))
  }

  /// Returns the patched, limb-darkened flux of the whole grid, kept while the patches do not
  /// change; the star, its law, and the resolution are fixed for an engine.
  private mutating func unoccultedGridFlux(
    patches: [BrightnessPatch], prepared: [StellarSurface.PreparedPatch]
  ) -> Double {
    if let cache = unionTotalCache, cache.patches == patches { return cache.total }
    let star = scenario.star
    var total = 0.0
    DiskIntegration.forEachChordCell(
      starRadius: star.radiusMetres,
      resolution: DiskIntegration.resolution(scenario.gridResolution)
    ) { x, y, mu, area in
      total += Self.cellIntensity(of: star, x: x, y: y, mu: mu, patches: prepared) * area
    }
    unionTotalCache = (patches, total)
    return total
  }

  /// Returns the limb-darkened intensity of one cell under the patches covering it.
  private static func cellIntensity(
    of star: Star, x: Double, y: Double, mu: Double, patches: [StellarSurface.PreparedPatch]
  ) -> Double {
    let intensity = QuadraticLimbDarkening.intensity(
      mu: mu, u1: star.limbDarkeningU1, u2: star.limbDarkeningU2)
    guard !patches.isEmpty else { return intensity }
    return intensity * StellarSurface.patchFactor(x: x, y: y, prepared: patches)
  }
}
