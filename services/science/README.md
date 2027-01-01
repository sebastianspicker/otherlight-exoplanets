# Otherlight scientific backend

`science_backend` is an optional local HTTP service. Its stable `/v1` family
executes the V5 forward radial-velocity contract, and its additive `/v2` family
currently provides strict, process-memory V6 dataset imports but no V6 jobs. It is
not a general astronomy service, and it does not replace the Browser Education
simulation.

The `/v3` family adds persistent, immutable V7 research inputs and explicit
provenance. Its current scope is the [input foundation](../../contracts/science-v7/README.md):
no V7 forward models or inference jobs are qualified. V7 supersedes the old
research roadmap, while V5/V6 live behavior stays available through client
cutover. [Workspace V2 migrations](../../contracts/workspace-v2/README.md)
preserve original files and reject ambiguous scientific conversions.

## Requirements and installation

The package requires Python `>=3.14.6,<3.15`. From the repository root, create an
environment and install the development set:

```bash
uv sync --project services/science --locked --extra dev
```

The dependency sets are intentionally separate:

| Extra        | Packages                              | Purpose                    |
| ------------ | ------------------------------------- | -------------------------- |
| `integrator` | SciPy, NumPy                          | DOP853 forward integration |
| `service`    | FastAPI, Uvicorn                      | HTTP transport             |
| `artifacts`  | PyArrow                               | Arrow IPC artifacts        |
| `test`       | pytest, HTTPX2, Ruff, Pyright, Lizard | Local checks               |
| `dev`        | All of the above                      | Development environment    |

To install only the HTTP execution dependencies:

```bash
python -m pip install -e './services/science[integrator,service,artifacts]'
```

## Run locally

Start the service on loopback only:

```bash
pnpm science:backend:serve
```

By default it writes artifacts and stored research inputs to
`services/science/.science-cache`, whatever directory it starts from (set
`OTHERLIGHT_SCIENCE_CACHE` to an absolute path to move it; the resolved path is
logged at startup), holds an operating-system advisory ownership lock while
running, retains at most 1 GiB of artifacts and abandoned writer temporaries, and
limits each live writer temporary to 64 MiB. Set
`OTHERLIGHT_ARTIFACT_CACHE_MAX_BYTES` to a positive base-10 byte count before
startup to change the retained quota; invalid values fail startup. An existing
oversized cache stays readable, but publication cannot increase its retained
footprint.

Job state exists only in memory, so terminal records are bounded and do not
survive a restart. Artifacts have no automatic expiry or backup. The service does
not fetch external data or start any non-loopback network service. CORS permits
only the local Vite development, preview, and Pages smoke-test origins on ports
`5173`, `4173`, and `4174` for `localhost` and `127.0.0.1`.

## V1 execution contract

The stable V5 routes live under `/v1`.

| Method   | Route                              | Result                                                                   |
| -------- | ---------------------------------- | ------------------------------------------------------------------------ |
| `GET`    | `/capabilities`                    | Current end-to-end capability manifest and unavailable model identifiers |
| `POST`   | `/jobs`                            | Creates a `forward` job and returns `201` with its initial status        |
| `GET`    | `/jobs/{job_id}`                   | Returns job status                                                       |
| `GET`    | `/jobs/{job_id}/result`            | Returns the completed result and run manifest                            |
| `DELETE` | `/jobs/{job_id}`                   | Requests cooperative cancellation of a non-terminal job                  |
| `GET`    | `/artifacts/{artifact_id}`         | Serves an Arrow IPC file for a lowercase SHA-256 artifact identifier     |
| `GET`    | `/artifacts/{artifact_id}/samples` | Returns time and radial velocity of the same artifact as JSON            |

The only successful HTTP output is `radial-velocity`. A request carries a V5
scenario with two or three finite-radius bodies, barycentric SI Cartesian
position and velocity, a positive TDB Julian Date epoch, a target body, a unit
line-of-sight vector, DOP853 tolerances, a finite sampling interval, and a seed.
Velocity is positive for recession. Unknown fields and malformed contracts are
rejected.

