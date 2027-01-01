// Computes relative stellar band flux and detached-binary luminosities.
import Foundation

/// The stellar inputs of one detached-binary component, as the Browser `StellarBandFluxInput`.
public struct StellarBandFluxInput: Sendable, Hashable {
  public var radiusMetres: Double
  public var teffK: Double?
  public var passband: String?
  public var luminosityScale: Double?
  /// Creates the inputs of one star; absent values select the Browser fallbacks.
  public init(
    radiusMetres: Double, teffK: Double? = nil, passband: String? = nil,
    luminosityScale: Double? = nil
  ) {
    self.radiusMetres = radiusMetres
    self.teffK = teffK
    self.passband = passband
    self.luminosityScale = luminosityScale
  }
}

/// The resolved luminosities of a detached binary and how they were obtained.
public struct DetachedBinaryLuminosities: Sendable, Hashable {
  /// Names the source of the two luminosities.
  public enum Source: Sendable, Hashable {
    case physicalBandpass, compatibilityScale
  }
  public var primary: Double
  public var secondary: Double
  public var source: Source
  /// Creates a resolved pair of luminosities.
  public init(primary: Double, secondary: Double, source: Source) {
    self.primary = primary
    self.secondary = secondary
    self.source = source
  }
}

/// Planck band flux of stars, mirroring the Browser `stellarBandFlux.ts`.
public enum StellarBandFlux {
  private static let planck = 6.626_070_15e-34
  private static let lightSpeed = 299_792_458.0
  private static let boltzmann = 1.380_649e-23
  private static let throughput = [0, 0.55, 1, 0.55, 0]
  private static let passbandNanometres: [String: [Double]] = [
    "u": [320, 340, 365, 390, 410],
    "b": [390, 420, 445, 470, 500],
    "g": [400, 440, 477, 515, 550],
    "v": [500, 525, 551, 577, 600],
    "r": [560, 590, 623, 655, 690],
    "i": [690, 725, 763, 800, 840],
    "z": [820, 860, 905, 950, 1000],
  ]

  /// Mirrors `resolveDetachedBinaryLuminosities`: with a physical band flux for both stars the
  /// primary is 1 and the secondary is their ratio; otherwise both keep their finite non-negative
  /// luminosity scale, with 1 and the given fallback for an absent one.
  ///
  /// A star without its own passband takes `fallbackPassband`, and without either band v.
  public static func detachedBinaryLuminosities(
    primary: StellarBandFluxInput, secondary: StellarBandFluxInput,
    fallbackPassband: String? = nil, secondaryFallbackLuminosityScale: Double
  ) -> DetachedBinaryLuminosities {
    if let first = relativeBandFlux(primary, passband: primary.passband ?? fallbackPassband),
      let second = relativeBandFlux(secondary, passband: secondary.passband ?? fallbackPassband)
    {
      return .init(primary: 1, secondary: second / first, source: .physicalBandpass)
    }
    return .init(
      primary: finiteNonNegative(primary.luminosityScale) ?? 1,
      secondary: finiteNonNegative(secondary.luminosityScale)
        ?? max(0, secondaryFallbackLuminosityScale),
      source: .compatibilityScale)
  }

  /// Returns the squared radius times the throughput-weighted mean Planck radiance, or nil without
  /// a positive radius and temperature or for an unsupported passband.
  private static func relativeBandFlux(_ star: StellarBandFluxInput, passband: String?) -> Double? {
    let radius = star.radiusMetres
    guard radius.isFinite, radius > 0, let teff = star.teffK, teff.isFinite, teff > 0,
      let wavelengths = wavelengths(of: passband)
    else { return nil }
    var weighted = 0.0
    var width = 0.0
    for index in 1..<wavelengths.count {
      let left = wavelengths[index - 1] * 1e-9
      let right = wavelengths[index] * 1e-9
      let delta = right - left
      let leftValue = throughput[index - 1] * planckRadiance(left, teffK: teff)
      let rightValue = throughput[index] * planckRadiance(right, teffK: teff)
      weighted += 0.5 * (leftValue + rightValue) * delta
      width += 0.5 * (throughput[index - 1] + throughput[index]) * delta
    }
    guard weighted > 0, width > 0 else { return nil }
    let radiance = weighted / width
    let flux = radius * radius * radiance
    return radiance > 0 && flux > 0 ? flux : nil
  }

  /// Returns the sample wavelengths of a passband; an absent or blank name selects band v.
  private static func wavelengths(of passband: String?) -> [Double]? {
    let name = passband?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
    return passbandNanometres[name.isEmpty ? "v" : name]
  }

  /// Evaluates Planck's spectral radiance with the Browser's exponent ceiling.
  private static func planckRadiance(_ lambda: Double, teffK: Double) -> Double {
    let exponent = (planck * lightSpeed) / (lambda * boltzmann * teffK)
    let denominator = expm1(min(exponent, 700))
    guard denominator > 0 else { return 0 }
    return (2 * planck * lightSpeed * lightSpeed) / (pow(lambda, 5) * denominator)
  }

  /// Returns a finite non-negative value unchanged, else nil.
  private static func finiteNonNegative(_ value: Double?) -> Double? {
    value.flatMap { $0.isFinite && $0 >= 0 ? $0 : nil }
  }
}
