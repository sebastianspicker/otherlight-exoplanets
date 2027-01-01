/** Keeps the brightness of the whole star, which occulted light is compared with. */

// It depends only on the star radius, grid, limb darkening and patch list. Static patches keep the
// config's array (evolving ones get a new array per time), so it is integrated once per scenario
// instead of once per in-transit sample.
const NO_PATCHES: object = {};
const totals = new WeakMap<object, Map<string, number>>();

/** The disk total for a patch list and everything else that `key` names. */
export function diskReferenceTotal(
  patches: object | undefined,
  key: readonly unknown[],
  integrate: () => number,
): number {
  const owner = patches ?? NO_PATCHES;
  const known = totals.get(owner) ?? new Map<string, number>();
  totals.set(owner, known);
  const name = JSON.stringify(key);
  const total = known.get(name) ?? integrate();
  known.set(name, total);
  return total;
}
