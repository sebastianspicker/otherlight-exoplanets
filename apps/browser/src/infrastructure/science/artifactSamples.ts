/** The readable rows of a radial-velocity artifact and their strict validation. */
import {
  assertExactKeys,
  assertFinite,
  assertRecord,
  assertString,
  fail,
  type UnknownRecord,
} from "./validationPrimitives";

/** The service returns at most 4,096 evenly spaced rows and the last one. */
const MAX_ROWS = 4_097;

export type ScienceArtifactSamples = {
  artifactId: string;
  /** Rows in the artifact; the lists hold every `stride`-th of them. */
  rowCount: number;
  stride: number;
  timeOffsetSec: number[];
  radialVelocityMps: number[];
};

function finiteList(record: UnknownRecord, key: string): number[] {
  const value = record[key];
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ROWS) {
    return fail(`samples.${key}`, `a list of 1 to ${MAX_ROWS} numbers`);
  }
  return value.map((entry, index) => assertFinite(entry, `samples.${key}[${index}]`));
}

function positiveInteger(record: UnknownRecord, key: string): number {
  const value = record[key];
  return Number.isSafeInteger(value) && (value as number) > 0
    ? (value as number)
    : fail(`samples.${key}`, "a positive integer");
}

export function validateArtifactSamples(value: unknown): ScienceArtifactSamples {
  const record = assertRecord(value, "samples");
  assertExactKeys(record, "samples", [
    "artifactId",
    "rowCount",
    "stride",
    "timeOffsetSec",
    "radialVelocityMps",
  ]);
  const samples = {
    artifactId: assertString(record.artifactId, "samples.artifactId"),
    rowCount: positiveInteger(record, "rowCount"),
    stride: positiveInteger(record, "stride"),
    timeOffsetSec: finiteList(record, "timeOffsetSec"),
    radialVelocityMps: finiteList(record, "radialVelocityMps"),
  };
  const { timeOffsetSec: times, rowCount, stride } = samples;
  if (times.length !== samples.radialVelocityMps.length) fail("samples", "lists of equal length");
  if (times.length !== Math.ceil((rowCount - 1) / stride) + 1) fail("samples", "complete for its stride");
  if (times.some((time, index) => index > 0 && time <= times[index - 1]!)) {
    fail("samples.timeOffsetSec", "strictly increasing");
  }
  return samples;
}
