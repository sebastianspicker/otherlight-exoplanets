/** Words, numbers and CSV of an accepted Scientific run. */
import type {
  ForwardRunRequest,
  ScienceArtifactSamples,
  ScienceJobResult,
} from "../../infrastructure/science";
import { csvHeader } from "../shell/csvHeader";

export type AcceptedRun = { scenario: string; request: ForwardRunRequest; result: ScienceJobResult };

const number = (value: number, digits = 4): string =>
  value.toLocaleString("en-US", { maximumSignificantDigits: digits });

export function scienceResultText(result: ScienceJobResult): string {
  const { kind, arrowArtifactId, runManifest } = result;
  return JSON.stringify({ kind, arrowArtifactId, runManifest }, null, 2);
}

export function velocitySummary(run: AcceptedRun, samples: ScienceArtifactSamples): string {
  const { request, scenario } = run;
  const velocities = samples.radialVelocityMps;
  const lowest = Math.min(...velocities);
  const highest = Math.max(...velocities);
  const hours = (request.endOffsetSec - request.startOffsetSec) / 3_600;
  const shown =
    samples.stride === 1
      ? ""
      : ` The plot shows one in ${samples.stride} samples; the Arrow file holds all of them.`;
  return (
    `${scenario}: radial velocity of the star over ${number(hours)} h, ${samples.rowCount.toLocaleString("en-US")} samples ` +
    `every ${number(request.sampleCadenceSec)} s. It runs from ${number(lowest)} to ${number(highest)} m/s, ` +
    `a range of ${number(highest - lowest)} m/s. Positive means receding.${shown}`
  );
}

export function velocityCsv(run: AcceptedRun, samples: ScienceArtifactSamples): string {
  const { request, result, scenario } = run;
  const rows = samples.timeOffsetSec.map((time, index) => `${time},${samples.radialVelocityMps[index]}`);
  return `${csvHeader([
    "Source: Otherlight local science service, Newtonian point masses",
    `Scenario: ${scenario}`,
    `Artifact: ${result.arrowArtifactId}`,
    `Models: ${result.runManifest.modelVersions.map(({ id, version }) => `${id} ${version}`).join(", ")}`,
    `Time: seconds from JD ${request.scenario.epochJdTdb} TDB`,
    `Rows: ${samples.stride === 1 ? "all" : `one in ${samples.stride} and the last`} of ${samples.rowCount}`,
  ])}time_offset_s,radial_velocity_m_s\n${rows.join("\n")}\n`;
}
