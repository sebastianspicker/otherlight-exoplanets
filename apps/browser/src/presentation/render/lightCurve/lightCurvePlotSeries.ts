/**
 * Draws light-curve series and their tick layout.
 */

export type DrawSeriesArgs = {
  ctx: CanvasRenderingContext2D;
  fluxValues: number[];
  timeValues: number[];
  visibleStart: number;
  n: number;
  yOffset: number;
  yScale: number;
  xTimeOffset: number;
  timeScale: number;
  plotW: number;
  color: string;
};

/** Tick values from the first nice tick up to `hi`, by index so a float step does not drift. */
export function computeTickValues(lo: number, hi: number, maxTicks: number): number[] {
  const layout = computeTickLayout(lo, hi, maxTicks);
  if (!layout) return [];
  const count = Math.floor((hi - layout.start) / layout.step + 0.001) + 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => layout.start + i * layout.step);
}

function computeTickLayout(lo: number, hi: number, maxTicks: number): { start: number; step: number } | null {
  const range = hi - lo;
  if (range <= 0 || !Number.isFinite(range)) return null;

  const roughStep = range / Math.max(2, maxTicks);
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;

  let niceStep: number;
  if (normalized <= 1.5) niceStep = magnitude;
  else if (normalized <= 3.5) niceStep = 2 * magnitude;
  else if (normalized <= 7.5) niceStep = 5 * magnitude;
  else niceStep = 10 * magnitude;

  const start = Math.ceil(lo / niceStep) * niceStep;
  return { start, step: niceStep };
}

/** Labels of one axis in one notation: plain decimals, or powers of ten once they would be too long. */
export function formatTickValues(values: readonly number[], range: number): string[] {
  const largest = Math.max(...values.map(Math.abs));
  if (largest < EXPONENTIAL_FROM) {
    const digits = fixedDigitsForRange(range);
    return dropSharedZeros(values.map((value) => value.toFixed(digits)));
  }
  // Enough mantissa digits that ticks one step apart (at least range/10) still read differently.
  const digits = Math.min(15, Math.max(1, Math.ceil(Math.log10(largest / range)) + 1));
  return values.map((value) => (value === 0 ? "0" : value.toExponential(digits)));
}

/** "1.00, 2.00" reads as "1, 2"; the labels of one axis keep the same number of decimals. */
function dropSharedZeros(labels: string[]): string[] {
  let trimmed = labels;
  while (trimmed.length > 0 && trimmed.every((label) => /\.\d*0$/.test(label)))
    trimmed = trimmed.map((label) => label.slice(0, -1).replace(/\.$/, ""));
  return trimmed.map((label) => (Number(label) === 0 ? label.replace("-", "") : label));
}

const EXPONENTIAL_FROM = 1e7;

function fixedDigitsForRange(range: number): number {
  // Ticks are at least range/12 apart (step >= roughStep / 1.5, at most 8 ticks), so print that many decimals.
  if (range < 0.001) return Math.min(15, Math.max(6, Math.ceil(-Math.log10(range / 12)) || 6));
  if (range < 0.01) return 5;
  if (range < 0.1) return 4;
  if (range < 1) return 3;
  if (range < 10) return 2;
  if (range < 100) return 1;
  return 0;
}

/** Strokes the trace; a non-finite flux marks a data gap, which the line must not bridge. */
export function drawLightCurveSeries(args: DrawSeriesArgs): void {
  setupSeriesStroke(args.ctx, args.color);
  const end = args.visibleStart + args.n;
  let runStart = args.visibleStart;
  for (let index = args.visibleStart; index <= end; index++) {
    if (index < end && Number.isFinite(args.fluxValues[index])) continue;
    if (index > runStart) drawContinuousRun({ ...args, visibleStart: runStart, n: index - runStart });
    runStart = index + 1;
  }
  args.ctx.stroke();
}

function setupSeriesStroke(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
}

/** Adds a dot for a sample between two gaps; a path of one point paints nothing. */
export function addLoneSample(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.moveTo(x + 1, y);
  ctx.arc(x, y, 1, 0, 2 * Math.PI);
}

function drawContinuousRun(args: DrawSeriesArgs): void {
  const { ctx, fluxValues, timeValues, visibleStart, n, xTimeOffset, timeScale, yOffset, yScale } = args;
  const xAt = (offset: number): number => xTimeOffset + timeValues[visibleStart + offset] * timeScale;
  if (n === 1) {
    addLoneSample(ctx, xAt(0), yOffset + fluxValues[visibleStart] * yScale);
    return;
  }
  ctx.moveTo(xAt(0), yOffset + fluxValues[visibleStart] * yScale);
  if (n <= args.plotW * 2) {
    for (let i = 1; i < n; i++) ctx.lineTo(xAt(i), yOffset + fluxValues[visibleStart + i] * yScale);
    return;
  }
  // More samples than pixels: keep the extremes of each chunk, so a one-sample dip stays visible.
  forEachChunk(args, (start, limit) => {
    const chunk = collectChunkExtrema(args, start, limit);
    if (chunk) drawChunkExtrema(ctx, xAt(Math.floor((start + limit - 1) / 2)), chunk, yOffset, yScale);
  });
}

type ChunkExtrema = {
  min: number;
  max: number;
  minIdx: number;
  maxIdx: number;
};

function forEachChunk(args: DrawSeriesArgs, visit: (start: number, limit: number) => void): void {
  const step = Math.max(1, Math.floor(args.n / args.plotW));
  for (let i = 1; i < args.n; i += step) {
    visit(i, Math.min(args.n, i + step));
  }
}

function collectChunkExtrema(args: DrawSeriesArgs, start: number, limit: number): ChunkExtrema | null {
  const chunk: ChunkExtrema = {
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    minIdx: -1,
    maxIdx: -1,
  };
  for (let j = start; j < limit; j++) {
    const value = args.fluxValues[args.visibleStart + j];
    recordChunkValue(chunk, value, j);
  }
  return chunk.minIdx !== -1 && chunk.maxIdx !== -1 ? chunk : null;
}

function recordChunkValue(chunk: ChunkExtrema, value: number, index: number): void {
  if (value < chunk.min) {
    chunk.min = value;
    chunk.minIdx = index;
  }
  if (value > chunk.max) {
    chunk.max = value;
    chunk.maxIdx = index;
  }
}

function drawChunkExtrema(
  ctx: CanvasRenderingContext2D,
  x: number,
  chunk: ChunkExtrema,
  yOffset: number,
  yScale: number,
): void {
  if (chunk.minIdx <= chunk.maxIdx) {
    ctx.lineTo(x, yOffset + chunk.min * yScale);
    ctx.lineTo(x, yOffset + chunk.max * yScale);
    return;
  }
  ctx.lineTo(x, yOffset + chunk.max * yScale);
  ctx.lineTo(x, yOffset + chunk.min * yScale);
}
