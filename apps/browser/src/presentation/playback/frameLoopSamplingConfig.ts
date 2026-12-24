/** Shared numeric policy for fixed-window frame sampling. */
export const FIXED_PLOT_SAMPLE_COUNT = 256;
/** Samples across a whole binary orbit: an eclipse is a small part of it and needs a smooth outline. */
export const BINARY_PLOT_SAMPLE_COUNT = 1024;
/** The plot keeps at least the finest computed window; a smaller store would drop its beginning. */
export const PLOT_CAPACITY = 2 * BINARY_PLOT_SAMPLE_COUNT;
export const FIXED_PLOT_MIN_HALF_WINDOW_SEC = 6 * 3600;

export function finitePositive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
