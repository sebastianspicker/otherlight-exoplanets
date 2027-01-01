// Defines presentation-only state shared between the workspace, plots, and export surfaces.
import Foundation
import TransitCore
import TransitVisualization

/// Names the primary workspace areas so navigation uses stable identifiers and labels.
enum WorkspaceSection: String, CaseIterable, Identifiable {
  case simulation
  case guidedLabs

  /// Uses the case itself as the stable navigation identity.
  var id: Self { self }

  /// Supplies the user-facing label for the selected workspace area.
  var title: String {
    switch self {
    case .simulation: "Simulation"
    case .guidedLabs: "Guided Labs"
    }
  }

  /// Supplies the SF Symbol associated with this workspace area.
  var systemImage: String {
    switch self {
    case .simulation: "chart.xyaxis.line"
    case .guidedLabs: "graduationcap"
    }
  }
}

/// Identifies a supported export representation for generated lab data.
enum ExportFormat: String, CaseIterable, Identifiable {
  case csv
  case oc
  case markdown

  /// Uses the format case as a stable picker identity.
  var id: Self { self }

  /// Supplies the user-facing label for an export choice.
  var title: String {
    switch self {
    case .csv: "Light curve CSV"
    case .oc: "O-C CSV"
    case .markdown: "Lab notes Markdown"
    }
  }

  /// Names the saved file after its content; the light-curve CSV keeps the original name.
  var defaultFilename: String {
    switch self {
    case .csv: "transit-light-curve.csv"
    case .oc: "transit-timing-oc.csv"
    case .markdown: "transit-lab-notes.md"
    }
  }
}

/// Scales simulation time advancement, including an explicit paused state.
enum PlaybackSpeed: Double, CaseIterable, Sendable, Hashable {
  case paused = 0
  case halfX = 0.5
  case oneX = 1
  case twoX = 2
  case fourX = 4

  /// Supplies the compact speed label used by playback controls.
  var title: String {
    switch self {
    case .paused: "Paused"
    case .halfX: "0.5x"
    case .oneX: "1x"
    case .twoX: "2x"
    case .fourX: "4x"
    }
  }
}

/// Distinguishes interactive native simulation from reference execution.
enum NativeRuntimeMode: String, CaseIterable, Sendable, Hashable {
  case interactive, reference

  /// Supplies the user-facing mode label.
  var title: String { self == .interactive ? "Interactive" : "Reference" }
}

/// Selects the amount of control detail shown in the native interface.
enum InterfaceTier: String, CaseIterable, Sendable, Hashable {
  case essential, advanced

  /// Supplies the user-facing interface-tier label.
  var title: String { self == .essential ? "Essential" : "Advanced" }
}

/// Keys reusable sampled series so cache reuse cannot cross scenario revisions.
struct SeriesKey: Sendable, Hashable {
  let revision: Int
  let scenario: EducationScenarioV4
  let samples: Int
  let centerSeconds: Double
  let runtimeMode: NativeRuntimeMode
  let referenceSubsteps: Int

  /// Captures every input that affects the reusable series cache entry.
  init(
    revision: Int, scenario: EducationScenarioV4, samples: Int, centerSeconds: Double,
    runtimeMode: NativeRuntimeMode = .interactive,
    referenceSubsteps: Int = EducationRuntimeConfiguration.defaultReferenceSubsteps
  ) {
    self.revision = revision
    self.scenario = scenario
    self.samples = samples
    self.centerSeconds = centerSeconds
    self.runtimeMode = runtimeMode
    self.referenceSubsteps = referenceSubsteps
  }
}

/// Describes the time and flux extent needed to map a light curve into a view.
struct LightCurveDomain: Sendable, Equatable {
  let firstTimeSeconds: Double
  let lastTimeSeconds: Double
  let lowerFlux: Double
  let upperFlux: Double

  /// Accepts explicit bounds when a caller already has a valid plotting domain.
  init(
    firstTimeSeconds: Double, lastTimeSeconds: Double, lowerFlux: Double,
    upperFlux: Double
  ) {
    self.firstTimeSeconds = firstTimeSeconds
    self.lastTimeSeconds = lastTimeSeconds
    self.lowerFlux = lowerFlux
    self.upperFlux = upperFlux
  }

