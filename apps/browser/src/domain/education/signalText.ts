/** A lesson value as a learner reads it: four significant digits, or whole seconds. */
export function signalText(value: number | undefined, unit?: string): string {
  if (value === undefined || !Number.isFinite(value)) return "not available";
  if (unit === "s") return `${Math.round(value)} s`;
  return String(Number(value.toPrecision(4)));
}