`GET /capabilities` reports no supported jobs unless SciPy 1.18.0 exposes the
exact DOP853 dense representation required by the collision certificate and the
PyArrow IPC writer is available; version or representation drift fails closed.
The service reports these lanes as unavailable: photometry research, relativistic
timing, parameter-inference adapters, atmospheric radiative transfer, and
stellar-atmosphere grids.

## V2 dataset contract

The additive V6 routes currently expose only dataset capability and lifecycle:

| Method   | Route                      | Result                                       |
| -------- | -------------------------- | -------------------------------------------- |
| `GET`    | `/v2/capabilities`         | Dataset kinds, limits, and no supported jobs |
| `POST`   | `/v2/datasets`             | Imports or idempotently resolves a dataset   |
| `GET`    | `/v2/datasets`             | Lists session dataset metadata               |
| `GET`    | `/v2/datasets/{datasetId}` | Returns one dataset descriptor               |
| `DELETE` | `/v2/datasets/{datasetId}` | Deletes an unused imported dataset           |

Imports require exactly
`application/vnd.otherlight.science-dataset+json; charset=utf-8`. Compression,
duplicate keys, malformed UTF-8, non-finite values, unknown fields, wrong units,
non-monotonic axes, and bodies over 8 MiB are rejected before admission. The
registry permits 16 datasets, 100,000 samples per dataset, 400,000 aggregate
samples, and 64 MiB of retained normalized objects. Canonical JSON supplies the
content identity, so whitespace-only duplicates are idempotent. Imports clear at
shutdown and cannot enter a workspace.

There are no `/v2/jobs` or `/v2/artifacts` routes yet. The V6 job, artifact, and
manifest schemas are an unavailable future boundary, not execution evidence.

## Limits and failure behavior

The default service has one worker, admits at most eight running or queued jobs,
and retains the newest 128 terminal job records. A full queue returns `429` with
code `job-capacity-exhausted` and `Retry-After: 1`; evicted terminal jobs return
`404`, while their artifacts remain in the independent content-addressed cache.
The propagation path retains only the time and radial-velocity columns needed for
Arrow publication plus the run manifest; the public Python `run_forward` function
still returns full positions, velocities, and photocentre values.

The Browser Scientific workspace polls a submitted job every 250 ms for the first
5 s and every 1 s afterwards. It allows each job 105 s from its first `running`
status: the service's own 60 s limit, which includes writing the artifact, plus a
45 s margin for a busy computer. It allows
8 x 105 s = 840 s while it is `queued`, so the overall bound is 945 s. When the
budget runs out it cancels the job through `DELETE /v1/jobs/{id}` and says so in
the run status.

Forward jobs are bounded to three bodies, 100,000 samples, 500,000 accepted
integration steps, 8,000,000 right-hand-side evaluations, and 60 seconds. At
submit time a request may need at most 120,000 integration steps with two bodies
and 50,000 with three (span divided by `maxStepSec`), so it fits the 60 s budget
instead of failing after integrating. Sample
times must be finite, unique, and representable as a strictly increasing IEEE-754
grid, and body centres must be non-overlapping initially. Each accepted DOP853
dense numerical trajectory is certified outside finite-radius contact with
bounded, outward-rounded interval arithmetic; contact or an indeterminate proof
fails the job. Contact is judged only on the accepted trajectory, never on
integrator trial stages. That certificate covers the numerical interpolant within its
declared tolerances, not the exact physical trajectory. The service does not model
impacts, mergers, tides, rotational multipoles, relativity, radiation forces,
softening, or time-scale conversion.

The contract requires initial barycentre residuals no larger than
`max(1e-3 m, 1e-12 * position scale)` for position and
`max(1e-9 m/s, 1e-12 * velocity scale)` for velocity. It accepts only positive
masses and radii and requires a target body identifier that exists in the
scenario.

Errors use a JSON object with `code` and `message`. Invalid contracts return
`422`, unavailable execution dependencies return `503`, missing jobs or
artifacts return `404`, a result requested before completion returns `409`, and
unexpected service failures return `500`. Cancellation is authoritative: a
cancelled job cannot later publish a successful artifact.

A `500` keeps the CORS and loopback headers, so the Browser shows its message,
and the message ends with a request id. The service logs the same id with a
timestamp and traceback on stderr; unexpected job failures are logged with the
job id. Include that log excerpt in bug reports.

