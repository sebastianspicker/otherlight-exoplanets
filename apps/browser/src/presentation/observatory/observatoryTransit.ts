/** Finds a nearby Education transit estimate without stepping the active runtime. */
import { cloneParams } from "../../domain/model/clone";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { toPreviewScenarioV4 } from "../../application/browserScenarioAdapter";
import { createSimulationV4 } from "../../domain/simulation/v4";

type Probe = ReturnType<typeof createSimulationV4>;

const centerAt = (probe: Probe, tSec: number): number | undefined => {
  const center = probe.step(tSec).timing?.planetTransitCenterSec;
  return center !== undefined && Number.isFinite(center) ? center : undefined;
};

/** Samples around one orbit until a frame knows its transit; an eccentric planet can hide for most of it. */
function anyTransitCenter(probe: Probe, fromSec: number, period: number): number | undefined {
  for (const fraction of [0, 0.5, 0.25, 0.75]) {
    const center = centerAt(probe, fromSec + fraction * period);
    if (center !== undefined) return center;
  }
  for (let index = 1; index < 32; index++) {
    const center = index % 8 === 0 ? undefined : centerAt(probe, fromSec + (period * index) / 32);
    if (center !== undefined) return center;
  }
  return undefined;
}

/** The first transit from `fromSec` on; an absent estimate does not prove that the orbit has none. */
export function findObservatoryTransit(params: BrowserScenarioDraft, fromSec: number): number | undefined {
  const config = toPreviewScenarioV4(cloneParams(params));
  const period = config.bodies.planets[0]?.orbit.period;
  if (!period || !Number.isFinite(period) || !Number.isFinite(fromSec)) return undefined;
  const probe = createSimulationV4(config);
  const known = anyTransitCenter(probe, fromSec, period);
  if (known === undefined) return undefined;
  // Transits repeat with the period up to the pull of a moon, which the step at the estimate resolves.
  const estimate = known + Math.ceil((fromSec - 1 - known) / period) * period;
  return centerAt(probe, estimate) ?? estimate;
}
