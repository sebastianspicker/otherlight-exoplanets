/**
 * Wires the Scientific workspace, its job, and its capability state.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import {
  assertResultMatchesRequest,
  createScienceBackendClient,
  type CapabilityManifest,
  type ForwardRunRequest,
  type ScienceJobStatus,
  DEFAULT_SCIENCE_BASE_URL,
  ScienceBackendError,
} from "../../infrastructure/science";
import { isGitHubPagesRuntime } from "../../application/deployment";
import { getScienceContractReplay, type ScienceContractReplay } from "./scienceContractReplay";
import { wireScienceDatasetWorkspace } from "./scienceDatasetWorkspace";
import {
  abortError,
  pollScienceJobWithinBudget,
  SCIENCE_REQUEST_TIMEOUT_MS,
  withRequestTimeout,
  type SciencePollOutcome,
} from "./sciencePolling";
import { scenarioKey } from "../workspace/scenarioWork";
import type { AcceptedRun } from "./scienceResultText";
import { createScienceResultView, type ScienceResultElements } from "./scienceResultView";
import { createScienceRequestSource, type ScienceRequestSource } from "./scienceRequestSource";

type ScienceWorkspaceClient = Pick<
  ReturnType<typeof createScienceBackendClient>,
  "getCapabilities" | "submitJob" | "getJob" | "getResult" | "getArtifactSamples" | "cancelJob"
> & { readonly baseUrl?: string };

type ScienceWorkspaceArgs = {
  getSystem: () => BrowserScenarioDraft;
  getScenarioName: () => string;
  isBinaryMode: () => boolean;
  signal: AbortSignal;
  client?: ScienceWorkspaceClient;
  createClient?: () => ScienceWorkspaceClient;
  isGitHubPages?: boolean;
};

export type ScienceWorkspaceController = {
  refreshCapabilities: () => Promise<void>;
  refreshDatasets: () => Promise<void>;
  cancelCurrentJob: () => Promise<void>;
  /** True while an accepted job has not ended. */
  hasRunningJob: () => boolean;
  /** Draws the curve again, for instance after a theme change. */
  redraw: () => void;
  /** Pins a validated workspace request (or clears it) as the next submission. */
  restoreRequest: (request: ForwardRunRequest | undefined) => void;
  /** The request the next run would submit; throws when the run form is invalid. */
  currentRequest: () => ForwardRunRequest;
};

type ScienceWorkspaceElements = ScienceResultElements & {
  capabilityStatus: HTMLElement;
  scenarioSummary: HTMLElement;
  durationHours: HTMLInputElement;
  cadenceSec: HTMLInputElement;
  seed: HTMLInputElement;
  refreshButton: HTMLButtonElement;
  runButton: HTMLButtonElement;
  cancelButton: HTMLButtonElement;
  runStatus: HTMLElement;
  replaySource: HTMLElement;
  replayMetadata: HTMLElement;
};

type ScienceWorkspaceState = {
  isCapabilitiesReady: () => boolean;
  getCurrentJobId: () => string | null;
  setCurrentJobId: (jobId: string | null) => void;
  setReady: (ready: boolean) => void;
  startRequest: () => AbortSignal;
  isCurrentRequest: (signal: AbortSignal) => boolean;
  finishRequest: (signal: AbortSignal) => void;
  abortActiveRequest: () => void;
  hasActiveRequest: () => boolean;
  setBusy: (busy: boolean) => void;
};

type ScienceWorkspaceContext = {
  args: ScienceWorkspaceArgs;
  client: ScienceWorkspaceClient;
  elements: ScienceWorkspaceElements;
  state: ScienceWorkspaceState;
  requests: ScienceRequestSource;
  view: ReturnType<typeof createScienceResultView>;
  /** The education parameters behind the shown result. */
  shownSystem?: BrowserScenarioDraft;
};

const RESTORED_REQUEST_NOTE = "The next run submits the restored workspace request unchanged.";

function requiredElement<T extends Element>(id: string, constructor: { new (): T }): T {
  const element = document.getElementById(id);
  if (!(element instanceof constructor)) throw new Error(`Missing scientific workspace element #${id}.`);
  return element;
}

