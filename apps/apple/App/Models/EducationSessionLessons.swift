// Decides which system a chosen lesson needs and loads it with the learner's consent.
import TransitCore
import TransitEducation

/// A lesson that waits for the learner to decide about its system.
struct LessonChoice: Equatable {
  let lessonID: String
  let scenarioID: String
}

/// A scenario picked from the menu that would replace changed parameters.
struct ScenarioChoice: Equatable {
  let scenarioID: String
}

/// Decides what choosing a lesson does to the current system.
enum LessonScenarioPolicy {
  /// Keep the system, load the named one, or ask first because loading would discard changes.
  enum Decision: Equatable {
    case keep
    case load(String)
    case ask(String)
  }

  /// The exomoon lesson needs the exomoon lab. The other lessons keep the current system unless it
  /// is that lab's moon system or a detached binary, which they replace with the default. A system
  /// that differs from its catalog entry is the learner's work, also after a save.
  static func decision(
    lessonID: String, current: EducationScenarioV4, hasUnappliedDrafts: Bool
  ) -> Decision {
    guard let target = targetID(lessonID: lessonID, current: current) else { return .keep }
    if !hasUnappliedDrafts, current == EducationScenarioPolicy.scenario(id: target) { return .keep }
    let isCatalogSystem = current == EducationScenarioPolicy.scenario(id: current.identifier)
    return isCatalogSystem && !hasUnappliedDrafts ? .load(target) : .ask(target)
  }

  /// Names the system the lesson would load; nil when any current system serves it.
  private static func targetID(lessonID: String, current: EducationScenarioV4) -> String? {
    let exomoonID = ScenarioCatalog.exomoonLab.identifier
    if lessonID == "exomoon-transit-lab" { return exomoonID }
    let isExomoonSystem = current.identifier == exomoonID && current.moon != nil
    return isExomoonSystem || current.detachedBinary != nil
      ? ScenarioCatalog.default.identifier : nil
  }
}

/// Provides lesson choice for an education session. Opening a workspace does not pass through here.
extension EducationSession {
  /// Selects a lesson and loads its system, or holds the choice until the learner decides.
  func chooseLesson(id: String) {
    guard LessonCatalog.lessons.contains(where: { $0.id == id }) else { return }
    // Opening the current lesson again, as from the compact list, continues with its system.
    guard id != selectedLessonID else { return selectLesson(id: id) }
    switch LessonScenarioPolicy.decision(
      lessonID: id, current: scenario, hasUnappliedDrafts: hasUnappliedDrafts)
    {
    case .keep: selectLesson(id: id)
    case .load(let scenarioID):
      resolve(.init(lessonID: id, scenarioID: scenarioID), loadsSystem: true)
    case .ask(let scenarioID):
      pendingLessonChoice = .init(lessonID: id, scenarioID: scenarioID)
    }
  }

  /// Loads a scenario from the menu, or holds it while parameter changes would be lost.
  func chooseScenario(id: String) {
    if scenario != baselineScenario || hasUnappliedDrafts {
      pendingScenarioChoice = .init(scenarioID: id)
    } else {
      selectScenario(id: id)
    }
  }

  /// Selects the chosen lesson, with its system or with the current one.
  func resolve(_ choice: LessonChoice, loadsSystem: Bool) {
    pendingLessonChoice = nil
    selectLesson(id: choice.lessonID)
    if loadsSystem { selectScenario(id: choice.scenarioID) }
  }
}
