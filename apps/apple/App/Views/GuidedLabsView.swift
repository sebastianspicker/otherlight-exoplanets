// Provides adaptive lesson navigation and guided-lab detail presentation.
import SwiftUI
import TransitEducation

/// Selects the navigation arrangement used for guided labs on each platform.
enum GuidedLabsNavigationStyle: Equatable {
  case regular
  case compact
}

/// Presents lessons as a desktop split view or compact list-to-detail navigation.
struct GuidedLabsView: View {
  let session: EducationSession
  let navigationStyle: GuidedLabsNavigationStyle

  /// Selects the regular or compact navigation shell while sharing the same lesson session.
  init(session: EducationSession, navigationStyle: GuidedLabsNavigationStyle = .regular) {
    self.session = session
    self.navigationStyle = navigationStyle
  }

  /// Builds the platform-appropriate lesson navigation around shared detail content.
  var body: some View {
    #if os(iOS)
      if navigationStyle == .compact {
        compactLessonNavigation
      } else {
        regularIPadLessonNavigation
      }
    #else
      desktopLessonNavigation
    #endif
  }

  #if os(macOS)
    /// Preserves the always-visible lesson list used by the desktop workspace.
    private var desktopLessonNavigation: some View {
      HSplitView {
        List(LessonCatalog.lessons, id: \.id) { lesson in
          lessonRow(lesson, activates: true)
        }
        .frame(minWidth: 200, idealWidth: 240, maxWidth: 300)
        GuidedLabDetail(session: session)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  #endif

  #if os(iOS)
    /// Keeps lessons and their selected detail visible in a regular-width iPad split layout.
    private var regularIPadLessonNavigation: some View {
      NavigationSplitView {
        List(
          LessonCatalog.lessons,
          id: \.id,
          selection: Binding(
            get: { session.selectedLessonID },
            set: { id in
              // The list may write the shown lesson back, which must not load a system.
              if let id, id != session.selectedLessonID { session.chooseLesson(id: id) }
            })
        ) { lesson in
          VStack(alignment: .leading, spacing: 3) {
            Text(lesson.title)
            Text(lesson.objective).font(.caption).foregroundStyle(Theme.ink2)
          }
          .tag(lesson.id)
        }
        .navigationTitle("Guided Labs")
        .navigationSplitViewColumnWidth(min: 210, ideal: 270)
      } detail: {
        GuidedLabDetail(session: session)
      }
    }

    /// Pushes an individual lesson detail from the compact Guided Labs tab.
    private var compactLessonNavigation: some View {
      List(LessonCatalog.lessons, id: \.id) { lesson in
        NavigationLink {
          GuidedLabDetail(session: session, selectedLessonID: lesson.id)
        } label: {
          VStack(alignment: .leading, spacing: 3) {
            Text(lesson.title)
            Text(lesson.objective).font(.caption).foregroundStyle(Theme.ink2)
          }
        }
        .accessibilityIdentifier("guided-lab-\(lesson.id)")
      }
      .accessibilityIdentifier("guided-labs-list")
    }
  #endif

  /// Builds a selectable lesson row without duplicating the list's selection styling.
  @ViewBuilder
  private func lessonRow(_ lesson: LessonDefinition, activates: Bool) -> some View {
    Button {
      if activates { session.chooseLesson(id: lesson.id) }
    } label: {
      HStack {
        VStack(alignment: .leading) {
          Text(lesson.title)
          Text(lesson.objective).font(.caption).foregroundStyle(Theme.ink2)
        }
        Spacer()
        if lesson.id == session.selectedLessonID {
          Image(systemName: "checkmark")
            .accessibilityLabel("Selected")
        }
      }
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("guided-lab-\(lesson.id)")
  }
}

/// Renders one selected lesson's prompts, evidence controls, progress, and phase actions.
private struct GuidedLabDetail: View {
  @Environment(\.dismiss) private var dismiss
  let session: EducationSession
  let selectedLessonID: String?
  /// The push activates its lesson once; a later reappearance must not undo a restored workspace.
  @State private var activatedLesson = false

  /// Initializes a detail view that may activate a lesson when pushed from compact navigation.
  init(session: EducationSession, selectedLessonID: String? = nil) {
    self.session = session
    self.selectedLessonID = selectedLessonID
  }

  /// Builds the scrollable lesson workspace from root-owned session state.
  var body: some View {
    let lessons = LessonCatalog.lessons
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        RunningHead(kind: .education)
        if let lesson = lessons.first(where: { $0.id == session.selectedLessonID }) {
          ScreenTitle(title: lesson.title, subtitle: lesson.objective)
        }
        // A file can open a binary here, whose sky and parameters wait for the hypothesis.
        if session.isDetachedBinaryLab { BinaryHypothesisCard(session: session) }
        LabStage(session: session)

        if let phase = session.currentGuidedPhase {
          VStack(alignment: .leading, spacing: 6) {
            Theme.line.frame(height: 1)
            Text("Phase \(session.guidedPhaseIndex + 1) of \(session.guidedPhases.count)")
              .font(.footnote)
              .foregroundStyle(Theme.ink3)
            Text(phase.title).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
              .accessibilityAddTraits(.isHeader)
          }
          ForEach(phase.prompts, id: \.id) { prompt in
            promptEditor(prompt)
          }
        }

        hintControls
        comparisonControls
        GuidedLabProgress(session: session)
        completionProgress(totalLessons: lessons.count)
      }
      .padding(24)
      .frame(maxWidth: 760, alignment: .leading)
      .buttonStyle(OutlinedButtonStyle())
    }
    .background(Theme.ground)
    .onAppear {
      guard !activatedLesson else { return }
      activatedLesson = true
      if let selectedLessonID { session.chooseLesson(id: selectedLessonID) }
    }
    .accessibilityIdentifier("guided-lab-detail")
    .confirmationDialog(
      "Load the system for this lesson?",
      isPresented: Binding(
        get: { session.pendingLessonChoice != nil },
        set: { if !$0 { session.pendingLessonChoice = nil } }),
      titleVisibility: .visible, presenting: session.pendingLessonChoice
    ) { choice in
      Button("Load the lesson's system") { session.resolve(choice, loadsSystem: true) }
      Button("Keep my system") { session.resolve(choice, loadsSystem: false) }
      Button("Cancel", role: .cancel) {
        // A pushed lesson that was not chosen leads back to the list.
        if selectedLessonID != nil { dismiss() }
      }
    } message: { _ in
      Text("Loading it replaces your parameter changes.")
    }
  }

  /// Creates one accessible response editor for the current guided phase.
  @ViewBuilder
  private func promptEditor(_ prompt: GuidedLabPrompt) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(prompt.prompt).font(.body).foregroundStyle(Theme.ink)
      TextEditor(
        text: Binding(
          get: { session.guidedResponse(for: prompt.responseKey) },
          set: { session.setGuidedResponse($0, for: prompt.responseKey) })
      )
      .frame(minHeight: 90)
      .accessibilityLabel(prompt.prompt)
      .accessibilityIdentifier("guided-response-\(prompt.id)")
      .wellField()
    }
  }

  /// Builds the hint depth picker and its current contextual guidance.
  private var hintControls: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("Hint").font(.headline).foregroundStyle(Theme.ink)
      VStack(alignment: .leading, spacing: 8) {
        Picker(
          "Level",
          selection: Binding(
            get: { session.hintLevel },
            set: { session.setHintLevel($0) })
        ) {
          ForEach(HintLevel.allCases, id: \.self) { level in
            Text(level.rawValue).tag(level)
          }
        }
        .pickerStyle(.segmented)
        Text(session.guidedHintText).foregroundStyle(Theme.ink)
      }
      .borderedNote()
    }
  }

  /// Builds the free-form A/B comparison evidence field (saved with the lab, not scored by the rubric).
  private var comparisonControls: some View {
    EvidenceSection(title: "A/B comparison") {
      VStack(alignment: .leading, spacing: 6) {
        Text("Record one evidence-based difference between the baseline and current state.")
          .foregroundStyle(Theme.ink2)
        TextEditor(
          text: Binding(
            get: { session.guidedComparisonObservation },
            set: { session.setGuidedComparisonObservation($0) })
        )
        .frame(minHeight: 70)
        .accessibilityLabel("A/B comparison observation")
        .accessibilityIdentifier("guided-comparison")
        .wellField()
      }
    }
  }

  /// Displays completed-lab count against the stable catalog size.
  private func completionProgress(totalLessons: Int) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      ProgressView(value: Double(session.completedLessonIDs.count), total: Double(totalLessons))
      Text("\(session.completedLessonIDs.count) of \(totalLessons) labs completed")
        .font(.footnote).foregroundStyle(Theme.ink2)
    }
  }
}
