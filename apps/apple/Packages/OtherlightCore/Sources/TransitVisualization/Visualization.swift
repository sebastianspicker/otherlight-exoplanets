// Maps core simulation outputs to scene, plot, and accessible presentation snapshots.
import Foundation
import TransitCore

/// Adapts one simulation step into the scene data needed by renderers.
public struct SceneSnapshot: Codable, Sendable, Hashable {
  public let timeSeconds: Double
  public let skyPoints: [SkyPoint]
  public let flux: Double
  /// Creates the scene snapshot while retaining only the renderer-relevant fields.
  public init(step: EducationStep) {
    timeSeconds = step.timeSeconds
    skyPoints = step.skyPoints
    flux = step.flux
  }
}
/// Represents one time-flux sample in a light-curve plot.
public struct PlotPoint: Codable, Sendable, Hashable {
  public let timeSeconds: Double
  public let flux: Double
  /// Creates a plot point from SI time and normalized flux.
  public init(timeSeconds: Double, flux: Double) {
    self.timeSeconds = timeSeconds
    self.flux = flux
  }
}
/// Collects light-curve points derived from a sequence of simulation steps.
public struct PlotSnapshot: Codable, Sendable, Hashable {
  public let points: [PlotPoint]
  /// Wraps points sampled without full steps, such as from `SimulationEngine.flux(at:)`.
  public init(points: [PlotPoint]) { self.points = points }
  /// Converts steps into the compact data series needed by plot renderers.
  public init(steps: [EducationStep]) {
    points = steps.map { .init(timeSeconds: $0.timeSeconds, flux: $0.flux) }
  }
}
/// Collects observed-minus-calculated timing signals for an O-C visualization.
public struct OCSnapshot: Codable, Sendable, Hashable {
  public let timings: [TransitTimingSignal]
  /// Extracts one valid solved timing signal per transit index without recomputing the simulation.
  public init(steps: [EducationStep]) {
    var seen = Set<Int>()
    timings = steps.compactMap { step in
      let timing = step.timing
      guard timing.isValid,
        let transitNumber = timing.transitNumber,
        timing.ephemerisEpochSeconds?.isFinite == true,
        timing.ephemerisPeriodSeconds?.isFinite == true, (timing.ephemerisPeriodSeconds ?? 0) > 0,
        timing.calculatedSeconds?.isFinite == true,
        timing.observedMinusCalculatedSeconds?.isFinite == true,
        seen.insert(transitNumber).inserted
      else { return nil }
      return timing
    }
  }
}
/// Produces concise text alternatives for scene and plot snapshots.
public enum AccessibleSummary {
  /// Summarizes visible bodies and flux so a scene remains understandable without graphics.
  public static func scene(_ snapshot: SceneSnapshot) -> String {
    let bodies = snapshot.skyPoints.map(\.body).joined(separator: ", ")
    return
      "Time \(String(format: "%.0f", snapshot.timeSeconds)) seconds. Bodies: \(bodies). Flux \(String(format: "%.6f", snapshot.flux))."
  }
  /// Summarizes the light curve's samples, time span and depth for assistive technologies.
  public static func plot(_ snapshot: PlotSnapshot) -> String {
    let count = "Light curve with \(snapshot.points.count) samples"
    let times = snapshot.points.map(\.timeSeconds)
    let fluxes = snapshot.points.map(\.flux)
    guard let start = times.min(), let end = times.max(), let low = fluxes.min(),
      let high = fluxes.max(), high > 0
    else { return "\(count)." }
    return count
      + String(
        format: " from %.0f to %.0f seconds, depth %.2f per cent.", start, end,
        (high - low) / high * 100)
  }
}
