// Moves the simulation time by slider or to a contact of the current transit.
import SwiftUI
import TransitCore

/// The contacts and middle of the planet transit that a frame's timing belongs to.
struct TransitContacts: Equatable {
  let ingressSeconds: Double
  let centerSeconds: Double
  let egressSeconds: Double

  /// Fails when the timing holds no complete transit.
  init?(timing: TransitTimingDiagnostics) {
    guard let ingress = timing.planetIngressSec, let center = timing.planetTransitCenterSec,
      let egress = timing.planetEgressSec
    else { return nil }
    ingressSeconds = ingress
    centerSeconds = center
    egressSeconds = egress
  }
}

/// Words a model time in the unit of the time axis, for assistive technologies.
extension LightCurveTimeUnit {
  /// Supplies a value such as "0.50 hours from mid-transit".
  func spoken(_ seconds: Double) -> String {
    let unit = title.hasPrefix("Time in ") ? String(title.dropFirst(8)) : title.lowercased()
    return "\(String(format: "%.2f", value(seconds))) \(unit)"
  }
}

/// Places the time slider and the contact jumps under the light curve.
struct TimeControls: View {
  let frame: PresentationFrame
  let session: EducationSession

  /// Builds the slider and, where they apply, the three jumps.
  var body: some View {
    VStack(spacing: 8) {
      slider
      // A binary without contacts has no transit to jump within.
      if contacts != nil || !session.isDetachedBinaryLab { jumps }
    }
  }

  /// A frame of another scenario would jump to the contacts of the previous system.
  private var contacts: TransitContacts? {
    guard frame.series.key.scenario == session.scenario else { return nil }
    return TransitContacts(timing: frame.currentStep.transitTiming)
  }

  /// Spans the plotted window, inset like the plot itself.
  private var slider: some View {
    let unit = LightCurveTimeUnit(domain: frame.series.lightCurveDomain, track: frame.series.track)
    return Slider(
      value: Binding(get: { session.sliderTimeSeconds }, set: { session.seek(to: $0) }),
      in: session.playbackPolicy.bounds
    ) {
      Text("Simulation time")
    }
    .labelsHidden()
    .padding(.horizontal, 24)
    .accessibilityLabel("Simulation time")
    .accessibilityValue(unit.spoken(session.sliderTimeSeconds))
    .accessibilityAdjustableAction { direction in
      session.stepTime(by: direction == .increment ? 1 : -1)
    }
    .accessibilityIdentifier("time-slider")
  }

  /// Jumps to first contact, the middle and last contact.
  private var jumps: some View {
    let contacts = contacts
    return HStack {
      jump("Ingress", to: contacts?.ingressSeconds, identifier: "jump-ingress")
      jump(
        session.isDetachedBinaryLab ? "Mid-eclipse" : "Mid-transit", to: contacts?.centerSeconds,
        identifier: "jump-mid-transit")
      jump("Egress", to: contacts?.egressSeconds, identifier: "jump-egress")
    }
    .buttonStyle(OutlinedButtonStyle())
  }

  /// Builds one jump, disabled without a transit.
  private func jump(_ title: String, to seconds: Double?, identifier: String) -> some View {
    Button(title) { if let seconds { session.seek(to: seconds) } }
      .disabled(seconds == nil)
      .accessibilityIdentifier(identifier)
  }
}
