// Shares the Browser V4 stellar-disk grids: the resolution clamp, the midpoint chord grid, and the
// Cartesian grid of the uniform-disk hard-occulter integrator.
import Foundation

/// Stellar-disk sampling helpers mirroring the Browser `occulterCircle.ts` `clampGridRes`,
/// `diskMidpoint.ts` `integrateDiskMidpoint`, and `transitTransmission.ts`.
enum DiskIntegration {
  /// The Browser's `DEFAULT_TRANSIT_GRID_RES`, used by every disk integrator.
  static let defaultResolution = 220

  /// Mirrors the Browser `clampGridRes`: a finite authored value is floored, an absent or
  /// non-finite one takes `defaultResolution`, and the result is clamped to
  /// `[60, 1024]`. Non-positive values are not rejected; they clamp up to 60.
  static func resolution(_ raw: Double?) -> Int {
    let value = raw.flatMap { $0.isFinite ? $0 : nil } ?? Double(defaultResolution)
    return Int(max(60, min(1024, value.rounded(.down))))
  }

  /// One row of the chord grid: its height, half-chord, cell width, and cell area.
  struct ChordRow {
    let y: Double
    let xMax: Double
    let dx: Double
    let area: Double
    let resolution: Int
    fileprivate let y2: Double
    fileprivate let r2: Double

    /// Returns the centre of a cell.
    func x(_ column: Int) -> Double { -xMax + (Double(column) + 0.5) * dx }

    /// Returns `mu` at a sky-plane x of this row.
    func mu(_ x: Double) -> Double { sqrt(max(0, 1 - (x * x + y2) / r2)) }

    /// Returns, sorted by their start, column ranges holding every cell whose centre can lie
    /// within `reach` of one of the points; the ranges may overlap and are padded.
    func columns(within discs: [(x: Double, y: Double, reach: Double)]) -> [Range<Int>] {
      let count = Double(resolution)
      let ranges: [Range<Int>] = discs.compactMap { disc in
        let reach = disc.reach * (1 + 1e-9)
        let height = abs(y - disc.y)
        guard height < reach else { return nil }
        let half = sqrt((reach - height) * (reach + height))
        let first = ((disc.x - half + xMax) / dx - 0.5).rounded(.down) - 1
        let end = ((disc.x + half + xMax) / dx - 0.5).rounded(.up) + 2
        let lower = Int(max(0, min(count, first)))
        let upper = Int(max(0, min(count, end)))
        return lower < upper ? lower..<upper : nil
      }
      return ranges.sorted { $0.lowerBound < $1.lowerBound }
    }
  }

  /// Visits every row of the Browser `integrateDiskMidpoint` chord grid of a star.
  ///
  /// Row `iy` sits at `y = −R + (iy + 0.5) dy` with `dy = 2R / N`, rows without a positive
  /// half-chord are skipped, and each row is split into N cells of width `dx = 2 x_max / N` and
  /// area `dx · dy`.
  static func forEachChordRow(starRadius: Double, resolution: Int, _ visit: (ChordRow) -> Void) {
    let dy = 2 * starRadius / Double(resolution)
    let r2 = starRadius * starRadius
    for iy in 0..<resolution {
      let y = -starRadius + (Double(iy) + 0.5) * dy
      let y2 = y * y
      let xMax = sqrt(max(0, r2 - y2))
      guard xMax > 0 else { continue }
      let dx = 2 * xMax / Double(resolution)
      visit(
        ChordRow(
          y: y, xMax: xMax, dx: dx, area: dx * dy, resolution: resolution, y2: y2, r2: r2))
    }
  }

  /// Visits every cell of the chord grid, rows outer and chords inner.
  ///
  /// The visitor receives the cell centre, its `mu`, and its area, so callers keep the Browser's
  /// `weighted = intensity · area` order.
  static func forEachChordCell(
    starRadius: Double, resolution: Int,
    _ visit: (_ x: Double, _ y: Double, _ mu: Double, _ area: Double) -> Void
  ) {
    forEachChordRow(starRadius: starRadius, resolution: resolution) { row in
      for ix in 0..<row.resolution {
        let x = row.x(ix)
        visit(x, row.y, row.mu(x), row.area)
      }
    }
  }

