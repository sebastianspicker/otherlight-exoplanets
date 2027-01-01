// Takes the learner's hypothesis about a binary and reveals its sky view.
import SwiftUI

/// Holds the hypothesis, the reveal and the state of the parameter lock of the binary lab.
struct BinaryHypothesisCard: View {
  let session: EducationSession

  /// Requires an explicit learner hypothesis before guarded reveal and locked controls can advance.
  var body: some View {
    EvidenceSection(title: "Hypothesis and reveal") {
      VStack(alignment: .leading, spacing: 10) {
        Picker(
          "Hypothesis",
          selection: Binding(
            get: { session.binaryLab?.hypothesis },
            set: { if let hypothesis = $0 { session.setBinaryLabHypothesis(hypothesis) } })
        ) {
          Text("Choose a hypothesis").tag(BinaryLabWorkspace.Hypothesis?.none)
          Text("Primary eclipse is deepest")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.primaryEclipseDeepest))
          Text("Secondary eclipse dominates")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.secondaryEclipseDominates))
          Text("Eccentricity shifts eclipse spacing")
            .tag(Optional(BinaryLabWorkspace.Hypothesis.eccentricityShiftsEclipseSpacing))
        }
        .accessibilityIdentifier("binary-lab-hypothesis")

        if session.isBinaryLabSkyVisible {
          Label("Sky view revealed", systemImage: "eye")
            .foregroundStyle(Theme.ink2)
        } else {
          Text("The sky view stays hidden until you choose a hypothesis and reveal it.")
            .font(.footnote)
            .foregroundStyle(Theme.ink2)
          Button("Reveal sky view") { session.revealBinaryLabSky() }
            .disabled(!session.canRevealBinaryLabSky)
            .accessibilityIdentifier("binary-lab-reveal")
        }
        Label(
          session.isParameterEditingLocked
            ? "Parameters are locked until a hypothesis is selected."
            : "Parameters are unlocked. Use the inspector for primary-star photometry.",
          systemImage: session.isParameterEditingLocked ? "lock.fill" : "lock.open"
        )
        .font(.footnote)
        .foregroundStyle(Theme.ink2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}
