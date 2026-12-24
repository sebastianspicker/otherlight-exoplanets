/**
 * Switches between the dark theme and the light projector view. The choice lives in the address only,
 * so a teacher can share a link and nothing is stored in the browser.
 */
import { setFigureTheme } from "../render/canvas/figureInk";

const PARAMETER = "view";
const PROJECTOR = "projector";

const isProjectorAddress = (): boolean =>
  new URLSearchParams(window.location.search).get(PARAMETER) === PROJECTOR;

function writeAddress(projector: boolean): void {
  const url = new URL(window.location.href);
  if (projector) url.searchParams.set(PARAMETER, PROJECTOR);
  else url.searchParams.delete(PARAMETER);
  try {
    window.history.replaceState(null, "", url);
  } catch {
    // History can be unavailable in embedded contexts; the view still switches.
  }
}

function applyTheme(projector: boolean): void {
  const root = document.documentElement;
  if (projector) root.dataset.theme = PROJECTOR;
  else delete root.dataset.theme;
  setFigureTheme(projector ? "projector" : "dark");
  const ground = getComputedStyle(root).getPropertyValue("--ground").trim();
  if (ground) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", ground);
  document.getElementById("projectorBtn")?.setAttribute("aria-pressed", String(projector));
}

export function wireProjectorView(repaint: () => void, signal: AbortSignal): void {
  const show = (projector: boolean): void => {
    applyTheme(projector);
    repaint();
  };
  document.getElementById("projectorBtn")?.addEventListener(
    "click",
    () => {
      const next = !isProjectorAddress();
      writeAddress(next);
      show(next);
    },
    { signal },
  );
  window.addEventListener("popstate", () => show(isProjectorAddress()), { signal });
  show(isProjectorAddress());
}
