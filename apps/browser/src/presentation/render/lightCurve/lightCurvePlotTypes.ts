/**
 * Defines the light-curve plot options, samples, and overlay types.
 */
export type LightCurvePlotOptions = {
  yQuantiles?: { lo: number; hi: number };
  yPadFrac?: number;
  manualYRange?: { lo: number; hi: number };
  showUnityBaseline?: boolean;
  title?: string;
  trackingMode?: "fixed" | "dynamic" | "live";
  /** The plotted samples are the computed curve of model A, so an A/B comparison need not draw it twice. */
  showsModelA?: boolean;
  /** Samples the live view shows; a time window would hold very different counts at each speed. */
  liveWindowSamples?: number;
};

export type ResolvedLightCurvePlotOptions = Omit<Required<LightCurvePlotOptions>, "manualYRange"> & {
  manualYRange?: { lo: number; hi: number };
};

export type LightCurveSample = {
  t: number;
  flux: number;
};

export type LightCurveOverlayPoint = {
  t: number;
  flux: number;
};

export type LightCurveOverlaySeries = {
  id: string;
  label: string;
  color: string;
  samples: LightCurveOverlayPoint[];
  style?: "solid" | "dashed" | "dotted";
  width?: number;
  alpha?: number;
  includeInLegend?: boolean;
  includeInRange?: boolean;
};

export type LightCurveMarker = {
  id: string;
  tSec: number;
  label: string;
  color?: string;
  kind?: "event" | "timing" | "compare" | "contact";
  emphasized?: boolean;
  align?: "top" | "bottom";
};

export type LightCurveWindowOverlay = {
  id: string;
  startSec: number;
  endSec: number;
  color: string;
  alpha?: number;
  label?: string;
};

export type LightCurveBadge = {
  label: string;
  color: string;
};

type LightCurveInsetSeries = {
  label: string;
  color: string;
  samples: LightCurveOverlayPoint[];
};

export type LightCurveComparisonInset = {
  title: string;
  series: LightCurveInsetSeries[];
};

export type LightCurveHistoryState = {
  capacity: number;
  flux: number[];
  t: number[];
  startIndex: number;
};
