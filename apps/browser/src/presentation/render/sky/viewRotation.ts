/** Turns sky-plane geometry for display, so that the transiting body moves from left to right. */
import type { RenderOcculterGeometry } from "../../../domain/simulation/frames";
import type { SceneDidacticOverlayState, SceneGhostGeometry } from "./sceneTypes";

type Point = { x: number; y: number };

/** Turns a point clockwise by `angle`, so that the direction `angle` points along +x. */
function rotatePoint<T extends Point>(point: T, angle: number): T {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { ...point, x: point.x * c + point.y * s, y: point.y * c - point.x * s };
}

/** Moves the centre and turns the body's own axis with it. */
export function rotateGeometry<T extends RenderOcculterGeometry | SceneGhostGeometry["geometry"][number]>(
  geometry: T,
  angle: number,
): T {
  const center = rotatePoint(geometry.center, angle);
  return "angle" in geometry
    ? { ...geometry, center, angle: geometry.angle - angle }
    : { ...geometry, center };
}

export function rotateOverlay(
  overlay: SceneDidacticOverlayState | undefined,
  angle: number,
): SceneDidacticOverlayState | undefined {
  if (!overlay || angle === 0) return overlay;
  return {
    ...overlay,
    points: overlay.points?.map((point) => rotatePoint(point, angle)),
    lines: overlay.lines?.map((line) => {
      const start = rotatePoint({ x: line.x1, y: line.y1 }, angle);
      const end = rotatePoint({ x: line.x2, y: line.y2 }, angle);
      return { ...line, x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    }),
    ghosts: overlay.ghosts?.map((ghost) => ({
      ...ghost,
      geometry: ghost.geometry.map((geometry) => rotateGeometry(geometry, angle)),
    })),
  };
}
