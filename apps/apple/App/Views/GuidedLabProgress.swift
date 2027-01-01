// Presents the lesson's step checks, the response rubric and the phase actions.
import SwiftUI
import TransitEducation

/// Shows lesson progress and phase actions; it alone reads the frame-dependent lesson report, so
/// playback frames do not re-evaluate the response editors in the parent.
struct GuidedLabProgress: View {
  let session: EducationSession

  /// Reads the report and rubric once per render; both feed several controls.
  var body: some View {
    let report = session.currentLessonReport
    let rubric = session.currentGuidedRubric
    VStack(alignment: .leading, spacing: 20) {
      stepChecks(report: report)
      rubricProgress(rubric)
      phaseControls(canComplete: session.canCompleteGuidedLesson)
    }
  }

  /// Shows every step check, says which steps are recorded, and records the passing ones.
  @ViewBuilder
  private func stepChecks(report: LessonReport?) -> some View {
    if let report {
      let recorded = session.recordedStepIDs
      VStack(alignment: .leading, spacing: 8) {
        ForEach(report.checks, id: \.id) { check in
          Label(
            recorded.contains(check.id) ? "\(check.message) Step recorded." : check.message,
            systemImage: check.passed ? "checkmark.circle.fill" : "circle"
          )
          .foregroundStyle(check.passed ? Theme.ink : Theme.ink2)
          .accessibilityValue(check.passed ? "Passed" : "Not passed")
        }
        Button("Check steps") { session.checkSteps() }
          .accessibilityIdentifier("check-steps")
      }
    } else {
      ProgressView("Waiting for a simulation frame")
    }
  }

  /// Shows the response-rubric result.
  private func rubricProgress(_ rubric: GuidedRubricResult) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      ProgressView(value: rubric.score)
      Text(
        "Response rubric: \(rubric.earnedWeight, format: .number)/\(rubric.totalWeight, format: .number)"
      )
      .font(.footnote)
      .foregroundStyle(Theme.ink2)
    }
  }

  /// Builds phase movement and completion actions with session-provided completion gating.
  private func phaseControls(canComplete: Bool) -> some View {
    HStack {
      Button("Previous phase") { session.moveGuidedPhase(by: -1) }
        .disabled(session.guidedPhaseIndex == 0)
      Button("Next phase") { session.moveGuidedPhase(by: 1) }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(
          !session.guidedPhaseReady || session.guidedPhaseIndex >= session.guidedPhases.count - 1)
      Spacer()
      Button("Complete lab") { session.completeCurrentLesson() }
        .disabled(!canComplete)
    }
  }
}