function getElements(): ScienceWorkspaceElements {
  return {
    capabilityStatus: requiredElement("scienceCapabilityStatus", HTMLElement),
    scenarioSummary: requiredElement("scienceScenarioSummary", HTMLElement),
    durationHours: requiredElement("scienceDurationHours", HTMLInputElement),
    cadenceSec: requiredElement("scienceCadenceSec", HTMLInputElement),
    seed: requiredElement("scienceSeed", HTMLInputElement),
    refreshButton: requiredElement("scienceRefreshBtn", HTMLButtonElement),
    runButton: requiredElement("scienceRunBtn", HTMLButtonElement),
    cancelButton: requiredElement("scienceCancelBtn", HTMLButtonElement),
    runStatus: requiredElement("scienceRunStatus", HTMLElement),
    artifactLink: requiredElement("scienceArtifactLink", HTMLAnchorElement),
    result: requiredElement("scienceResult", HTMLElement),
    figure: requiredElement("scienceVelocityFigure", HTMLElement),
    canvas: requiredElement("scienceVelocityCanvas", HTMLCanvasElement),
    summary: requiredElement("scienceVelocitySummary", HTMLElement),
    stale: requiredElement("scienceResultStale", HTMLElement),
    csvButton: requiredElement("scienceVelocityCsvBtn", HTMLButtonElement),
    replay: requiredElement("scienceContractReplay", HTMLElement),
    replaySource: requiredElement("scienceReplaySource", HTMLElement),
    replayMetadata: requiredElement("scienceReplayMetadata", HTMLElement),
  };
}

function capabilitySupportsAlphaRun(capabilities: CapabilityManifest): boolean {
  return (
    capabilities.supportedJobKinds.includes("forward") &&
    capabilities.supportedOutputs.includes("radial-velocity")
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "AbortError")
    return "The scientific request was cancelled.";
  return error instanceof Error ? error.message : String(error);
}

function renderScienceContractReplay(
  elements: ScienceWorkspaceElements,
  replay: ScienceContractReplay,
): void {
  elements.replay.hidden = false;
  elements.replaySource.textContent = replay.source;
  elements.replayMetadata.textContent = JSON.stringify(
    {
      label: replay.label,
      execution: replay.execution,
      runClassification: replay.runClassification,
      resultKind: replay.resultKind,
      fixtureRunId: replay.fixtureRunId,
      inputHashSha256: replay.inputHashSha256,
      implementation: replay.implementation,
      modelVersion: replay.modelVersion,
      artifact: {
        format: replay.artifactFormat,
        rowCount: replay.artifactRowCount,
      },
    },
    null,
    2,
  );
}

function renderGitHubPagesReplay(elements: ScienceWorkspaceElements): void {
  const replay = getScienceContractReplay();
  elements.capabilityStatus.textContent = "Fixture replay only (GitHub Pages)";
  elements.refreshButton.disabled = true;
  elements.runButton.disabled = true;
  elements.cancelButton.disabled = true;
  elements.artifactLink.hidden = true;
  elements.artifactLink.removeAttribute("href");
  elements.result.textContent = "No local scientific result has been accepted in this hosted session.";
  elements.runStatus.textContent =
    "Fixture/replay only: no V5 execution occurred, and this is not a completed local or scientific run. The prospective local-run inputs above do not affect this fixture. A local run needs Otherlight and its science service on your own computer; this hosted page never contacts one.";
  renderScienceContractReplay(elements, replay);
}

