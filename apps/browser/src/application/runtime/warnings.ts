/**
 * Maps collected warnings into the UI warning text: one plain sentence per limit, with the
 * technical wording available separately.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { collectParamWarnings } from "../../domain/simulation/validation";

/** Plain wording for the limits whose technical message needs astronomy background. */
const PLAIN_TEXT: Readonly<Record<string, string>> = {
  HILL_FIT_OUT_OF_DOMAIN:
    "The rule for stable moon orbits does not cover this system, so the model cannot say whether the moon would stay.",
  MOON_ROCHE_LIMIT: "The moon is so close that the planet's tides would pull a real moon apart.",
  MOON_APO_OUTSIDE_HILL:
    "At its furthest point the moon is beyond the planet's gravitational reach and would probably escape.",
  MOON_BEYOND_HILL_STABILITY: "The moon's orbit is so wide that it may not stay bound to the planet.",
  PLANET_PERIA_INSIDE_STAR: "At its closest point the planet would touch the star.",
  PLANET_LARGER_THAN_STAR: "The planet is at least as large as its star, which is not realistic.",
  MOON_PERIA_INSIDE_PLANET: "At its closest point the moon would touch the planet.",
  MOON_LARGER_THAN_PLANET: "The moon is at least as large as its planet, which is not realistic.",
};

/** The messages of the highest severity level. */
function shownWarnings(p: BrowserScenarioDraft): ReturnType<typeof collectParamWarnings> {
  const msgs = collectParamWarnings(p);
  const warns = msgs.filter((m) => m.severity === "warn");
  return warns.length > 0 ? warns : msgs.filter((m) => m.severity === "info");
}

export function uiWarningText(p: BrowserScenarioDraft): string | undefined {
  const shown = shownWarnings(p);
  if (!shown.length) return undefined;
  // Messages are full sentences; join them as prose rather than with "; ".
  return `Model limit: ${shown.map((m) => PLAIN_TEXT[m.code] ?? asSentence(m.message)).join(" ")}`;
}

/** The technical wording, when the plain text above replaces it. */
export function uiWarningDetail(p: BrowserScenarioDraft): string | undefined {
  const shown = shownWarnings(p);
  if (!shown.some((m) => PLAIN_TEXT[m.code])) return undefined;
  return shown.map((m) => asSentence(m.message)).join(" ");
}

function asSentence(message: string): string {
  const trimmed = message.trim();
  return /[.!?)]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}
