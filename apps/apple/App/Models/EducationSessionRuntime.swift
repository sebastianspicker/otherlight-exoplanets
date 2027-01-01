// Implements calculation delivery, playback, and presentation lifecycle for EducationSession.
import Foundation
import TransitCore
import TransitVisualization

/// Provides calculation delivery, playback, and presentation lifecycle operations for an education session.
extension EducationSession {
  /// Starts or stops playback while cancelling stale scheduled ticks when paused.
  func toggleRunning() {
    if !hasStarted { start() }
    isRunning.toggle()
    if isRunning {
      if playbackSpeed == .paused { playbackSpeed = .oneX }
      calculationStatus = isRenderingActive ? "Running" : "Paused while hidden"
      if isRenderingActive { startPlayback() }
    } else {
      playbackTask?.cancel()
      playbackTask = nil
      generation += 1
      acceptedGenerationFloor = generation
      calculationStatus = "Paused"
      // The frame in flight is dropped; without a new request an old curve would stay on screen.
      if showsOutdatedCurve { requestCalculation(refreshSeries: false, announcesWork: false) }
    }
  }

  /// Reports whether the frame on screen lacks the asked curves of A or B.
  private var showsOutdatedCurve: Bool {
    guard let frame else { return true }
    return frame.series.key != currentRequestBuilder().build().seriesKey
      || frame.comparison?.radiusMetres != effectiveComparisonRadiusMetres
  }

  /// Moves the current time to the scenario's nominal transit focus.
  func jumpToTransit() {
    transitEventHistory.liftClearFloor()
    simulationTimeSeconds = PlaybackClockPolicy.transitFocus(for: scenario)
    requestCalculation(refreshSeries: false)
  }

  /// The current time within the window that the slider spans.
  var sliderTimeSeconds: Double {
    let bounds = playbackPolicy.bounds
    return min(max(simulationTimeSeconds, bounds.lowerBound), bounds.upperBound)
  }

  /// Pauses and shows the asked time within the window, keeping the sampled series.
  func seek(to timeSeconds: Double) {
    let bounds = playbackPolicy.bounds
    let time = min(max(timeSeconds, bounds.lowerBound), bounds.upperBound)
    guard time != simulationTimeSeconds else { return }
    if isRunning { toggleRunning() }
    simulationTimeSeconds = time
    // As a playback tick, so that a dragged slider does not discard the frame still in flight.
    requestCalculation(refreshSeries: false, announcesWork: false, isPlaybackTick: true)
  }

  /// Moves by hundredths of the window, the step of the adjustable slider.
  func stepTime(by steps: Int) {
    let bounds = playbackPolicy.bounds
    let step = (bounds.upperBound - bounds.lowerBound) / 100
    seek(to: sliderTimeSeconds + Double(steps) * step)
  }

  /// Stops playback and restores transit-focused time without rebuilding the series.
  func resetSimulation() {
    playbackTask?.cancel()
    playbackTask = nil
    isRunning = false
    transitEventHistory.liftClearFloor()
    simulationTimeSeconds = PlaybackClockPolicy.transitFocus(for: scenario)
    calculationStatus = "Paused"
    requestCalculation(refreshSeries: false, announcesWork: false)
  }

  /// Requests a fresh sampled series for the current accepted scenario.
  func recalculate() { requestCalculation(refreshSeries: true) }

  /// Updates playback speed, treating the paused speed as a stop request.
  func setPlaybackSpeed(_ speed: PlaybackSpeed) {
    playbackSpeed = speed
    if speed == .paused, isRunning { toggleRunning() }
  }

  /// Changes local execution semantics and prevents histories from mixing different result modes.
  func setRuntimeMode(_ mode: NativeRuntimeMode) {
    guard runtimeMode != mode else { return }
    runtimeMode = mode
    resetHistories()
    requestCalculation(refreshSeries: true)
  }

  /// Clamps scene zoom to safe view bounds.
  func setSceneZoom(_ zoom: Double) { sceneZoom = min(max(zoom, 0.5), 4) }

  /// Restores the neutral scene zoom used by reset controls.
  func resetSceneZoom() { sceneZoom = 1 }

  /// Clears light-curve history while preserving its one-level undo state.
  func clearLightCurveHistory() { lightCurveHistory.clear() }

  /// Restores light-curve history from the last clear when available.
  func undoClearLightCurveHistory() { lightCurveHistory.undoClear() }