  /// Derives padded, finite display bounds from sampled plot points.
  init(plot: PlotSnapshot) {
    firstTimeSeconds = plot.points.first?.timeSeconds ?? 0
    lastTimeSeconds = plot.points.last?.timeSeconds ?? firstTimeSeconds
    var minimumFlux = Double.infinity
    var maximumFlux = -Double.infinity
    for point in plot.points {
      minimumFlux = min(minimumFlux, point.flux)
      maximumFlux = max(maximumFlux, point.flux)
    }
    if !minimumFlux.isFinite || !maximumFlux.isFinite {
      minimumFlux = 0
      maximumFlux = 1
    }
    let fluxRange = max(maximumFlux - minimumFlux, 1e-8)
    lowerFlux = minimumFlux - fluxRange * 0.1
    upperFlux = maximumFlux + fluxRange * 0.1
  }
}

/// Holds reusable plot and timing snapshots produced for one series key.
struct SeriesSnapshot: Sendable, Equatable {
  let key: SeriesKey
  let plot: PlotSnapshot
  let oc: OCSnapshot
  /// Actual event diagnostics sampled around neighboring epochs.
  /// This remains separate from `oc`, which is an illustrative teaching proxy.
  let timingDiagnosticSteps: [EducationStep]
  /// Flux at the centre of each moon event, by that centre's time.
  let moonEventFluxes: [Double: Double]
  let lightCurveDomain: LightCurveDomain
  /// The planet's motion across the star, when the sky view can share the time axis.
  let track: TransitTrack?
}

/// Maps the sky-point body identifiers of a scenario to their physical radii.
enum SkyBodyRadii {
  /// Uses the star identifiers in a detached binary, otherwise `planet` and `moon`.
  static func metres(for scenario: EducationScenarioV4) -> [String: Double] {
    if let binary = scenario.detachedBinary {
      // Not a literal: an imported file may reuse one id, which a dictionary literal traps on.
      return Dictionary(
        [
          (binary.primary.identifier, binary.primary.star.radiusMetres),
          (binary.secondary.identifier, binary.secondary.star.radiusMetres),
        ], uniquingKeysWith: { first, _ in first })
    }
    var radii = ["planet": scenario.planet.radiusMetres]
    if let moon = scenario.moon { radii["moon"] = moon.radiusMetres }
    return radii
  }
}

/// Bundles a series with its generation-specific scene and instantaneous step.
struct PresentationFrame: Sendable, Equatable {
  let generation: Int
  let series: SeriesSnapshot
  let scene: SceneSnapshot
  let currentStep: EducationStep
  let starRadiusMetres: Double
  /// Physical radius of each drawn sky body, keyed by its `SkyPoint.body` identifier.
  let bodyRadiiMetres: [String: Double]
  /// The curve of model B, when one was asked for.
  var comparison: ComparisonCurve? = nil

  /// Exposes the reusable light-curve plot for presentation convenience.
  var plot: PlotSnapshot { series.plot }
  /// Exposes the reusable O-C snapshot for presentation convenience.
  var oc: OCSnapshot { series.oc }
}

/// Carries a generation-tagged request from the UI into the simulation actor.
struct CalculationRequest: Sendable, Equatable {
  let generation: Int
  let seriesKey: SeriesKey
  let timeSeconds: Double
  let runtimeMode: NativeRuntimeMode
  let referenceSubsteps: Int
  /// The planet radius of model B, or nil to compute no comparison.
  let comparisonRadiusMetres: Double?

  /// Preserves the request identity and runtime mode for stale-result filtering.
  init(
    generation: Int, seriesKey: SeriesKey, timeSeconds: Double,
    runtimeMode: NativeRuntimeMode = .interactive,
    referenceSubsteps: Int = EducationRuntimeConfiguration.defaultReferenceSubsteps,
    comparisonRadiusMetres: Double? = nil
  ) {
    self.comparisonRadiusMetres = comparisonRadiusMetres
    self.generation = generation
    self.seriesKey = seriesKey
    self.timeSeconds = timeSeconds
    self.runtimeMode = runtimeMode
    self.referenceSubsteps = referenceSubsteps
  }
}

/// Produces consistent requests from mutable session state at submission time.
struct CalculationRequestBuilder: Sendable {
  let generation: Int
  let seriesRevision: Int
  let scenario: EducationScenarioV4
  let sampleCount: Int
  let timeSeconds: Double
  let runtimeMode: NativeRuntimeMode
  let referenceSubsteps: Int
  let centerSeconds: Double?
  let comparisonRadiusMetres: Double?

