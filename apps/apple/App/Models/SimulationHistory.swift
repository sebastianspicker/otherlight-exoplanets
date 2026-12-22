// Stores bounded, exportable local history for the native education presentation.
import Foundation

/// Records one finite light-curve measurement for local plotting and export.
struct LightCurveSample: Sendable, Equatable {
  let timeSeconds: Double
  let flux: Double
}

/// Maintains a bounded, chronologically ordered light-curve history with one undo level.
struct LightCurveHistory: Sendable {
  static let capacity = 2_000
  private(set) var samples: [LightCurveSample] = []
  /// The sample times in the order they were recorded; the oldest recording is evicted first.
  private var recordedTimes: [Double] = []
  private var cleared: (samples: [LightCurveSample], recordedTimes: [Double])?

  /// Inserts or replaces a finite sample while preserving chronological capacity bounds.
  mutating func append(timeSeconds: Double, flux: Double) {
    guard timeSeconds.isFinite, flux.isFinite else { return }
    // Re-recording a cleared frame is not new data, so it neither refills nor drops the undo.
    if let cleared {
      if cleared.samples.contains(where: { $0.timeSeconds == timeSeconds }) { return }
      self.cleared = nil
    }
    if let index = samples.firstIndex(where: { $0.timeSeconds == timeSeconds }) {
      samples[index] = .init(timeSeconds: timeSeconds, flux: flux)
      return
    }
    let index = samples.firstIndex(where: { $0.timeSeconds > timeSeconds }) ?? samples.endIndex
    samples.insert(.init(timeSeconds: timeSeconds, flux: flux), at: index)
    recordedTimes.append(timeSeconds)
    if samples.count > Self.capacity {
      let oldest = recordedTimes.removeFirst()
      samples.removeAll { $0.timeSeconds == oldest }
    }
  }
  /// Clears samples while retaining them for a single user-visible undo action.
  mutating func clear() {
    guard !samples.isEmpty else { return }
    cleared = (samples, recordedTimes)
    samples = []
    recordedTimes = []
  }
  /// Restores the most recently cleared samples, if an undo snapshot exists.
  mutating func undoClear() {
    guard let cleared else { return }
    (samples, recordedTimes) = cleared
    self.cleared = nil
  }
  /// Discards history and undo state when the accepted scenario changes.
  mutating func reset() {
    samples = []
    recordedTimes = []
    cleared = nil
  }
  /// Serializes the chronological samples in the stable light-curve CSV schema.
  var csv: String {
    (["time_s,flux"] + samples.map { "\($0.timeSeconds),\($0.flux)" }).joined(separator: "\n")
      + "\n"
  }
}

/// Identifies the body whose transit timing is being tracked.
enum TransitBody: String, Sendable, Hashable, CaseIterable { case planet, moon }
/// Identifies the signal treatment associated with a timing event.
enum TransitSignalSeries: String, Sendable, Hashable, CaseIterable { case raw }
/// Records one finite transit-center diagnostic and its source signal.
struct TransitEvent: Sendable, Equatable {
  let body: TransitBody
  let centerSeconds: Double
  let observedFlux: Double
  let series: TransitSignalSeries
}
/// Represents the least-squares linear timing model used for O-C residuals.
struct LinearEphemeris: Sendable, Equatable {
  let epochSeconds: Double
  let periodSeconds: Double
  /// Predicts the center time for an ordinal under this ephemeris.
  func predictedCenter(for ordinal: Int) -> Double {
    epochSeconds + Double(ordinal) * periodSeconds
  }
}

/// Maintains bounded per-body timing diagnostics and a single clear undo snapshot.
struct TransitEventHistory: Sendable {
  static let capacityPerBody = 128
  /// A moon centre is re-solved from a seed inside each new window, so one transit can differ by
  /// about 1 ms between series; centres this close are the same event (the Browser floor is 0.5 s).
  static let sameEventToleranceSeconds = 0.5
  private(set) var events: [TransitBody: [TransitEvent]] = [:]
  private var clearedEvents: [TransitBody: [TransitEvent]]?
  /// Newest cleared centre per body; the frame policy re-emits older centres, which stay cleared.
  private var clearedThrough: [TransitBody: Double] = [:]