  /// Clears transit timing history while preserving its one-level undo state.
  func clearTransitEventHistory() { transitEventHistory.clear() }

  /// Restores transit timing history from the last clear when available.
  func undoClearTransitEventHistory() { transitEventHistory.undoClear() }

  /// Clamps sample density to supported bounds before invalidating the cached series.
  func setSampleCount(_ count: Int) {
    let supportedCount = min(max(count, 32), 512)
    guard sampleCount != supportedCount else { return }
    sampleCount = supportedCount
    requestCalculation(refreshSeries: true)
  }

  /// Suspends delivery and playback while the host reports the window as occluded.
  func setOccluded(_ occluded: Bool) {
    guard isOccluded != occluded else { return }
    let wasActive = isRenderingActive
    isOccluded = occluded
    updateRenderingActivity(wasActive: wasActive)
  }

  /// Applies scene lifecycle changes to calculation and playback activity.
  func setSceneActive(_ active: Bool) {
    guard isSceneActive != active else { return }
    let wasActive = isRenderingActive
    isSceneActive = active
    updateRenderingActivity(wasActive: wasActive)
  }

  /// Reports whether calculations and playback may consume rendering resources.
  private var isRenderingActive: Bool { hasStarted && isSceneActive && !isOccluded }

  /// The current scenario's playback policy. Its transit focus costs about 160 Kepler evaluations,
  /// so it is recomputed when the scenario changes instead of several times per playback tick.
  var playbackPolicy: PlaybackClockPolicy {
    if let cache = playbackPolicyCache, cache.scenario == scenario { return cache.policy }
    let policy = PlaybackClockPolicy(scenario: scenario)
    playbackPolicyCache = (scenario, policy)
    return policy
  }

  /// Captures the current calculation inputs, centred on the cached transit focus.
  private func currentRequestBuilder() -> CalculationRequestBuilder {
    CalculationRequestBuilder(
      generation: generation, seriesRevision: seriesRevision, scenario: scenario,
      sampleCount: sampleCount, timeSeconds: simulationTimeSeconds, runtimeMode: runtimeMode,
      referenceSubsteps: referenceSubsteps, centerSeconds: playbackPolicy.centerSeconds,
      comparisonRadiusMetres: effectiveComparisonRadiusMetres)
  }

  /// Submits a generation-tagged calculation only while rendering activity is permitted. A playback
  /// tick leaves older in-flight outcomes acceptable, so a frame slower than a tick still shows.
  func requestCalculation(
    refreshSeries: Bool, announcesWork: Bool = true, isPlaybackTick: Bool = false
  ) {
    if refreshSeries {
      seriesRevision += 1
      // The old frame remains visible during recalculation, but it must not be exported with
      // newly accepted parameters or freshly reset histories.
      canExport = false
    }
    guard isRenderingActive else { return }
    generation += 1
    if !isPlaybackTick { acceptedGenerationFloor = generation }
    displayState = frame == nil ? .loading : .ready
    if announcesWork, !isRunning { calculationStatus = "Calculating…" }
    let request = currentRequestBuilder().build()
    Task { [weak self] in
      guard let self else { return }
      await runtime.submit(request) { [weak self] outcome in self?.receive(outcome) }
    }
  }

  /// Starts one cancellable cadence loop that advances time and coalesces requests.
  private func startPlayback() {
    guard isRunning, isRenderingActive else { return }
    playbackTask?.cancel()
    cadenceWindowStart = nil
    acceptedFramesInCadenceWindow = 0
    Self.logger.info("Playback started")
    let policy = playbackPolicy
    playbackTask = Task { [weak self] in
      let clock = ContinuousClock()
      var previousTick = clock.now
      var nextTick = previousTick.advanced(by: PlaybackClockPolicy.interval)
      while !Task.isCancelled {
        do {
          try await clock.sleep(until: nextTick, tolerance: .milliseconds(1))
        } catch {
          return
        }
        let now = clock.now
        let elapsed = previousTick.duration(to: now)
        previousTick = now
        nextTick = policy.nextTick(after: nextTick, now: now)
        guard let self, self.isRunning, self.isRenderingActive else { return }
        self.advancePlayback(byRealSeconds: EducationHistoryPolicy.seconds(elapsed))
        self.requestCalculation(refreshSeries: false, announcesWork: false, isPlaybackTick: true)
      }
    }
  }

