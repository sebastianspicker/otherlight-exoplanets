// Presents the six relations behind the light curve as expandable rows.
import SwiftUI

/// Teaches the six relations behind the Education figures, one row each.
///
/// Mirrors the Browser field guide in `observatory/templates/fieldGuide.ts`: every row shows its
/// relation with a spoken label and opens to an explanation that names the simplifying assumptions
/// and points back into the experiment.
struct FieldGuide: View {
  /// Builds the guide heading and the expandable rows.
  var body: some View {
    EvidenceSection(title: "Six relations behind the light curve") {
      Text(
        "Each is the idealised textbook form. The Education model adds the effects the notes name."
      )
      .font(.footnote)
      .foregroundStyle(Theme.ink2)
      .fixedSize(horizontal: false, vertical: true)
      ForEach(FieldGuideConcept.all, id: \.title) { concept in
        Theme.line.frame(height: 1)
        FieldGuideRow(concept: concept)
      }
    }
    .accessibilityIdentifier("field-guide")
  }
}

/// Holds one field-guide concept: its relation, spoken relation, explanation, and pointer.
private struct FieldGuideConcept {
  let title: String
  let relation: Text
  let relationLabel: String
  let body: String
  let tryIt: String

  /// Sets a variable in the serif italic.
  private static func v(_ symbol: String) -> Text { Text(symbol).italic() }

  /// Sets a lowered subscript.
  private static func sub(_ symbol: String) -> Text {
    Text(symbol).font(.system(.footnote, design: .serif)).baselineOffset(-4)
  }

  /// Sets a raised superscript.
  private static func sup(_ symbol: String) -> Text {
    Text(symbol).font(.system(.footnote, design: .serif)).baselineOffset(7)
  }

