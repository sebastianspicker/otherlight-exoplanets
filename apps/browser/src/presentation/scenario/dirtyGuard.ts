/**
 * Guards unsaved authoring changes before a scenario swap.
 */
type BootstrapDirtyGuardDeps = {
  form: HTMLFormElement | null;
  /** Expert sliders live outside the form and mirror into it with untrusted events. */
  sliderRoot?: HTMLElement | null;
  uiModeSelect: HTMLSelectElement;
  dirtyState: HTMLElement | null;
  dialog: HTMLDialogElement | null;
  keepEditingButton: HTMLButtonElement | null;
  discardButton: HTMLButtonElement | null;
  applyButton: HTMLButtonElement;
  clearValidation: () => void;
  /** Writes the applied parameters back into the form, so discarded edits do not stay visible. */
  reloadForm: () => void;
  /** Applied parameters that no file and no scenario holds. */
  hasUnsavedParameters: () => boolean;
  signal: AbortSignal;
};

export type BootstrapDirtyGuard = {
  setDirty: (next: boolean) => void;
  isDirty: () => boolean;
  /** Counts accepted user edits, so an apply can tell whether the form changed while it ran. */
  editCount: () => number;
  /** Asks before an action costs work. Applied parameters are lost only where the scenario is replaced. */
  requestContextChange: (action: () => void, options?: ContextChangeOptions) => void;
  guardContextSelect: (select: HTMLSelectElement | null, options?: ContextChangeOptions) => void;
};

type ContextChangeOptions = {
  keepsScenario?: boolean;
  /** Names what else the action would cost, if anything. */
  loses?: () => string | undefined;
};

const UNAPPLIED_TEXT =
  "Advanced parameter edits have not been applied. Loading another context will discard them.";
const UNSAVED_TEXT =
  "You changed the parameters of this scenario. Loading another one will replace them. To keep them, save the workspace first.";

export function createBootstrapDirtyGuard(deps: BootstrapDirtyGuardDeps): BootstrapDirtyGuard {
  let dirty = false;
  let edits = 0;
  let pendingContextChange: (() => void) | null = null;
  /** True while an agreed action runs, whose own select events must not ask again. */
  let agreed = false;
  const options = { signal: deps.signal };

  const setDirty = (next: boolean): void => {
    dirty = next;
    if (deps.dirtyState) deps.dirtyState.hidden = !next;
  };

  const discardEdits = (): void => {
    setDirty(false);
    deps.clearValidation();
    deps.reloadForm();
  };

  const confirmDiscardWithoutDialog = (question: string): boolean => {
    if (typeof window.confirm !== "function") return true;
    return window.confirm(question);
  };

  /** Everything the action would cost, or an empty text. */
  const questionFor = ({ keepsScenario, loses }: ContextChangeOptions = {}): string =>
    [
      dirty ? UNAPPLIED_TEXT : undefined,
      !keepsScenario && deps.hasUnsavedParameters() ? UNSAVED_TEXT : undefined,
      loses?.(),
    ]
      .filter(Boolean)
      .join(" ");

  const runAgreed = (action: () => void): void => {
    agreed = true;
    try {
      action();
    } finally {
      agreed = false;
    }
  };

  const askFirst = (action: () => void, question: string): void => {
    if (!question) {
      action();
      return;
    }
    if (deps.dialog && typeof deps.dialog.showModal === "function") {
      pendingContextChange = action;
      const description = deps.dialog.querySelector("p");
      if (description) description.textContent = question;
      deps.dialog.showModal();
      return;
    }
    // Without a modal dialog, ask synchronously; clear dirty before acting so
    // the re-dispatched change event is not intercepted again.
    if (!confirmDiscardWithoutDialog(question)) return;
    discardEdits();
    runAgreed(action);
  };
  const requestContextChange = (action: () => void, contextOptions?: ContextChangeOptions): void =>
    askFirst(action, questionFor(contextOptions));

  const onUserInput = (event: Event): void => {
    if (deps.uiModeSelect.value !== "expert") return;
    if (!event.isTrusted) return;
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;
    edits += 1;
    setDirty(true);
    deps.clearValidation();
  };
  deps.form?.addEventListener("input", onUserInput, options);
  deps.sliderRoot?.addEventListener("input", onUserInput, options);
  deps.keepEditingButton?.addEventListener(
    "click",
    () => {
      pendingContextChange = null;
      deps.dialog?.close();
      deps.applyButton.focus();
    },
    options,
  );
  deps.discardButton?.addEventListener(
    "click",
    () => {
      const action = pendingContextChange;
      pendingContextChange = null;
      discardEdits();
      deps.dialog?.close();
      if (action) runAgreed(action);
    },
    options,
  );

  const guardContextSelect = (
    select: HTMLSelectElement | null,
    contextOptions?: ContextChangeOptions,
  ): void => {
    if (!select) return;
    let committedValue = select.value;
    select.addEventListener("focus", () => (committedValue = select.value), options);
    select.addEventListener(
      "change",
      (event) => {
        // Asked while the select still shows the requested value.
        const question = agreed ? "" : questionFor(contextOptions);
        if (!question) {
          committedValue = select.value;
          return;
        }
        const requestedValue = select.value;
        select.value = committedValue;
        event.stopImmediatePropagation();
        askFirst(() => {
          select.value = requestedValue;
          committedValue = requestedValue;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }, question);
      },
      { capture: true, signal: deps.signal },
    );
  };

  return { setDirty, isDirty: () => dirty, editCount: () => edits, requestContextChange, guardContextSelect };
}
