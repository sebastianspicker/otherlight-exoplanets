/**
 * Puts the sky view and the light curve on one horizontal time axis.
 *
 * Near a transit the planet moves almost evenly across the sky, so its position can stand for the
 * time. The sky view is turned until the planet moves to the right and scaled until one second on
 * the plot is the distance the planet covers in it. This changes the drawing only, never the model.
 */

/** What the alignment needs to know about one transit; lengths in metres, times in seconds. */
export type TransitTrack = {
  centreSec: number;
  ingressSec: number;
  egressSec: number;
  /** Sky speed at mid-transit [m/s]. */
  speed: number;
  /** Direction of motion on the sky at mid-transit [rad], turned to the right in the view. */
  viewAngle: number;
  /** Position along the motion at mid-transit, measured from the star's centre. */
  along: number;
  /** Largest gap between the planet and its time on the axis from first to last contact. */
  mismatch: number;
};

/** The horizontal scale of the plot under the sky view, in CSS pixels. */
export type PlotTimeAxis = { tMin: number; tMax: number; pxPerSec: number; xAtZero: number; plotW: number };

/** The scale and guides the sky view takes over from the plot. */
export type SharedTimeAxis = {
  pixelsPerUnit: number;
  starX: number;
  contactX: number[];
  cursorX: number;
};

export type SkyView = { viewAngle: number; shared?: SharedTimeAxis };

/** A planet further than this from its time on the axis would point at the wrong moment. */
const MAX_MISMATCH_OF_WIDTH = 0.01;

type SkyPosition = { x: number; y: number };

/** Distance covered along the direction of motion. */
const alongMotion = ({ x, y }: SkyPosition, angle: number): number =>
  x * Math.cos(angle) + y * Math.sin(angle);

export function transitTrack(args: {
  centreSec: number;
  ingressSec: number;
  egressSec: number;
  velocity: SkyPosition;
  positionAt: (tSec: number) => SkyPosition;
}): TransitTrack | undefined {
  const { centreSec, ingressSec, egressSec, velocity, positionAt } = args;
  const speed = Math.hypot(velocity.x, velocity.y);
  if (!(speed > 0) || !(egressSec > ingressSec)) return undefined;
  const viewAngle = Math.atan2(velocity.y, velocity.x);
  const along = alongMotion(positionAt(centreSec), viewAngle);
  // The path bends away from the even motion on both sides, so the gap is largest at the contacts.
  const gapAt = (tSec: number): number =>
    Math.abs(alongMotion(positionAt(tSec), viewAngle) - along - speed * (tSec - centreSec));
  const mismatch = Math.max(gapAt(ingressSec), gapAt(egressSec));
  if (!Number.isFinite(mismatch)) return undefined;
  return { centreSec, ingressSec, egressSec, speed, viewAngle, along, mismatch };
}

/** The shared scale, or undefined when the orbit curves too much for one axis. */
export function sharedTimeAxis(
  track: TransitTrack,
  axis: PlotTimeAxis,
  tSec: number,
): SharedTimeAxis | undefined {
  const pixelsPerUnit = axis.pxPerSec / track.speed;
  if (!(pixelsPerUnit > 0) || track.mismatch * pixelsPerUnit > MAX_MISMATCH_OF_WIDTH * axis.plotW)
    return undefined;
  const xOf = (time: number): number => axis.xAtZero + time * axis.pxPerSec;
  return {
    pixelsPerUnit,
    starX: xOf(track.centreSec) - track.along * pixelsPerUnit,
    contactX: [xOf(track.ingressSec), xOf(track.egressSec)],
    cursorX: xOf(tSec),
  };
}
