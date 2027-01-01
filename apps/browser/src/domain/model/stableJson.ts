/** Compares plain data by content. */

const sortedKeys = (_key: string, value: unknown): unknown =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

/** JSON that does not depend on the order of the keys; absent and undefined members are equal. */
export const stableJson = (value: unknown): string => JSON.stringify(value, sortedKeys) ?? "";