  /// Returns the visible fraction of a uniform stellar disk behind opaque circles, as the Browser
  /// `fluxStarWithTransmissiveOcculters` evaluates it without a limb-darkening law.
  ///
  /// Unpatched circular occulters that do not overlap each other use analytic overlap, resolving
  /// arbitrarily small disks, and their losses add up.
  /// Otherwise the N×N Cartesian grid spans `[−R, R]²` with `step = 2R / N`, N the clamped `gridRes` with
  /// default 220 and minimum 60; cells outside the disk are skipped. The intensity is the
  /// "multiply" patch factor (cells with a non-positive one are skipped), a cell is blocked when
  /// `hypot(x − dx, y − dy) <= r` for any occulter, and the result is `clamp01(ΣI·T / ΣI)`, or 1
  /// for a degenerate star or a non-positive or non-finite sum.
  static func uniformDiskHardOcculterFlux(
    starRadius: Double, occulters: [(x: Double, y: Double, radius: Double)],
    patches: [StellarSurface.PreparedPatch], gridResolution: Double?
  ) -> Double {
    guard starRadius.isFinite, starRadius > 0 else { return 1 }
    let circles = reachingCircles(occulters, starRadius: starRadius)
    guard !circles.isEmpty else { return 1 }
    if patches.isEmpty, areMutuallyDisjoint(circles) {
      let area = circles.reduce(0.0) { sum, circle in
        sum
          + CircularOccultation.overlapArea(
            radius: 1, circle.radius / starRadius,
            separation: hypot(circle.x, circle.y) / starRadius)
      }
      return min(1, max(0, 1 - area / .pi))
    }
    let count = resolution(gridResolution)
    let step = 2 * starRadius / Double(count)
    let half = 0.5 * step
    let r2 = starRadius * starRadius
    var sumI = 0.0
    var sumIT = 0.0
    for iy in 0..<count {
      let y = -starRadius + half + Double(iy) * step
      let y2 = y * y
      for ix in 0..<count {
        let x = -starRadius + half + Double(ix) * step
        guard x * x + y2 <= r2 else { continue }
        let intensity =
          patches.isEmpty ? 1 : StellarSurface.patchFactor(x: x, y: y, prepared: patches)
        guard intensity.isFinite, intensity > 0 else { continue }
        sumI += intensity
        if !circles.contains(where: { hypot(x - $0.x, y - $0.y) <= $0.radius }) {
          sumIT += intensity
        }
      }
    }
    guard sumI > 0, sumI.isFinite, sumIT.isFinite else { return 1 }
    return min(1, max(0, sumIT / sumI))
  }

  /// Mirrors the Browser `limbDarkenedCircleVisibility`: the visible fraction of a quadratically
  /// limb-darkened star of radius 1 behind one opaque circle of radius `p` centred `d` from the
  /// star's centre (stellar radii). The hidden flux is the radial integral of `I(rho) 2 rho kappa`,
  /// kappa being the half-angle of the ring inside the circle, over the circle's radial span, split
  /// at `rho = p - d` and sampled with the same cosine map and count as the Browser.
  static func limbDarkenedCircleVisibility(p: Double, d: Double, u1: Double, u2: Double) -> Double {
    guard p > 0, d >= 0, d < 1 + p else { return 1 }
    let fullyInside: (Double) -> Double = { _ in .pi }
    let total = radialSegment(0, 1, u1: u1, u2: u2, kappa: fullyInside)
    guard total > 0 else { return 1 }
    let lo = max(0, d - p)
    let hi = min(1, d + p)
    let inner = min(hi, max(lo, p - d))
    let blocked =
      radialSegment(lo, inner, u1: u1, u2: u2, kappa: fullyInside)
      + radialSegment(inner, hi, u1: u1, u2: u2) { rho in
        guard rho > p - d else { return .pi }
        return acos(max(-1, min(1, (rho * rho + d * d - p * p) / (2 * rho * d))))
      }
    return min(1, max(0, 1 - blocked / total))
  }

  /// The Browser `limbDarkenedCircleTransit.ts` sample count per radial segment.
  private static let radialSamples = 256

  /// Integrates `I(rho) 2 rho kappa(rho)` over `[lo, hi]` with `rho = c - h cos t`.
  private static func radialSegment(
    _ lo: Double, _ hi: Double, u1: Double, u2: Double, kappa: (Double) -> Double
  ) -> Double {
    guard hi > lo else { return 0 }
    let c = (lo + hi) / 2
    let h = (hi - lo) / 2
    let dt = Double.pi / Double(radialSamples)
    var sum = 0.0
    for k in 0..<radialSamples {
      let t = (Double(k) + 0.5) * dt
      let rho = c - h * cos(t)
      let mu = sqrt(max(0, 1 - rho * rho))
      let intensity = QuadraticLimbDarkening.intensity(mu: mu, u1: u1, u2: u2)
      sum += intensity * 2 * rho * kappa(rho) * h * sin(t)
    }
    return sum * dt
  }

  /// Mirrors the Browser `areMutuallyDisjoint`: circles that do not overlap each other in the sky block
  /// separate parts of the star.
  static func areMutuallyDisjoint(_ circles: [(x: Double, y: Double, radius: Double)]) -> Bool {
    circles.indices.allSatisfy { index in
      circles[..<index].allSatisfy {
        hypot($0.x - circles[index].x, $0.y - circles[index].y)
          >= $0.radius + circles[index].radius
      }
    }
  }

  /// Keeps the valid hard disks that can block a cell of the star.
  ///
  /// A circle farther than `R + r` (with a rounding margin) blocks no cell, and without any
  /// blocked cell `ΣI·T` equals `ΣI` exactly, so dropping it cannot change the result.
  private static func reachingCircles(
    _ occulters: [(x: Double, y: Double, radius: Double)], starRadius: Double
  ) -> [(x: Double, y: Double, radius: Double)] {
    occulters.filter {
      $0.x.isFinite && $0.y.isFinite && $0.radius.isFinite && $0.radius > 0
        && hypot($0.x, $0.y) <= (starRadius + $0.radius) * (1 + 1e-12)
    }
  }
}