Every route rejects a non-loopback `Host` or an unapproved browser `Origin`.
Responses use `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
Artifact reads open without following links, verify a bounded regular file
through the opened descriptor, and compare its SHA-256 before streaming that same
descriptor.

## Checks

From the repository root with the development environment active:

```bash
python -m ruff format --check services/science
python -m ruff check services/science
python -m pyright --pythonpath "$VIRTUAL_ENV/bin/python" services/science
PYTHONPATH=services/science python -m pytest services/science/tests  # local, unpublished suite
```

Run latency and traced-memory measurements separately. The benchmark reports
include interpreter and platform metadata, warmup and repeat counts, complete
sample distributions, and correctness assertions:

```bash
PYTHONPATH=services/science python services/science/benchmarks/benchmark_dataset_import.py --mode latency
PYTHONPATH=services/science python services/science/benchmarks/benchmark_dataset_import.py --mode memory
PYTHONPATH=services/science python services/science/benchmarks/benchmark_forward_collectors.py --mode latency
PYTHONPATH=services/science python services/science/benchmarks/benchmark_forward_collectors.py --mode memory
```

Inspect offline cache usage with the local module CLI. Cleanup is a dry run by
default and accepts only explicit artifact identifiers or exact abandoned
temporary basenames. Stop the service first; the ownership lock rejects cleanup
against a live cache.

```bash
PYTHONPATH=services/science python -m science_backend.artifact_cache services/science/.science-cache
PYTHONPATH=services/science python -m science_backend.artifact_cache services/science/.science-cache --artifact SHA256
PYTHONPATH=services/science python -m science_backend.artifact_cache services/science/.science-cache --temporary .arrow-NAME.tmp
PYTHONPATH=services/science python -m science_backend.artifact_cache services/science/.science-cache --artifact SHA256 --apply
```

## Troubleshooting

| Symptom                                                      | Check                                                                                                                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Service startup reports that the HTTP service is unavailable | Install the `service` extra.                                                                                                        |
| Capabilities contain no supported jobs                       | Install the `integrator` and `artifacts` extras, then restart the service.                                                          |
| `429 job-capacity-exhausted`                                 | Wait for a running job to reach a terminal state, or cancel a queued or running job.                                                |
| `422 invalid-contract`                                       | Check exact field names, body count, barycentric state, target body, TDB epoch, finite positive tolerances, and the sample grid.    |
| `404 unknown-artifact`                                       | Use the artifact identifier from a completed result. An invalid identifier, a missing file, or a removed cache entry returns `404`. |
| `artifact-cache-capacity-exhausted`                          | Stop the service, inspect cache usage, and explicitly remove selected artifacts or abandoned temporaries before retrying.           |
| `artifact-writer-capacity-exhausted`                         | Reduce the forward sample count; one Arrow writer exceeded its independent 64 MiB temporary-file limit.                             |
| `409 dataset-in-use`                                         | Wait for the referencing V2 job to finish or cancel before deletion. No current V2 job route acquires datasets.                     |
| `409 dataset-quota-exceeded`                                 | Delete an unused imported dataset or restart the session-scoped service.                                                            |
| `409 job-state-invalid`                                      | The service or dataset registry is closed; restart the service.                                                                     |
| `413 dataset-too-large`                                      | Keep one upload at or below 8 MiB, 100,000 normalized samples, and 1,000,000 JSON nodes (also applies to `/v1/jobs` bodies).        |
| `415 unsupported-media-type`                                 | Use the exact V6 dataset JSON media type without content encoding.                                                                  |
| A job fails at contact or a work budget                      | Reduce the requested span or sampling and use a physically non-overlapping scenario.                                                |

## Security

Bind the service to `127.0.0.1` unless a separate deployment review establishes
an authenticated network boundary; it has no authentication or authorization
layer. Treat request payloads and Arrow artifacts as local data, restrict
filesystem access to `.science-cache`, and do not treat the local CORS policy as
an access-control mechanism: any page on an approved port (`5173`, `4173`,
`4174`) is trusted, so do not serve other projects there while the service runs
(see `SECURITY.md`).