/** The run is accepted before its curve arrives, so a failed curve never hides a valid result. */
async function renderCompletedRun(
  { client, elements, view }: ScienceWorkspaceContext,
  jobId: string,
  run: AcceptedRun,
  signal: AbortSignal,
): Promise<void> {
  const { arrowArtifactId, runManifest } = run.result;
  view.showRun(run, client.baseUrl ?? DEFAULT_SCIENCE_BASE_URL);
  elements.runStatus.textContent = `Scientific job ${jobId} completed; its curve is loading.`;
  try {
    const samples = await withRequestTimeout(
      signal,
      SCIENCE_REQUEST_TIMEOUT_MS,
      "fetching the radial velocity",
      (limited) => client.getArtifactSamples(arrowArtifactId, limited),
    );
    if ("artifact" in runManifest && runManifest.artifact.rowCount !== samples.rowCount)
      throw new Error("the curve does not have the number of samples the run reports.");
    view.showCurve(run, samples);
    elements.runStatus.textContent = `Scientific job ${jobId} completed; its curve and provenance are shown below.`;
  } catch (error) {
    elements.runStatus.textContent = `Scientific job ${jobId} completed; provenance is shown below. The curve could not be shown: ${errorMessage(error)}`;
  }
}

function createScienceWorkspaceState(elements: ScienceWorkspaceElements): ScienceWorkspaceState {
  let capabilitiesReady = false;
  let currentJobId: string | null = null;
  let activeRequest: AbortController | null = null;

  const setReady = (ready: boolean): void => {
    capabilitiesReady = ready;
    elements.runButton.disabled = !ready || activeRequest !== null || currentJobId !== null;
  };
  const setBusy = (busy: boolean): void => {
    elements.refreshButton.disabled = busy;
    elements.runButton.disabled = busy || !capabilitiesReady || currentJobId !== null;
    elements.cancelButton.disabled = !busy && currentJobId === null;
  };

  return {
    isCapabilitiesReady: () => capabilitiesReady,
    getCurrentJobId: () => currentJobId,
    setCurrentJobId: (jobId) => {
      currentJobId = jobId;
    },
    setReady,
    startRequest: () => {
      activeRequest?.abort();
      activeRequest = new AbortController();
      setBusy(true);
      return activeRequest.signal;
    },
    isCurrentRequest: (signal) => activeRequest?.signal === signal,
    finishRequest: (signal) => {
      if (activeRequest?.signal !== signal) return;
      activeRequest = null;
      setBusy(false);
    },
    abortActiveRequest: () => activeRequest?.abort(),
    hasActiveRequest: () => activeRequest !== null,
    setBusy,
  };
}

async function refreshScienceCapabilities({
  args,
  client,
  elements,
  state,
  requests,
}: ScienceWorkspaceContext): Promise<void> {
  if (args.signal.aborted) return;
  // startRequest aborts the active request, which would drop a running job without a server-side
  // cancel, or the result of a finished one.
  if (state.getCurrentJobId() !== null || state.hasActiveRequest()) return;
  const signal = state.startRequest();
  state.setReady(false);
  elements.capabilityStatus.textContent = "Checking…";
  elements.runStatus.textContent = "Validating the loopback V5 capability manifest.";
  try {
    const capabilities = await withRequestTimeout(
      signal,
      SCIENCE_REQUEST_TIMEOUT_MS,
      "checking its capabilities",
      (limited) => client.getCapabilities(limited),
    );
    if (!state.isCurrentRequest(signal)) return;
    const supported = capabilitySupportsAlphaRun(capabilities);
    state.setReady(supported);
    elements.capabilityStatus.textContent = supported
      ? `Available (${capabilities.serviceVersion})`
      : "Connected, required capability unavailable";
    elements.runStatus.textContent = supported
      ? requests.hasRestoredRequest()
        ? `The backend contract is valid. ${RESTORED_REQUEST_NOTE}`
        : "The backend contract is valid. The active scenario can now be submitted for validation."
      : "This backend does not advertise the alpha forward radial-velocity contract.";
  } catch (error) {
    if (!state.isCurrentRequest(signal)) return;
    state.setReady(false);
    elements.capabilityStatus.textContent = "Unavailable";
    elements.runStatus.textContent = `Backend check failed: ${errorMessage(error)}`;
  } finally {
    state.finishRequest(signal);
  }
}

function describeSubmission(restored: boolean, binaryMode: boolean): string {
  if (restored)
    return "Submitting the restored workspace request unchanged to the V5 Newtonian validity checks.";
  return binaryMode
    ? "Submitting the active detached-binary lab state to the V5 Newtonian validity checks."
    : "Submitting the active star/planet/moon state to the V5 Newtonian validity checks.";
}

