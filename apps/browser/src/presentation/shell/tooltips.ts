/** A click on the tooltip of a label counts as a click on the label, which would toggle its control. */
function ignoreClickOnTooltip(event: MouseEvent): void {
  // A click without a pointer, such as `label.click()`, has no position to compare.
  if (event.detail === 0) return;
  const label = event.target;
  if (!(label instanceof HTMLLabelElement) || label.dataset.tooltip === undefined) return;
  const { left, right, top, bottom } = label.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  if (x < left || x > right || y < top || y > bottom) event.preventDefault();
}

/** Lets Escape close the CSS tooltips, which otherwise stay as long as their control has the focus. */
export function wireTooltipDismissal(signal: AbortSignal): void {
  const root = document.documentElement;
  const dismiss = (event: KeyboardEvent): void => {
    if (event.key === "Escape") root.dataset.tooltipsDismissed = "";
  };
  const allow = (): void => {
    delete root.dataset.tooltipsDismissed;
  };
  document.addEventListener("keydown", dismiss, { signal });
  document.addEventListener("click", ignoreClickOnTooltip, { signal });
  document.addEventListener("focusin", allow, { signal });
  document.addEventListener(
    "pointerover",
    (event) => {
      // Moving within the same control keeps its tooltip closed.
      const from = (event.relatedTarget as Element | null)?.closest?.("[data-tooltip]");
      const to = (event.target as Element | null)?.closest?.("[data-tooltip]");
      if (to !== from) allow();
    },
    { signal },
  );
}
