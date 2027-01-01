/** Places the drawn bodies relative to the star and lists the outlines that cover it. */
import type { BrowserRenderSignals } from "../frames";
import { appendBodyOcculter } from "./nativeBodySilhouette";
import { skyVelocity } from "./nativeEngineTiming";
import type { NativeBodyState, NativeSnapshot } from "./nativeModel";
import type { EducationScenarioV4 } from "./types";

type RelativeSky = { x: number; y: number; z: number };

type VisualBodies = {
  planet?: NativeBodyState;
  moon?: NativeBodyState;
  planetSky?: RelativeSky;
  moonSky?: RelativeSky;
  planetSkyVelocity?: RelativeSky;
  moonSkyVelocity?: RelativeSky;
};

function relativeSky(
  body: NativeBodyState | undefined,
  starRef: NativeBodyState | undefined,
): RelativeSky | undefined {
  if (!body || !starRef) return undefined;
  return {
    x: body.sky.x - starRef.sky.x,
    y: body.sky.y - starRef.sky.y,
    z: body.sky.z - starRef.sky.z,
  };
}

export function visualBodiesFromSnapshot(snap: NativeSnapshot): VisualBodies {
  const starRef = snap.stars[0];
  const planet = snap.planets[0] ?? snap.stars[1];
  const moon = snap.moons[0];
  return {
    planet,
    moon,
    planetSky: relativeSky(planet, starRef),
    moonSky: relativeSky(moon, starRef),
    planetSkyVelocity: planet && starRef ? skyVelocity(planet, starRef, snap.observerDir) : undefined,
    moonSkyVelocity: moon && starRef ? skyVelocity(moon, starRef, snap.observerDir) : undefined,
  };
}

export function occulterGeometryFromVisualBodies(
  config: EducationScenarioV4,
  visual: VisualBodies,
): BrowserRenderSignals["occulterGeometry"] {
  const occulterGeometry: BrowserRenderSignals["occulterGeometry"] = [];
  const planetLabel = visual.planet?.kind === "star" ? "star" : "planet";
  appendBodyOcculter(occulterGeometry, config, visual.planet, visual.planetSky, planetLabel);
  appendBodyOcculter(occulterGeometry, config, visual.moon, visual.moonSky, "moon");
  return occulterGeometry;
}