async function cancelAfterBudget(
  { args, client, elements }: ScienceWorkspaceContext,
  jobId: string,
  outcome: Extract<SciencePollOutcome, { kind: "budget-exhausted" }>,
): Promise<void> {
  const limit = `${Math.round(outcome.budgetMs / 1_000)} s ${outcome.phase === "queued" ? "in the queue" : "of running"}`;
  try {
    const status = await withRequestTimeout(
      args.signal,
      SCIENCE_REQUEST_TIMEOUT_MS,
      `cancelling job ${jobId}`,
      (limited) => client.cancelJob(jobId, limited),
    );
    elements.runStatus.textContent = `Scientific job ${jobId} did not finish within ${limit}; it was cancelled (${status.state}).`;
  } catch (error) {
    elements.runStatus.textContent = `Scientific job ${jobId} did not finish within ${limit}; cancelling it failed: ${errorMessage(error)}`;
  }
}

/**
 * Submits without aborting the POST on Cancel: an aborted POST the service already accepted would
 * leave a job running with no id to cancel. Cancel still releases the run at once, and the accepted
 * job is cancelled as soon as its id arrives. The workspace lifetime signal still aborts the POST.
 */
function submitCancellably(
  { args, client }: ScienceWorkspaceContext,
  request: ForwardRunRequest,
  signal: AbortSignal,
): Promise<ScienceJobStatus> {
  const submission = withRequestTimeout(
    args.signal,
    SCIENCE_REQUEST_TIMEOUT_MS,
    "submitting the job",
    (limited) => client.submitJob(request, limited),
  );
  submission.then(
    (job) => {
      if (signal.aborted && !args.signal.aborted) void client.cancelJob(job.id).catch(() => {});
    },
    () => {},
  );
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    submission.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function runScienceJob(context: ScienceWorkspaceContext): Promise<void> {
  const { args, client, elements, state, requests, view } = context;
  if (!state.isCapabilitiesReady() || args.signal.aborted) return;
  const signal = state.startRequest();
  try {
    const restored = requests.hasRestoredRequest();
    // Read (and validate) the run form first, so an invalid field keeps the accepted result.
    const request = requests.current();
    const scenario = args.getScenarioName();
    const system = args.getSystem();
    view.clear();
    context.shownSystem = undefined;
    elements.scenarioSummary.textContent = describeSubmission(restored, args.isBinaryMode());
    elements.runStatus.textContent = "Submitting the validated V5 request…";
    const submitted = await submitCancellably(context, request, signal);
    state.setCurrentJobId(submitted.id);
    elements.runStatus.textContent = `Job ${submitted.id} is ${submitted.state}; waiting for a terminal state…`;
    const outcome = await pollScienceJobWithinBudget(client, submitted.id, signal);
    state.setCurrentJobId(null);
    if (outcome.kind === "budget-exhausted") {
      await cancelAfterBudget(context, submitted.id, outcome);
      return;
    }
    if (outcome.status.state !== "succeeded") {
      throw new Error(outcome.status.error?.message ?? `V5 job ended in state '${outcome.status.state}'.`);
    }
    const result = await withRequestTimeout(
      signal,
      SCIENCE_REQUEST_TIMEOUT_MS,
      `fetching the result of job ${submitted.id}`,
      (limited) => client.getResult(submitted.id, limited),
    );
    await assertResultMatchesRequest(result, request);
    context.shownSystem = system;
    await renderCompletedRun(context, submitted.id, { scenario, request, result }, signal);
  } catch (error) {
    cancelOrphanedJob(context, signal);
    // A user Cancel owns the job id and the status line until its DELETE answers.
    if (signal.aborted && state.getCurrentJobId() !== null) return;
    // A failed poll must not leave Run disabled.
    state.setCurrentJobId(null);
    elements.runStatus.textContent = `Scientific run failed: ${errorMessage(error)}`;
  } finally {
    state.finishRequest(signal);
  }
}

/** A failed poll leaves the accepted job running; cancel it unless a user Cancel (abort) already did. */
function cancelOrphanedJob({ args, client, state }: ScienceWorkspaceContext, signal: AbortSignal): void {
  const jobId = state.getCurrentJobId();
  if (jobId && !signal.aborted) void client.cancelJob(jobId, args.signal).catch(() => undefined);
}

async function cancelScienceJob({ args, client, elements, state }: ScienceWorkspaceContext): Promise<void> {
  const jobId = state.getCurrentJobId();
  state.abortActiveRequest();
  if (!jobId || args.signal.aborted) {
    state.setBusy(false);
    return;
  }
  elements.runStatus.textContent = `Cancelling scientific job ${jobId}…`;
  try {
    const status: ScienceJobStatus = await withRequestTimeout(
      args.signal,
      SCIENCE_REQUEST_TIMEOUT_MS,
      `cancelling job ${jobId}`,
      (limited) => client.cancelJob(jobId, limited),
    );
    state.setCurrentJobId(null);
    elements.runStatus.textContent = `Scientific job ${jobId} is ${status.state}.`;
  } catch (error) {
    // The job may still run, so its id stays for another Cancel unless it is gone (404) or finished (409).
    if (error instanceof ScienceBackendError && (error.status === 404 || error.status === 409)) {
      state.setCurrentJobId(null);
    }
    elements.runStatus.textContent = `Cancellation failed: ${errorMessage(error)}`;
  } finally {
    state.setBusy(state.hasActiveRequest());
  }
}

/** A result stays when the scenario changes, so it has to say that it belongs to the earlier one. */
function noteScenarioChange({ args, elements, shownSystem }: ScienceWorkspaceContext): void {
  const stale = shownSystem !== undefined && scenarioKey(shownSystem) !== scenarioKey(args.getSystem());
  elements.stale.hidden = !stale;
}

export function wireScienceWorkspace(args: ScienceWorkspaceArgs): ScienceWorkspaceController {
  const elements = getElements();
  const requests = createScienceRequestSource(args, elements);
  if (args.isGitHubPages ?? isGitHubPagesRuntime()) {
    renderGitHubPagesReplay(elements);
    return {
      refreshCapabilities: async () => renderGitHubPagesReplay(elements),
      refreshDatasets: async () => {},
      cancelCurrentJob: async () => {},
      hasRunningJob: () => false,
      redraw: () => {},
      restoreRequest: requests.restore,
      currentRequest: requests.current,
    };
  }
  const datasets = wireScienceDatasetWorkspace({ signal: args.signal });
  const context: ScienceWorkspaceContext = {
    args,
    client: args.client ?? args.createClient?.() ?? createScienceBackendClient(),
    elements,
    state: createScienceWorkspaceState(elements),
    requests,
    view: createScienceResultView(elements, args.signal),
  };

  args.signal.addEventListener("abort", context.state.abortActiveRequest, { once: true });

  const refreshCapabilities = (): Promise<void> => {
    noteScenarioChange(context);
    return refreshScienceCapabilities(context);
  };
  const cancelCurrentJob = (): Promise<void> => cancelScienceJob(context);
  const restoreRequest = (request: ForwardRunRequest | undefined): void => {
    requests.restore(request);
    noteScenarioChange(context);
    if (request && context.state.isCapabilitiesReady()) {
      elements.runStatus.textContent = RESTORED_REQUEST_NOTE;
    }
  };
  elements.refreshButton.addEventListener("click", () => void refreshCapabilities(), { signal: args.signal });
  elements.runButton.addEventListener("click", () => void runScienceJob(context), { signal: args.signal });
  elements.cancelButton.addEventListener("click", () => void cancelCurrentJob(), { signal: args.signal });
  context.state.setReady(false);
  return {
    refreshCapabilities,
    refreshDatasets: datasets.refresh,
    cancelCurrentJob,
    hasRunningJob: () => context.state.getCurrentJobId() !== null,
    redraw: context.view.redraw,
    restoreRequest,
    currentRequest: requests.current,
  };
}