  /// Supplies the six concepts with the Browser's copy; body markdown italicizes variables.
  static var all: [FieldGuideConcept] {
    [
      FieldGuideConcept(
        title: "Transit depth",
        relation: Text("\(v("δ")) ≈ (\(v("R"))\(sub("p")) / \(v("R"))\(sub("★")))\(sup("2"))"),
        relationLabel: "Depth is approximately the planet-to-star radius ratio, squared",
        body:
          "For an opaque planet fully inside a uniformly bright stellar disk, the depth equals the covered area fraction. A Jupiter-size planet in front of a Sun-like star removes about 1 % of the light; an Earth removes about 84 parts per million.",
        tryIt:
          "Double the planet radius in the parameter inspector and apply it: the geometric depth estimate grows four-fold; the computed signal also depends on limb darkening and overlap."
      ),
      FieldGuideConcept(
        title: "Limb darkening",
        relation: Text(
          "\(v("I"))(\(v("μ"))) / \(v("I"))(1) = 1 − \(v("u"))\(sub("1"))(1 − \(v("μ"))) − \(v("u"))\(sub("2"))(1 − \(v("μ")))\(sup("2"))"
        ),
        relationLabel:
          "Quadratic limb-darkening law: relative intensity equals one minus u1 times one minus mu, minus u2 times one minus mu squared",
        body:
          "Toward the limb we see higher, cooler layers of the photosphere, so the disk fades at its edge. Here *μ* = cos *θ*, where *θ* is the angle between the local surface normal and the line of sight, and *u*₁, *u*₂ are coefficients fitted for the star and the passband. For a small planet crossing near disk centre, the transit is deeper than the uniform-disk estimate. A chord near the dim limb can instead be shallower.",
        tryIt: "Look at the sky view: the stellar disk dims toward its rim."
      ),
      FieldGuideConcept(
        title: "Impact parameter",
        relation: Text("\(v("b")) = \(v("a")) |cos \(v("i"))| / \(v("R"))\(sub("★"))"),
        relationLabel:
          "Impact parameter equals semi-major axis times the absolute value of cosine of inclination, over stellar radius",
        body:
          "The sky-projected distance of the planet’s path from the stellar centre, in stellar radii, for a circular orbit of radius *a* seen at inclination *i* (90° is edge-on). A larger *b* means a shorter chord; for 1 − *R*ₚ/*R*★ < *b* < 1 + *R*ₚ/*R*★ the planet grazes the limb; beyond that there is no transit.",
        tryIt:
          "Watch the planet's path across the sky view: a chord farther from the disk centre is shorter, and so is the transit."
      ),
      FieldGuideConcept(
        title: "Transit duration",
        relation: Text(
          "\(v("T"))\(sub("14")) ≈ (\(v("P"))/π) arcsin[(\(v("R"))\(sub("★"))/\(v("a"))) √((1 + \(v("k")))\(sup("2")) − \(v("b"))\(sup("2"))) / sin \(v("i"))]"
        ),
        relationLabel:
          "Total duration is approximately P over pi times arcsine of R star over a, times the square root of the difference between the square of one plus k and b squared, over sine i",
        body:
          "First to fourth contact for a circular orbit with period *P*, where *k* = *R*ₚ/*R*★. Around the same star and at fixed *b* and *k*, wider Keplerian orbits are slower, so transits last longer (*T* ∝ *P*^1/3 when *a* ≫ *R*★).",
        tryIt: "Jump to transit and read the ingress and egress off the time axis."
      ),
      FieldGuideConcept(
        title: "Transit timing",
        relation: Text(
          "O − C = \(v("T"))\(sub("obs")) − (\(v("T"))\(sub("0")) + \(v("n"))\(v("P")))"),
        relationLabel:
          "Observed minus computed equals observed mid-transit time minus the quantity T zero plus n times P",
        body:
          "A lone planet on a Keplerian orbit transits on a strict schedule: epoch *n* falls at *T*₀ + *nP*. A moon pulls the planet around their common barycentre, so transits arrive slightly early or late; the O − C diagram records that rhythm.",
        tryIt:
          "Pick an exomoon teaching scenario, let several transits pass and read the O-C history."
      ),
      FieldGuideConcept(
        title: "Eclipsing binaries",
        relation: Text(
          "\(v("δ"))\(sub("sec")) / \(v("δ"))\(sub("pri")) ≈ \(v("S"))\(sub("2")) / \(v("S"))\(sub("1"))"
        ),
        relationLabel:
          "Secondary over primary eclipse depth is approximately the ratio of the stars’ surface brightnesses",
        body:
          "Two stars cover each other twice per orbit. For circular orbits and uniformly bright stellar disks, the same area is hidden at both eclipses, so their depth ratio equals the surface-brightness ratio. Limb darkening can change this relation. *S*₁ belongs to the star hidden at the deeper, primary eclipse (the hotter one), *S*₂ to its companion; in bolometric light *S* ∝ *T*⁴.",
        tryIt: "Choose the Detached binary lab scenario and compare the two eclipse depths."
      ),
    ]
  }
}

/// Sets one concept as a row that opens to its explanation and pointer.
private struct FieldGuideRow: View {
  let concept: FieldGuideConcept

  /// Builds the disclosure with the relation in its label and a spoken label for it.
  var body: some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: 8) {
        Text(bodyText)
        Text("\(Text("Try it.").fontWeight(.semibold)) \(concept.tryIt)")
          .foregroundStyle(Theme.ink)
      }
      .foregroundStyle(Theme.ink2)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: 640, alignment: .leading)
      .padding(.vertical, 8)
      .frame(maxWidth: .infinity, alignment: .leading)
    } label: {
      VStack(alignment: .leading, spacing: 4) {
        Text(concept.title).font(.headline)
        concept.relation
          .font(.equation)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityLabel(concept.relationLabel)
      }
      .foregroundStyle(Theme.ink)
      .multilineTextAlignment(.leading)
    }
  }

  /// Parses the body's inline markdown italics without treating its text as a format string.
  private var bodyText: AttributedString {
    (try? AttributedString(markdown: concept.body)) ?? AttributedString(concept.body)
  }
}
