/**
 * Canvas colours and type for the sky view and the plots.
 *
 * The sky is black in both themes because it depicts light against the sky; the plots sit on the
 * page ground and follow the theme. Values come from `palette.ts`, generated from
 * `design/palette.json`. Callers pass semantic colours; `inkFor` gives each its role on a surface.
 */
import { PALETTE } from "./palette";

export type InkSurface = "figure" | "plate";
export type FigureTheme = keyof typeof PALETTE;

export type FigureInk = {
  paper: string;
  ink: string;
  ink2: string;
  ink3: string;
  frame: string;
  grid: string;
  traceA: string;
  traceB: string;
  measured: string;
  chip: string;
};

const figureInkOf = (theme: FigureTheme): FigureInk => {
  const roles = PALETTE[theme];
  return {
    paper: roles.ground,
    ink: roles.ink,
    ink2: roles.ink2,
    ink3: roles.ink3,
    frame: roles.lineStrong,
    grid: roles.line,
    traceA: roles.modelA,
    traceB: roles.modelB,
    measured: roles.starInk,
    chip: roles.ground,
  };
};

const FIGURES: Record<FigureTheme, FigureInk> = {
  dark: figureInkOf("dark"),
  projector: figureInkOf("projector"),
};

/** The sky view, the same in both themes. */
export const PLATE_INK = {
  sky: PALETTE.dark.sky,
  star: PALETTE.dark.star,
  ink: PALETTE.dark.skyInk,
  ink3: PALETTE.dark.skyInk3,
  line: PALETTE.dark.skyLine,
  traceA: PALETTE.dark.skyA,
  traceB: PALETTE.dark.skyB,
} as const;

const FIGURE_FONTS = {
  mono: '"Atkinson Hyperlegible Mono", ui-monospace, "SF Mono", Menlo, monospace',
  sans: '"Atkinson Hyperlegible Next", system-ui, sans-serif',
  serif: '"STIX Two Text", "STIX Two", Georgia, serif',
} as const;

/** Canvas text has to grow with the page in the projector view. */
const TEXT_SCALE: Record<FigureTheme, number> = { dark: 1, projector: 1.25 };

let currentTheme: FigureTheme = "dark";

/** Selects the theme for the next draw; callers repaint afterwards. */
export function setFigureTheme(theme: FigureTheme): void {
  currentTheme = theme;
}

/** Figure ink, read at draw time. */
export function figureInk(): FigureInk {
  return FIGURES[currentTheme];
}

/** A length that belongs to text, such as a row height, at the current text scale. */
export function figureText(px: number): number {
  return px * TEXT_SCALE[currentTheme];
}

/** A canvas font at the current text scale. */
export function figureFont(px: number, family: keyof typeof FIGURE_FONTS = "sans", style = ""): string {
  return `${style ? `${style} ` : ""}${figureText(px)}px ${FIGURE_FONTS[family]}`;
}

type InkRole = "traceA" | "traceB" | "measured" | "ink2" | "ink3";

/* The colours callers author, by meaning: hue is kept for models A and B and for measured light. */
const ROLE_OF: ReadonlyMap<string, InkRole> = new Map([
  ["#9ddcff", "traceA"],
  ["#4cc9f0", "traceA"],
  ["#f3cf87", "traceB"],
  ["#ffb703", "measured"],
  ["#ffd166", "ink2"],
  ["#f4a261", "ink2"],
  ["#fb8500", "ink2"],
  ["#f28482", "ink2"],
  ["#cdb4db", "ink2"],
  ["#90be6d", "ink2"],
  ["#8ecae6", "ink2"],
  ["#ef476f", "ink3"],
  ["rgba(239,71,111,1)", "ink3"],
  ["#adb5bd", "ink3"],
  ["#a3adbd", "ink3"],
  ["#a9b2c3", "ink3"],
]);

const PLATE_ROLES: Record<InkRole, string> = {
  traceA: PLATE_INK.traceA,
  traceB: PLATE_INK.traceB,
  measured: PLATE_INK.star,
  ink2: PLATE_INK.ink,
  ink3: PLATE_INK.ink3,
};

const normalize = (color: string): string => color.toLowerCase().replace(/\s+/g, "");

/** Translate a caller's semantic color for the surface it is drawn on. */
export function inkFor(color: string, surface: InkSurface): string {
  const role = ROLE_OF.get(normalize(color));
  if (!role) return color;
  return surface === "plate" ? PLATE_ROLES[role] : figureInk()[role];
}