  /// Captures the active runtime inputs while retaining the interactive default for existing callers.
  /// A caller that already holds the scenario's transit focus passes it as `centerSeconds`.
  init(
    generation: Int, seriesRevision: Int, scenario: EducationScenarioV4, sampleCount: Int,
    timeSeconds: Double, runtimeMode: NativeRuntimeMode = .interactive,
    referenceSubsteps: Int = EducationRuntimeConfiguration.defaultReferenceSubsteps,
    centerSeconds: Double? = nil, comparisonRadiusMetres: Double? = nil
  ) {
    self.comparisonRadiusMetres = comparisonRadiusMetres
    self.generation = generation
    self.seriesRevision = seriesRevision
    self.scenario = scenario
    self.sampleCount = sampleCount
    self.timeSeconds = timeSeconds
    self.runtimeMode = runtimeMode
    self.referenceSubsteps = referenceSubsteps
    self.centerSeconds = centerSeconds
  }

  /// Builds a request whose cache key centers on the scenario's transit focus.
  func build() -> CalculationRequest {
    CalculationRequest(
      generation: generation,
      seriesKey: SeriesKey(
        revision: seriesRevision, scenario: scenario, samples: sampleCount,
        centerSeconds: centerSeconds ?? PlaybackClockPolicy.transitFocus(for: scenario),
        runtimeMode: runtimeMode,
        referenceSubsteps: referenceSubsteps),
      timeSeconds: timeSeconds, runtimeMode: runtimeMode, referenceSubsteps: referenceSubsteps,
      comparisonRadiusMetres: comparisonRadiusMetres)
  }
}

/// Describes the planet's nearly even motion across the star, which lets the sky share the time axis.
struct TransitTrack: Sendable, Equatable {
  let centerSeconds: Double
  let ingressSeconds: Double
  let egressSeconds: Double
  /// Sky speed at mid-transit in metres per second.
  let speed: Double
  /// Direction of motion at mid-transit, turned to the right for display.
  let viewAngle: Double
  /// Position along the motion at mid-transit, measured from the centre of the star.
  let alongMetres: Double
  /// Largest gap between the planet and its time on the axis from first to last contact.
  let mismatchMetres: Double

  /// Measures the motion from sky positions; nil when the planet does not move across the star.
  init?(
    centerSeconds: Double, ingressSeconds: Double, egressSeconds: Double,
    position: (Double) throws -> Vector3
  ) rethrows {
    let probe = (egressSeconds - ingressSeconds) / 1_000
    guard probe > 0 else { return nil }
    let before = try position(centerSeconds - probe)
    let after = try position(centerSeconds + probe)
    let velocity = ((after.x - before.x) / (2 * probe), (after.y - before.y) / (2 * probe))
    let speed = hypot(velocity.0, velocity.1)
    let angle = atan2(velocity.1, velocity.0)
    let along = { (point: Vector3) in point.x * cos(angle) + point.y * sin(angle) }
    let alongCenter = along(try position(centerSeconds))
    let mismatch = try [ingressSeconds, egressSeconds].map { time in
      abs(along(try position(time)) - alongCenter - speed * (time - centerSeconds))
    }.max()
    guard speed > 0, speed.isFinite, let mismatch, mismatch.isFinite else { return nil }
    self.centerSeconds = centerSeconds
    self.ingressSeconds = ingressSeconds
    self.egressSeconds = egressSeconds
    self.speed = speed
    viewAngle = angle
    alongMetres = alongCenter
    mismatchMetres = mismatch
  }
}

/// Chooses the plotted and played time around one transit by the rule the Browser uses.
struct TransitWindow: Sendable, Equatable {
  let bounds: ClosedRange<Double>
  let track: TransitTrack?

  /// Shows a binary's whole orbit, or a transit wide enough to draw the star a quarter as wide as
  /// the plot. Without a transit the window is a fixed part of the orbit.
  init(scenario: EducationScenarioV4, centerSeconds: Double) {
    if let period = scenario.detachedBinary?.relativeOrbit.periodSeconds {
      // Part of the orbit before mid-eclipse, so that the first eclipse is whole as well.
      let start = centerSeconds - 0.15 * period
      bounds = start...(start + max(period, 1))
      track = nil
      return
    }
    let resolved = try? Self.transit(of: scenario, near: centerSeconds)
    track = resolved?.track
    let half = resolved?.halfSpanSeconds ?? scenario.planet.orbit.periodSeconds * 0.09
    bounds = (centerSeconds - half)...(centerSeconds + half)
  }