  /// Advances simulation time through the policy so elapsed time stays bounded.
  private func advancePlayback(byRealSeconds elapsedSeconds: Double) {
    simulationTimeSeconds = playbackPolicy.advancedTime(
      from: simulationTimeSeconds, elapsedSeconds: elapsedSeconds, speed: playbackSpeed)
  }

  /// Synchronizes pause state with runtime activity revisions to reject stale resumes.
  private func updateRenderingActivity(wasActive: Bool) {
    let isActive = isRenderingActive
    guard wasActive != isActive else { return }
    activityRevision += 1
    let revision = activityRevision
    playbackTask?.cancel()
    playbackTask = nil
    if !isActive {
      generation += 1
      acceptedGenerationFloor = generation
      if isRunning { calculationStatus = "Paused while hidden" }
      Self.logger.info("Rendering suspended")
      Task { await runtime.setPaused(true, activityRevision: revision) }
      return
    }
    Self.logger.info("Rendering resumed")
    Task { [weak self] in
      guard let self else { return }
      await runtime.setPaused(false, activityRevision: revision)
      guard revision == activityRevision, isRenderingActive else { return }
      requestCalculation(refreshSeries: false, announcesWork: !isRunning)
      if isRunning {
        calculationStatus = "Running"
        startPlayback()
      }
    }
  }

  /// Accepts only results newer than the shown frame and not older than the last invalidation.
  nonisolated static func accepts(generation: Int, floor: Int, shownGeneration: Int?) -> Bool {
    generation >= floor && generation > shownGeneration ?? Int.min
  }

  /// Applies an actor delivery only when it is acceptable, current in series, and active.
  private func receive(_ outcome: CalculationOutcome) {
    guard
      Self.accepts(
        generation: outcome.generation, floor: acceptedGenerationFloor,
        shownGeneration: frame?.generation),
      outcome.seriesKey == currentRequestBuilder().build().seriesKey,
      isRenderingActive
    else { return }
    switch outcome {
    case .success(let candidate):
      guard
        Self.accepts(
          comparisonRadius: candidate.comparison?.radiusMetres,
          wanted: effectiveComparisonRadiusMetres, isDragging: isDraggingComparison)
      else { return }
      frame = candidate
      if !canExport { canExport = true }
      displayState = .ready
      let nextStatus = isRunning ? runningStatus : "Updated"
      if calculationStatus != nextStatus { calculationStatus = nextStatus }
      recordHistory(from: candidate)
      recordAcceptedFrame()
    case .failure(_, _, let message):
      displayState = .error(message)
      calculationStatus = message
    }
  }

  /// Measures accepted-frame cadence over one-second windows for playback status.
  private func recordAcceptedFrame() {
    let now = clock.now
    guard let start = cadenceWindowStart else {
      cadenceWindowStart = now
      acceptedFramesInCadenceWindow = 1
      return
    }
    acceptedFramesInCadenceWindow += 1
    let elapsed = EducationHistoryPolicy.seconds(start.duration(to: now))
    guard elapsed >= 1 else { return }
    presentationUpdatesPerSecond = Double(acceptedFramesInCadenceWindow - 1) / elapsed
    acceptedFramesInCadenceWindow = 1
    cadenceWindowStart = now
    if isRunning {
      calculationStatus = runningStatus
      Self.logger.debug("Accepted presentation cadence: \(self.presentationUpdatesPerSecond) Hz")
    }
  }

  /// Formats live playback status with cadence only after it has been measured.
  private var runningStatus: String {
    EducationHistoryPolicy.playbackStatus(
      speed: playbackSpeed, updatesPerSecond: presentationUpdatesPerSecond)
  }

  /// Prevents light-curve and timing histories from crossing accepted scenario changes.
  func resetHistories() {
    lightCurveHistory.reset()
    transitEventHistory.reset()
  }

  /// Extracts display and timing diagnostics from an accepted frame for local export.
  private func recordHistory(from candidate: PresentationFrame) {
    lightCurveHistory.append(
      timeSeconds: candidate.currentStep.timeSeconds, flux: candidate.currentStep.flux)
    let currentTime = candidate.currentStep.timeSeconds
    for event in EducationHistoryPolicy.events(from: candidate) {
      transitEventHistory.append(event, currentTimeSeconds: currentTime)
    }
  }
}
