/** Changes the planet's radius together with the atmosphere that sits on it. */
import type { BrowserScenarioDraft } from "./types";

/**
 * Atmosphere base radii are absolute lengths. Left alone, they would keep a shrunken planet as large
 * as before, because the opaque core reaches up to the lowest layer.
 */
export function setPlanetRadius(params: BrowserScenarioDraft, radius: number): void {
  const scale = radius / params.planet.r;
  params.planet.r = radius;
  if (!(Number.isFinite(scale) && scale > 0) || scale === 1) return;
  const photometry = params.star.photometry;
  const rt = photometry?.atmosphereRT;
  if (rt?.layers && (rt.target ?? "planet") === "planet") {
    rt.layers = rt.layers.map((layer) => ({ ...layer, r0: layer.r0 * scale }));
  }
  const halo = photometry?.atmosphereTransmission;
  if (halo?.r0 && (halo.target ?? "planet") === "planet") halo.r0 *= scale;
}