  /// Solves the contacts and the motion between them with a few engine steps.
  private static func transit(
    of scenario: EducationScenarioV4, near centerSeconds: Double
  ) throws -> (track: TransitTrack, halfSpanSeconds: Double)? {
    var engine = try SimulationEngine(scenario: scenario)
    let timing = try engine.step(at: centerSeconds).transitTiming
    guard let ingress = timing.planetIngressSec, let egress = timing.planetEgressSec,
      let track = try TransitTrack(
        centerSeconds: centerSeconds, ingressSeconds: ingress, egressSeconds: egress,
        position: { time in
          let points = try engine.step(at: time).skyPoints
          return points.first { $0.body == "planet" }?.position ?? .init(x: 0, y: 0, z: 0)
        })
    else { return nil }
    let contacts = [ingress, egress, timing.moonIngressSec, timing.moonEgressSec].compactMap { $0 }
    let extent = contacts.map { abs($0 - centerSeconds) }.max() ?? 0
    let half = max(
      1.3 * (egress - ingress), 4 * scenario.star.radiusMetres / track.speed, 1.1 * extent)
    return half.isFinite ? (track, half) : nil
  }
}

/// Constrains playback to a transit-centered interval and a safe elapsed-time budget.
struct PlaybackClockPolicy: Sendable {
  static let interval = Duration.nanoseconds(16_666_667)
  static let maximumElapsedSeconds = 0.25

  /// Seconds in which normal speed plays the whole window, however long the orbit is.
  static let windowPlaySeconds = 12.0

  let bounds: ClosedRange<Double>
  let centerSeconds: Double

  /// Plays exactly the window that the light curve plots.
  init(scenario: EducationScenarioV4) {
    centerSeconds = Self.transitFocus(for: scenario)
    bounds = TransitWindow(scenario: scenario, centerSeconds: centerSeconds).bounds
  }

  /// Returns the engine's estimated transit centre used to center plots and playback.
  static func transitFocus(for scenario: EducationScenarioV4) -> Double {
    SimulationEngine.estimatedTransitCentreSeconds(for: scenario)
  }

  /// Advances and wraps time while preventing long suspension jumps.
  func advancedTime(
    from timeSeconds: Double, elapsedSeconds: Double, speed: PlaybackSpeed = .oneX
  ) -> Double {
    guard speed != .paused else { return timeSeconds }
    let elapsed = min(max(elapsedSeconds, 0), Self.maximumElapsedSeconds)
    let width = bounds.upperBound - bounds.lowerBound
    guard width > 0 else { return bounds.lowerBound }
    let advanced = timeSeconds + elapsed * speed.rawValue * width / Self.windowPlaySeconds
    let remainder = (advanced - bounds.lowerBound).truncatingRemainder(dividingBy: width)
    return bounds.lowerBound + (remainder >= 0 ? remainder : remainder + width)
  }

  /// Chooses the next future cadence instant after a delayed playback tick.
  func nextTick(
    after scheduledTick: ContinuousClock.Instant, now: ContinuousClock.Instant
  ) -> ContinuousClock.Instant {
    let followingTick = scheduledTick.advanced(by: Self.interval)
    return followingTick > now ? followingTick : now.advanced(by: Self.interval)
  }
}

/// Represents either a completed frame or a request-tagged calculation failure.
enum CalculationOutcome: Sendable, Equatable {
  case success(PresentationFrame)
  case failure(generation: Int, seriesKey: SeriesKey, message: String)

  /// Exposes the originating generation for stale-result filtering.
  var generation: Int {
    switch self {
    case .success(let frame): frame.generation
    case .failure(let generation, _, _): generation
    }
  }

  /// Exposes the originating series key for cache/result validation.
  var seriesKey: SeriesKey {
    switch self {
    case .success(let frame): frame.series.key
    case .failure(_, let seriesKey, _): seriesKey
    }
  }
}

/// Tracks runtime queueing and cache behavior for diagnostics and tests.
struct SimulationRuntimeMetrics: Sendable, Equatable {
  var submittedRequests = 0
  var coalescedRequests = 0
  var completedFrames = 0
  var seriesBuilds = 0
  var engineBuilds = 0
  var comparisonBuilds = 0
}
