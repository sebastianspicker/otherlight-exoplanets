// Serializes calculation requests and returns generation-tagged presentation snapshots.
import Foundation
import TransitCore
import TransitEducation
import TransitVisualization

/// Complete scenario requests coalesce while one core calculation is in flight.
/// Responses carry their request generation, so `EducationSession` can discard stale work.
actor SimulationRuntime {
  /// Couples an outcome with whether producing it required a new reusable series.
  private struct Computation: Sendable {
    let outcome: CalculationOutcome
    let builtSeries: Bool
    let engine: CachedEngine?
    let builtEngine: Bool
    var builtComparison = false
  }

  /// Keeps an engine with its warm timing caches across frames of the same scenario and mode.
  private struct CachedEngine: Sendable {
    let scenario: EducationScenarioV4
    let runtimeMode: NativeRuntimeMode
    let referenceSubsteps: Int
    var engine: SelectedEngine

    /// Reports whether this engine was built for exactly the request's inputs.
    func matches(_ request: CalculationRequest) -> Bool {
      scenario == request.seriesKey.scenario && runtimeMode == request.runtimeMode
        && referenceSubsteps == request.referenceSubsteps
    }
  }

  private var pending: CalculationRequest?
  private var isCalculating = false
  private var isPaused = false
  private var latestActivityRevision = 0
  private var latestSubmittedGeneration = Int.min
  private var cachedSeries: SeriesSnapshot?
  private var cachedEngine: CachedEngine?
  private var cachedComparison: ComparisonCurve?
  private var runtimeMetrics = SimulationRuntimeMetrics()

  /// Keeps one mode-specific engine alive for a calculation without constructing the other mode.
  private enum SelectedEngine: Sendable {
    case interactive(SimulationEngine)
    case reference(ReferenceSimulationEngine)

    /// Creates only the engine selected by the request while retaining its configuration.
    init(
      scenario: EducationScenarioV4, mode: NativeRuntimeMode, referenceSubsteps: Int
    ) throws {
      switch mode {
      case .interactive:
        self = .interactive(try SimulationEngine(scenario: scenario))
      case .reference:
        self = .reference(
          try ReferenceSimulationEngine(
            scenario: scenario,
            configuration: .init(mode: .reference, referenceSubsteps: referenceSubsteps)))
      }
    }

    /// Evaluates one snapshot with the request's selected Education semantics.
    mutating func step(at timeSeconds: Double) throws -> EducationStep {
      switch self {
      case .interactive(var engine):
        let result = try engine.step(at: timeSeconds)
        self = .interactive(engine)
        return result
      case .reference(var engine):
        let result = try engine.step(at: timeSeconds)
        self = .reference(engine)
        return result
      }
    }

    /// Evaluates independent snapshots without crossing interactive and reference semantics.
    mutating func sample(times: [Double]) throws -> [EducationStep] {
      switch self {
      case .interactive(var engine):
        let result = try engine.sample(times: times)
        self = .interactive(engine)
        return result
      case .reference(var engine):
        let result = try engine.sample(times: times)
        self = .reference(engine)
        return result
      }
    }
  }

  /// Enqueues only a newer request so rendering work coalesces behind the latest generation.
  func submit(
    _ request: CalculationRequest,
    deliver: @escaping @Sendable @MainActor (CalculationOutcome) -> Void
  ) {
    runtimeMetrics.submittedRequests += 1
    guard request.generation > latestSubmittedGeneration else { return }
    latestSubmittedGeneration = request.generation
    guard !isPaused else { return }
    if isCalculating || pending != nil { runtimeMetrics.coalescedRequests += 1 }
    pending = request
    startIfNeeded(deliver: deliver)
  }

  /// Applies monotonic activity revisions so late lifecycle updates cannot resume stale work.
  func setPaused(_ paused: Bool, activityRevision: Int) {
    guard activityRevision >= latestActivityRevision else { return }
    latestActivityRevision = activityRevision
    isPaused = paused
    if paused { pending = nil }
  }

  /// Returns a snapshot of queue and cache counters for diagnostics and tests.
  func metrics() -> SimulationRuntimeMetrics { runtimeMetrics }

  /// Begins one drain task only when queued work can safely be calculated.
  private func startIfNeeded(
    deliver: @escaping @Sendable @MainActor (CalculationOutcome) -> Void
  ) {
    guard !isCalculating, !isPaused, pending != nil else { return }
    isCalculating = true
    Task { await drain(deliver: deliver) }
  }

  /// Drains the latest pending request, allowing arrivals to replace obsolete queued work.
  private func drain(
    deliver: @escaping @Sendable @MainActor (CalculationOutcome) -> Void
  ) async {
    while !isPaused, let request = pending {
      pending = nil
      let reusableSeries = cachedSeries
      let reusableEngine = cachedEngine
      let reusableComparison = cachedComparison
      let computation = await Task.detached(priority: .userInitiated) {
        Self.addingComparison(
          to: Self.calculate(
            request, reusableSeries: reusableSeries, reusableEngine: reusableEngine),
          request: request, reusable: reusableComparison)
      }.value

      cachedEngine = computation.engine
      if computation.builtEngine { runtimeMetrics.engineBuilds += 1 }

      runtimeMetrics.completedFrames += 1
      if computation.builtSeries, case .success(let frame) = computation.outcome {
        cachedSeries = frame.series
        runtimeMetrics.seriesBuilds += 1
      }
      if computation.builtComparison, case .success(let frame) = computation.outcome {
        cachedComparison = frame.comparison
        runtimeMetrics.comparisonBuilds += 1
      }
      if isPaused { break }
      await deliver(computation.outcome)
    }
    isCalculating = false
    if !isPaused { startIfNeeded(deliver: deliver) }
  }

  /// Attaches model B to a computed frame. Its curve is its own cache, so that a new radius of B
  /// never rebuilds series A, and a new series A rebuilds B.
  private static func addingComparison(
    to computation: Computation, request: CalculationRequest, reusable: ComparisonCurve?
  ) -> Computation {
    guard let radius = request.comparisonRadiusMetres,
      case .success(var frame) = computation.outcome
    else { return computation }
    let key = ComparisonKey(series: frame.series.key, radiusMetres: radius)
    let cached = reusable?.key == key ? reusable : nil
    frame.comparison = cached ?? ComparisonCurve(key: key, series: frame.series)
    return Computation(
      outcome: .success(frame), builtSeries: computation.builtSeries, engine: computation.engine,
      builtEngine: computation.builtEngine, builtComparison: cached == nil)
  }

  /// Calculates a frame off the actor while reusing only an exactly matching series key, and an
  /// engine built for the same scenario and mode.
  private static func calculate(
    _ request: CalculationRequest, reusableSeries: SeriesSnapshot?, reusableEngine: CachedEngine?
  ) -> Computation {
    let key = request.seriesKey
    let builtSeries = reusableSeries?.key != key
    let cached = reusableEngine.flatMap { $0.matches(request) ? $0 : nil }
    let builtEngine = cached == nil
    do {
      guard key.samples >= 16 else { throw SimulationError.insufficientSamples }
      let scenario = key.scenario
      var engine =
        try cached?.engine
        ?? SelectedEngine(
          scenario: scenario, mode: request.runtimeMode,
          referenceSubsteps: request.referenceSubsteps)
      let series: SeriesSnapshot
      if let reusableSeries, reusableSeries.key == key {
        series = reusableSeries
      } else {
        let window = TransitWindow(scenario: scenario, centerSeconds: key.centerSeconds)
        // An eclipse is a small part of a binary's orbit and still needs a smooth outline.
        let samples = scenario.detachedBinary == nil ? key.samples : key.samples * 4
        let span = window.bounds.upperBound - window.bounds.lowerBound
        let times = (0..<samples).map { index in
          window.bounds.lowerBound + Double(index) / Double(samples - 1) * span
        }
        let plot = PlotSnapshot(steps: try engine.sample(times: times))
        let ocTimes = (-4...4).map { epoch in
          key.centerSeconds + Double(epoch) * scenario.planet.orbit.periodSeconds
        }
        let timingDiagnosticSteps = try engine.sample(times: ocTimes)
        let oc = OCSnapshot(steps: timingDiagnosticSteps)
        let moonCentres = Array(
          Set(timingDiagnosticSteps.compactMap(\.transitTiming.moonTransitCenterSec)))
        let moonFluxes = try engine.sample(times: moonCentres).map(\.flux)
        series = SeriesSnapshot(
          key: key, plot: plot, oc: oc, timingDiagnosticSteps: timingDiagnosticSteps,
          moonEventFluxes: Dictionary(uniqueKeysWithValues: zip(moonCentres, moonFluxes)),
          lightCurveDomain: LightCurveDomain(plot: plot), track: window.track)
      }

      let currentStep = try engine.step(at: request.timeSeconds)
      let frame = PresentationFrame(
        generation: request.generation,
        series: series,
        scene: SceneSnapshot(step: currentStep),
        currentStep: currentStep,
        starRadiusMetres: scenario.star.radiusMetres,
        bodyRadiiMetres: SkyBodyRadii.metres(for: scenario)
      )
      let warm = CachedEngine(
        scenario: scenario, runtimeMode: request.runtimeMode,
        referenceSubsteps: request.referenceSubsteps, engine: engine)
      return Computation(
        outcome: .success(frame), builtSeries: builtSeries, engine: warm, builtEngine: builtEngine)
    } catch {
      // A failed calculation drops the engine so the next request starts from a fresh one.
      return Computation(
        outcome: .failure(
          generation: request.generation, seriesKey: request.seriesKey,
          message: error.localizedDescription),
        builtSeries: builtSeries, engine: nil, builtEngine: builtEngine)
    }
  }
}

/// Describes deterministic request validation failures before simulation work begins.
enum SimulationError: LocalizedError, Sendable {
  case insufficientSamples
  /// Supplies the recovery message surfaced through a generation-tagged failure outcome.
  var errorDescription: String? { "At least 16 samples are required to draw the light curve." }
}
