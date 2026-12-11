// Provides the file-document adapter for exporting simulation frames and lesson reports.
import SwiftUI
import UniformTypeIdentifiers

/// Adapts accepted simulation state into the document formats exposed by SwiftUI export.
struct ExportDocument: FileDocument {
  /// Declares the text formats that SwiftUI may import into a placeholder document.
  static var readableContentTypes: [UTType] { [.commaSeparatedText, .plainText] }

  let lightCurveHistory: LightCurveHistory
  let transitEventHistory: TransitEventHistory
  let format: ExportFormat
  let lessonMarkdown: String

  /// Captures accepted data and the requested export format without revalidating UI drafts.
  init(
    lightCurveHistory: LightCurveHistory = .init(),
    transitEventHistory: TransitEventHistory = .init(), format: ExportFormat = .csv,
    lessonMarkdown: String = ""
  ) {
    self.lightCurveHistory = lightCurveHistory
    self.transitEventHistory = transitEventHistory
    self.format = format
    self.lessonMarkdown = lessonMarkdown
  }

  /// Creates a benign placeholder because exports are write-oriented documents.
  init(configuration: ReadConfiguration) throws {
    lightCurveHistory = .init()
    transitEventHistory = .init()
    format = .csv
    lessonMarkdown = ""
  }

  /// Encodes the selected representation into a regular UTF-8 file wrapper.
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    let text: String
    switch format {
    case .csv: text = csv
    case .oc: text = oc
    case .markdown: text = lessonMarkdown
    }
    return FileWrapper(regularFileWithContents: Data(text.utf8))
  }

  /// Returns an otherwise identical document with a different requested representation.
  func with(format: ExportFormat) -> ExportDocument {
    ExportDocument(
      lightCurveHistory: lightCurveHistory, transitEventHistory: transitEventHistory,
      format: format, lessonMarkdown: lessonMarkdown)
  }

  /// Returns the stable light-curve CSV payload.
  var csv: String { lightCurveHistory.csv }

  /// Returns the stable O-C diagnostics CSV payload.
  var oc: String { transitEventHistory.csv }
}
