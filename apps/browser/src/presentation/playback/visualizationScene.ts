/** Builds and updates the rendered orbital-scene view from simulation output. */
//
// Scene-view didactic overlay builder that constructs geometric annotations
// (chord lines, contact points, badges) for the transit scene canvas.

import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { LightCurveBadge } from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneDidacticOverlayState, SceneGhostGeometry } from "../render/sky/sceneTypes";
import type { LabScene } from "./labSceneTypes";
import {
  sceneTransitPaths,
  sceneFeatureBadges,
  sceneMutualOverlapBadges,
  sceneOccultedPatchBadges,
  sceneBarycenterPoint,
  scenePhysicsBadges,
  sceneTimingBadges,
  sceneVisibilityBadges,
} from "./visualizationSceneHelpers";

export function buildSceneDidacticOverlay(args: {
  params: BrowserScenarioDraft;
  step: SimulationFrame;
  tSec: number;
  ghosts?: SceneGhostGeometry[];
  extraBadges?: LightCurveBadge[];
  /** In a guided lab only what the current phase asks about is labelled. */
  lab?: LabScene;
}): SceneDidacticOverlayState {
  const { params, step, tSec, ghosts = [], extraBadges = [], lab } = args;
  const overlay: SceneDidacticOverlayState = { lines: [], points: [], badges: [], ghosts };
  const planet = step.renderSignals.occulterGeometry.find((item) => item.body === "planet");
  const moon = step.renderSignals.occulterGeometry.find((item) => item.body === "moon");

  const paths = sceneTransitPaths(params, step, planet, moon);
  overlay.lines?.push(...paths.lines);
  if (lab) {
    if (lab.marksContacts) overlay.points?.push(...paths.points);
    if (!lab.covered) overlay.badges?.push(...sceneTimingBadges(step));
    for (const badge of extraBadges) overlay.badges?.push({ label: badge.label, color: badge.color });
    return overlay;
  }
  overlay.points?.push(...paths.points);
  overlay.badges?.push(...sceneOccultedPatchBadges(params, planet, step.tObsSec));
  overlay.badges?.push(...sceneVisibilityBadges(step));
  overlay.badges?.push(...sceneFeatureBadges(params));

  const barycenterPoint = sceneBarycenterPoint(params, planet, moon);
  if (barycenterPoint) overlay.points?.push(barycenterPoint);

  overlay.badges?.push(...sceneTimingBadges(step));
  overlay.badges?.push(...sceneMutualOverlapBadges(planet, moon));
  overlay.badges?.push(...scenePhysicsBadges(step));
  for (const badge of extraBadges) overlay.badges?.push({ label: badge.label, color: badge.color });
  overlay.badges?.push({ label: `t=${tSec.toFixed(0)} s`, color: "#adb5bd" });
  return overlay;
}

export function createGhostGeometry(
  label: string,
  geometry: SimulationFrame["renderSignals"]["occulterGeometry"],
  color: string,
): SceneGhostGeometry {
  return {
    label,
    color,
    geometry: geometry.map((item) => ({ ...item })),
  };
}
