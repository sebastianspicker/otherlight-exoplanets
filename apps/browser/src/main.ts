/** Starts the browser shell and isolates lifecycle-heavy bootstrap from non-DOM imports. */
import "./presentation/styles/style.css";
import { renderAppShell } from "./presentation/shell/appShell";
import { showFatalAppError } from "./presentation/shell/fatalError";

if (typeof document !== "undefined") {
  renderAppShell(document.getElementById("appShellRoot"));
  // Keep the lifecycle-heavy bootstrap behind the browser guard so Node-based
  // tests can import this entry without creating DOM state.
  // A chunk removed by a newer deploy fails like any other start error.
  void import("./composition/bootstrap")
    .then(({ initApp }) => initApp())
    .catch((err: unknown) => {
      console.error("Fatal: app initialization failed", err);
      showFatalAppError(err);
    });
}
