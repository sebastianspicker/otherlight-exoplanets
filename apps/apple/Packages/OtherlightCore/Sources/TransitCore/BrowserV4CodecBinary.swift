// Converts the detached-binary branch of the Browser V4 envelope to and from native models.
import Foundation

/// Reads the detached-binary lab's stars, orbit, and learner gates.
extension BrowserV4Import {
  /// Converts the detached-binary V4 branch without allowing general-lab defaults to leak in.
  ///
  /// Absent masses stay zero (the Browser then keeps the other star fixed, or the primary without
  /// any mass), the luminosities follow `luminosities(_:_:dto:)`, and an absent `binaryLab` uses
  /// the default gates.
  static func detachedBinaryScenario(
    _ dto: BrowserV4ScenarioDTO, identifier: String, star: BrowserV4ScenarioDTO.StarDTO,
    limb: (u1: Double, u2: Double, present: Bool)
  ) throws -> EducationScenarioV4 {
    guard let secondary = dto.bodies.stars.dropFirst().first,
      let binaryOrbit = dto.orbits?.binary
    else {
      throw ValidationError([.nonPositive(field: "bodies.stars/orbits.binary")])
    }
    let binaryLab = dto.binaryLab.map {
      BinaryLabConfiguration(
        enabled: $0.enabled, hideSkyUntilReveal: $0.hideSkyUntilReveal,
        requireHypothesis: $0.requireHypothesis,
        lockParamsUntilHypothesis: $0.lockParamsUntilHypothesis)
    }
    let luminosity = luminosities(star, secondary, dto: dto)
    let primary = BinaryStar(
      identifier: star.id,
      star: Star(
        radiusMetres: star.r, massKilograms: star.m ?? 0, limbDarkeningU1: limb.u1,
        limbDarkeningU2: limb.u2, limbDarkeningLawPresent: limb.present),
      luminosityScale: luminosity.primary)
    let companion = BinaryStar(
      identifier: secondary.id,
      star: Star(
        radiusMetres: secondary.r, massKilograms: secondary.m ?? 0,
        limbDarkeningU1: limb.u1, limbDarkeningU2: limb.u2, limbDarkeningLawPresent: limb.present),
      luminosityScale: luminosity.secondary)
    let scenario = EducationScenarioV4(
      identifier: identifier, star: primary.star,
      planet: Planet(radiusMetres: 1, orbit: orbit(binaryOrbit)),
      gridResolution: dto.photometry?.gridRes, mode: .detachedBinaryLab,
      detachedBinary: DetachedBinary(
        primary: primary, secondary: companion, relativeOrbit: orbit(binaryOrbit)),
      binaryLab: binaryLab ?? .default, nonSphericalFlux: nonSphericalFlux(dto),
      browserPhotometryPassthrough: passthrough(
        dto.photometry, limb: limb, starPassband: star.passband,
        companionPassband: secondary.passband, primaryStellar: stellarParameters(star),
        companionStellar: stellarParameters(secondary)))
    return try validated(scenario)
  }

  /// Resolves the two luminosities as the Browser's interactive binary lab does: physical band
  /// flux where both stars allow it, with the limb-darkening `bandpass` for a star without a
  /// passband, else the authored scales with the fallbacks 1 and 0.3.
  static func luminosities(
    _ primary: BrowserV4ScenarioDTO.StarDTO, _ secondary: BrowserV4ScenarioDTO.StarDTO,
    dto: BrowserV4ScenarioDTO
  ) -> DetachedBinaryLuminosities {
    /// Reads one star's band-flux inputs.
    func input(_ star: BrowserV4ScenarioDTO.StarDTO) -> StellarBandFluxInput {
      .init(
        radiusMetres: star.r, teffK: star.teffK, passband: star.passband,
        luminosityScale: star.luminosityScale)
    }
    return StellarBandFlux.detachedBinaryLuminosities(
      primary: input(primary), secondary: input(secondary),
      fallbackPassband: dto.photometry?.limbDarkeningModel?.bandpass,
      secondaryFallbackLuminosityScale: 0.3)
  }

  /// Keeps a star's physical parameters for the re-export.
  static func stellarParameters(_ star: BrowserV4ScenarioDTO.StarDTO) -> StellarParameters? {
    .init(teffK: star.teffK, loggCgs: star.loggCgs, metallicityDex: star.metallicityDex)
  }
}

/// Writes the detached-binary lab's stars, orbit, and learner gates.
extension BrowserV4Export {
  /// Encodes a detached binary without manufacturing general-lab planets or moons.
  static func detachedBinaryDTO(
    _ binary: DetachedBinary, scenario: EducationScenarioV4, lessonID: String?,
    runtime: EducationRuntimeConfiguration
  ) -> BrowserV4ScenarioDTO {
    let passthrough = scenario.browserPhotometryPassthrough
    return BrowserV4ScenarioDTO(
      version: "4", mode: EducationScenarioMode.detachedBinaryLab.rawValue,
      runtime: runtimeDTO(runtime), observer: .init(dir: .init(x: 0, y: 0, z: 1)),
      bodies: .init(
        stars: [
          .init(
            id: binary.primary.identifier, r: binary.primary.star.radiusMetres,
            m: binary.primary.star.massKilograms, luminosityScale: binary.primary.luminosityScale,
            teffK: passthrough?.primaryStellar?.teffK,
            loggCgs: passthrough?.primaryStellar?.loggCgs,
            metallicityDex: passthrough?.primaryStellar?.metallicityDex,
            passband: passthrough?.primaryPassband),
          .init(
            id: binary.secondary.identifier, r: binary.secondary.star.radiusMetres,
            m: binary.secondary.star.massKilograms,
            luminosityScale: binary.secondary.luminosityScale,
            teffK: passthrough?.companionStellar?.teffK,
            loggCgs: passthrough?.companionStellar?.loggCgs,
            metallicityDex: passthrough?.companionStellar?.metallicityDex,
            passband: passthrough?.companionPassband),
        ], planets: [], moons: []),
      orbits: .init(binary: orbit(binary.relativeOrbit), hierarchy: []),
      photometry: .init(
        gridRes: scenario.gridResolution,
        limbDarkeningModel: limbDarkeningModel(scenario), phaseCurve: nil,
        moonPhaseCurve: nil, cadenceSec: passthrough?.cadenceSec,
        nSubsamples: passthrough?.nSubsamples,
        baselineFlux: passthrough?.baselineFlux),
      didactics: .init(activeLessonId: lessonID),
      binaryLab: .init(
        enabled: scenario.binaryLab?.enabled ?? true,
        hideSkyUntilReveal: scenario.binaryLab?.hideSkyUntilReveal ?? true,
        requireHypothesis: scenario.binaryLab?.requireHypothesis ?? true,
        lockParamsUntilHypothesis: scenario.binaryLab?.lockParamsUntilHypothesis ?? true),
      dynamics: dynamics(scenario))
  }
}