  /// Adds a completed finite event, replacing duplicate centers and enforcing capacity.
  mutating func append(_ event: TransitEvent, currentTimeSeconds: Double) {
    guard currentTimeSeconds.isFinite, event.centerSeconds.isFinite, event.observedFlux.isFinite,
      event.centerSeconds <= currentTimeSeconds
    else { return }
    if let floor = clearedThrough[event.body],
      event.centerSeconds <= floor + Self.sameEventToleranceSeconds
    {
      return
    }
    var bodyEvents = events[event.body, default: []]
    if let index = bodyEvents.firstIndex(where: {
      abs($0.centerSeconds - event.centerSeconds) <= Self.sameEventToleranceSeconds
    }) {
      bodyEvents[index] = event
    } else {
      clearedEvents = nil
      bodyEvents.append(event)
      bodyEvents.sort { $0.centerSeconds < $1.centerSeconds }
    }
    if bodyEvents.count > Self.capacityPerBody {
      bodyEvents.removeFirst(bodyEvents.count - Self.capacityPerBody)
    }
    events[event.body] = bodyEvents
  }
  /// Transit epochs of a body's events, `round((center - first) / P)` as in the Browser O-C plot.
  ///
  /// Recorded events can skip epochs (moon events exist only where the moon transits), so the
  /// event index is not the epoch. P is the smallest gap between recorded planet transits, or
  /// between the body's own events when the planet has fewer than two.
  /// shortcut: if no two consecutive transits were ever recorded, P is a multiple of the true
  /// period; pass the scenario's period in here if that case starts to matter.
  func epochs(for body: TransitBody) -> [Int] {
    let centers = events[body, default: []].map(\.centerSeconds)
    /// Returns the smallest positive gap between consecutive centres.
    func smallestGap(_ values: [Double]) -> Double? {
      zip(values, values.dropFirst()).map { $1 - $0 }.filter { $0 > 0 }.min()
    }
    let planetCenters = events[.planet, default: []].map(\.centerSeconds)
    guard let first = centers.first,
      let period = smallestGap(planetCenters) ?? smallestGap(centers)
    else { return Array(centers.indices) }
    return centers.map { Int((($0 - first) / period).rounded()) }
  }
  /// Fits a linear ephemeris over transit epochs when enough events establish a positive period.
  func ephemeris(for body: TransitBody) -> LinearEphemeris? {
    let centers = events[body, default: []].map(\.centerSeconds)
    guard centers.count >= 2 else { return nil }
    let epochs = epochs(for: body).map(Double.init)
    let n = Double(centers.count)
    let meanEpoch = epochs.reduce(0, +) / n
    let meanTime = centers.reduce(0, +) / n
    let numerator = zip(epochs, centers).reduce(0.0) {
      $0 + ($1.0 - meanEpoch) * ($1.1 - meanTime)
    }
    let denominator = epochs.reduce(0.0) { $0 + pow($1 - meanEpoch, 2) }
    let period = numerator / denominator
    guard period.isFinite, period > 0 else { return nil }
    return .init(epochSeconds: meanTime - period * meanEpoch, periodSeconds: period)
  }
  /// Returns O-C residuals in milliseconds, keyed by transit epoch, against the fitted ephemeris.
  func residualMilliseconds(for body: TransitBody) -> [(ordinal: Int, milliseconds: Double)] {
    guard let ephemeris = ephemeris(for: body) else { return [] }
    return zip(epochs(for: body), events[body, default: []]).map {
      ($0, ($1.centerSeconds - ephemeris.predictedCenter(for: $0)) * 1_000)
    }
  }
  /// Returns the newest and the RMS O-C residual from one ephemeris fit.
  func residualSummaryMilliseconds(for body: TransitBody) -> (latest: Double?, rms: Double?) {
    let values = residualMilliseconds(for: body).map(\.milliseconds)
    guard !values.isEmpty else { return (nil, nil) }
    return (values.last, sqrt(values.reduce(0) { $0 + $1 * $1 } / Double(values.count)))
  }
  /// Reports whether a clear still keeps the body's transits out: playback repeats one window, so
  /// nothing new is recorded before a jump or reset.
  func isHeldByClear(for body: TransitBody) -> Bool {
    clearedThrough[body] != nil && events[body, default: []].isEmpty
  }
  /// Lets cleared transits be recorded again after a deliberate jump or reset; playback wrapping to
  /// an earlier time does not.
  mutating func liftClearFloor() { clearedThrough = [:] }
  /// Clears all event histories while retaining one undo snapshot.
  mutating func clear() {
    guard !events.isEmpty else { return }
    clearedEvents = events
    clearedThrough.merge(events.compactMapValues { $0.last?.centerSeconds }) { max($0, $1) }
    events = [:]
  }
  /// Restores the most recently cleared event histories, if available.
  mutating func undoClear() {
    guard let clearedEvents else { return }
    events = clearedEvents
    self.clearedEvents = nil
    clearedThrough = [:]
  }
  /// Discards event and undo history when it must not cross scenarios.
  mutating func reset() {
    events = [:]
    clearedEvents = nil
    clearedThrough = [:]
  }
  /// Serializes per-body timing diagnostics using the O-C CSV schema.
  var csv: String {
    var rows = ["body,ordinal,center_s,oc_ms,series,flux"]
    for body in TransitBody.allCases {
      let residuals = residualMilliseconds(for: body)
      let epochs = epochs(for: body)
      for (index, event) in events[body, default: []].enumerated() {
        let ordinal = epochs[index]
        let residual = residuals.isEmpty ? "" : String(residuals[index].milliseconds)
        rows.append(
          "\(body.rawValue),\(ordinal),\(event.centerSeconds),\(residual),\(event.series.rawValue),\(event.observedFlux)"
        )
      }
    }
    return rows.joined(separator: "\n") + "\n"
  }
}
