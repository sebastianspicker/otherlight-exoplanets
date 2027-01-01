// Evaluates each lesson's Browser steps with the Browser's rules, signals, and tolerances.
import Foundation
import TransitCore

/// Captures the outcome and explanatory message for one lesson evaluation criterion.
public struct LessonCheck: Codable, Sendable, Hashable {
  public var id: String
  public var passed: Bool
  public var message: String
  /// Creates a check result with a stable criterion identifier and learner-facing message.
  public init(id: String, passed: Bool, message: String) {
    self.id = id
    self.passed = passed
    self.message = message
  }
}
/// Aggregates lesson checks into a portable completion report.
public struct LessonReport: Codable, Sendable, Hashable {
  public var lessonID: String
  public var checks: [LessonCheck]
  /// Reports completion only when every required lesson check passed.
  public var isComplete: Bool { checks.allSatisfy(\.passed) }
  /// The identifiers of the passed checks: the Browser step ids of an evaluated lesson.
  public var passedStepIDs: [String] { checks.filter(\.passed).map(\.id) }
  /// Creates the report for one lesson from its evaluated checks.
  public init(lessonID: String, checks: [LessonCheck]) {
    self.lessonID = lessonID
    self.checks = checks
  }
}
/// Adds presentation-independent export for lesson reports.
extension LessonReport {
  /// Renders the report as portable Markdown for sharing outside the native UI.
  public var markdown: String {
    let status = isComplete ? "Complete" : "In progress"
    let lines = checks.map { "- [\($0.passed ? "x" : " ")] \($0.id): \($0.message)" }.joined(
      separator: "\n")
    return
      "# Guided Lab Report\n\n- Lesson: `\(lessonID)`\n- Status: \(status)\n\n## Checks\n\n\(lines)\n"
  }
}
/// Evaluates simulation snapshots against the Browser step rules of each catalogue lesson.
public enum LessonEvaluator {
  /// Produces the report of a lesson from the current simulation snapshot and its scenario.
  public static func report(
    for lessonID: String, step: EducationStep, scenario: EducationScenarioV4
  ) -> LessonReport {
    let checks = stepChecks(for: lessonID, step: step, scenario: scenario)
    guard !checks.isEmpty else {
      return .init(
        lessonID: lessonID,
        checks: [.init(id: "unknown-lesson", passed: false, message: "Unknown lesson.")])
    }
    return .init(lessonID: lessonID, checks: checks)
  }

  /// Returns one check per Browser step of the lesson, identified by the step id; empty for an
  /// unknown lesson.
  public static func stepChecks(
    for lessonID: String, step: EducationStep, scenario: EducationScenarioV4
  ) -> [LessonCheck] {
    let signals = LessonSignals(step: step, scenario: scenario)
    return (LessonCatalog.browserStepIDs[lessonID] ?? []).map { check($0, signals) }
  }

  /// Applies the rules of one step in `lessonsPresetCatalog.ts`.
  private static func check(_ stepID: String, _ signals: LessonSignals) -> LessonCheck {
    let result: (passed: Bool, message: String)
    switch stepID {
    case "kepler-step-1": result = nearCentral(signals)
    case "kepler-step-2": result = depthMatch(signals)
    case "curve-reading-step-1": result = transitDepth(signals)
    case "exomoon-step-1": result = moonCrosses(signals)
    case "exomoon-step-2": result = moonSeparated(signals)
    case "ld-step-1": result = strongLimbDarkening(signals)
    case "ld-step-2": result = roundedBottom(signals)
    default: result = (false, "This step has no check.")
    }
    return .init(id: stepID, passed: result.passed, message: result.message)
  }

  /// `bPlanet <= 0.2`.
  private static func nearCentral(_ signals: LessonSignals) -> (Bool, String) {
    let b = signals.bPlanet
    guard b.isFinite else {
      return (
        false, "The planet does not cross the star. Bring the inclination closer to 90 degrees."
      )
    }
    return b <= 0.2
      ? (true, "The impact parameter b = \(text(b)) is at most 0.2.")
      : (false, "The impact parameter b = \(text(b)) is above 0.2. Move the chord to the centre.")
  }

  /// `depthObserved` within 30 % of `depthApprox`, with a transit in progress.
  private static func depthMatch(_ signals: LessonSignals) -> (Bool, String) {
    let observed = signals.depthObserved
    let approx = signals.depthApprox
    guard observed > 0 else {
      return (false, "No transit is in progress. Jump to mid-transit to read the depth.")
    }
    let depths = "depth \(text(observed, 4)), (Rp/R*)^2 estimate \(text(approx, 4))"
    return approx.isFinite && abs(observed - approx) <= 0.3 * abs(approx)
      ? (true, "The depth matches the geometric estimate within 30%: \(depths).")
      : (false, "The depth differs from the geometric estimate by more than 30%: \(depths).")
  }

  /// `depthObserved >= 1e-6`.
  private static func transitDepth(_ signals: LessonSignals) -> (Bool, String) {
    signals.depthObserved >= 1e-6
      ? (true, "A transit is in progress.")
      : (false, "No transit is in progress. Jump to ingress, mid-transit, or egress.")
  }

  /// `bMoon < moonContactLimit`.
  private static func moonCrosses(_ signals: LessonSignals) -> (Bool, String) {
    let b = signals.bMoon
    let limit = signals.moonContactLimit
    guard b.isFinite, limit.isFinite else {
      return (false, "No moon passes in front of the star.")
    }
    return b < limit
      ? (true, "The moon crosses the star: b = \(text(b)) is below 1 + Rm/R* = \(text(limit)).")
      : (false, "The moon misses the star: b = \(text(b)) is not below \(text(limit)).")
  }

  /// `|moonLeadLagSec| >= 600`, defined only while the moon is in transit.
  private static func moonSeparated(_ signals: LessonSignals) -> (Bool, String) {
    let offset = signals.moonLeadLagSec
    guard offset.isFinite else {
      return (false, "Read the offset while the moon is in transit. Jump to its mid-transit.")
    }
    return abs(offset) >= 600
      ? (true, "The moon and planet centres are \(text(abs(offset), 0)) s apart.")
      : (false, "The centres are only \(text(abs(offset), 0)) s apart; at least 600 s are needed.")
  }

  /// `limbDarkeningStrength >= 0.7` and `bPlanet < transitContactLimit`.
  private static func strongLimbDarkening(_ signals: LessonSignals) -> (Bool, String) {
    let strength = signals.limbDarkeningStrength
    guard strength >= 0.7 else {
      return (false, "u1 + u2 = \(text(strength)); raise the limb darkening to at least 0.7.")
    }
    return signals.bPlanet < signals.transitContactLimit
      ? (true, "Strong limb darkening (u1 + u2 = \(text(strength))) with a transiting planet.")
      : (false, "The planet does not cross the star. Bring it back onto a transiting chord.")
  }

  /// `transitCurvatureRatio >= 1.05`.
  private static func roundedBottom(_ signals: LessonSignals) -> (Bool, String) {
    let ratio = signals.transitCurvatureRatio
    guard ratio.isFinite else {
      return (false, "The planet does not cross the star, so there is no transit bottom.")
    }
    return ratio >= 1.05
      ? (true, "Mid-transit is \(text(ratio)) times deeper than a quarter duration later.")
      : (false, "The bottom ratio is \(text(ratio)); at least 1.05 is needed.")
  }

  /// Formats a value for a message.
  private static func text(_ value: Double, _ digits: Int = 2) -> String {
    String(format: "%.\(digits)f", value)
  }
}
