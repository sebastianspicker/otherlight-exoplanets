// Computes the light curve of model B, which is model A with another planet radius.
import Foundation
import TransitCore
import TransitVisualization

/// Builds the scenario of model B from that of model A.
extension EducationScenarioV4 {
  /// Returns the scenario with another planet radius. As for an applied edit, the model scales an
  /// authored oblate shape with its radius.
  func withPlanetRadius(metres: Double) -> EducationScenarioV4 {
    var other = self
    other.planet.radiusMetres = metres
    return other
  }
}

/// Identifies a curve of model B by the series it is compared with and its radius.
struct ComparisonKey: Sendable, Hashable {
  let series: SeriesKey
  let radiusMetres: Double
}

/// The curve of model B at the times of series A, or why it could not be computed.
struct ComparisonCurve: Sendable, Equatable {
  let key: ComparisonKey
  let points: [PlotPoint]
  /// Covers both curves, and stays while only the time changes.
  let domain: LightCurveDomain
  let failure: String?

  /// The planet radius of model B.
  var radiusMetres: Double { key.radiusMetres }

  /// Samples model B by the runtime mode of series A; a failure leaves series A untouched.
  init(key: ComparisonKey, series: SeriesSnapshot) {
    self.key = key
    do {
      let points = try Self.sample(key: key, times: series.plot.points.map(\.timeSeconds))
      self.points = points
      domain = LightCurveDomain(plot: .init(points: series.plot.points + points))
      failure = nil
    } catch {
      points = []
      domain = series.lightCurveDomain
      failure = error.localizedDescription
    }
  }

  /// Evaluates the flux with the engine of series A's mode, so the two curves never mix modes.
  private static func sample(key: ComparisonKey, times: [Double]) throws -> [PlotPoint] {
    let scenario = key.series.scenario.withPlanetRadius(metres: key.radiusMetres)
    switch key.series.runtimeMode {
    case .interactive:
      var engine = try SimulationEngine(scenario: scenario)
      return try times.map { .init(timeSeconds: $0, flux: try engine.flux(at: $0)) }
    case .reference:
      var engine = try ReferenceSimulationEngine(
        scenario: scenario,
        configuration: .init(mode: .reference, referenceSubsteps: key.series.referenceSubsteps))
      return PlotSnapshot(steps: try engine.sample(times: times)).points
    }
  }
}
