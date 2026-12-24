<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/browser/public/brand/otherlight-wordmark.svg">
    <img src="apps/browser/public/brand/otherlight-wordmark-black.svg" alt="Otherlight" width="300">
  </picture>
</h1>

**Exoplanet and binary-star labs you can run in a browser tab.**

Change a planet's radius, watch the light curve answer back, then step up to a
strictly validated radial-velocity model when you want numbers you can inspect.

> _Claude was used to polish and proof-read the code and documentation of this repository._

<details>
<summary>Status and limitations</summary>

Otherlight is independent research software combining educational astronomy
previews with scientific execution within explicitly defined model domains.
Developed independently alongside my main professional work. This
pre-release project remains a work in progress and a starting point for
learning and adaptation. Check the capability manifest and model-status
records before selecting a model or extending its implementation.

**Disclaimer.** Scientific validity applies to the documented capability and
its stated domain; it does not transfer automatically to other models or
adapted code. Education previews and fixture replays are not scientific
execution results. You are responsible for interpretation and validation for
your intended research or teaching use.

</details>

[Live app](https://sebastianspicker.github.io/otherlight-exoplanets/) ·
[Screenshot tour](https://sebastianspicker.github.io/otherlight-exoplanets/demo/) ·
[Documentation](docs/README.md) ·
[Contributing](CONTRIBUTING.md)

[![CI](https://github.com/sebastianspicker/otherlight-exoplanets/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sebastianspicker/otherlight-exoplanets/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Status: pre-release](https://img.shields.io/badge/status-pre--release-orange.svg)](docs/alpha-release.md)

Otherlight is a local-first workspace for learning about exoplanet transits,
exomoons, detached binaries, photometry, and timing. It began as a teaching
tool and grew a strict scientific lane alongside it, so the same scenario can be
read as an intuitive picture and, where supported, as a numerical result.

The primary product is the **Browser** app: a TypeScript/Vite modular monolith
that runs the Education simulation entirely on your machine, with no account, no
upload, and no service required. A separate **loopback Python service** can run
one strictly validated Newtonian radial-velocity model (the "V5" contract) when
you explicitly ask for it.

The project is pre-release. The interface distinguishes:

- an **Education preview** — a teaching model with stated limits;
- a **scientific execution result** — output from the validated model within its stated domain;
- a **fixture replay** — a labelled, checked-in example rather than a new scientific run.

A green test suite does not turn a preview or replay into a scientific execution. The authoritative
status lives in
[`contracts/capabilities-v1/manifest.json`](contracts/capabilities-v1/manifest.json)
and [`docs/physics/model-status.md`](docs/physics/model-status.md).

## Screenshot tour

These captures illustrate the Pages build's Education, Guided Lab and Scientific
workspaces. The hosted site may lag unpublished local changes.

**1 · Education — connect geometry to a light curve.** Change the planet radius
and watch the transit depth follow. Sky view, light curve, and the depth formula
stay in step, so the arithmetic is visible next to the picture.

![Otherlight Simulation: the sky view of a planet in front of its star stands on the light curves of models A and B, with one line marking the same moment in both. Beside them are the radius fields and both transit depths.](docs/screenshots/web/01-education-simulation.png)

**2 · Guided Lab — move from prediction to evidence.** Lessons advance one phase
at a time, keeping the prompt, the evidence, and a learner's written responses
together so a session can be resumed later.

![Otherlight Guided Lab: the sky view and the light curve up to the current time, beside the prediction phase with two written responses, phase navigation and the lesson report action.](docs/screenshots/web/02-guided-lab.png)

**3 · Scientific — keep the execution boundary explicit.** The Scientific
profile validates inputs and shows run provenance. On the hosted build it
replays a checked-in result fixture; a real run requires the loopback service on
your own machine.

![Otherlight Scientific workspace showing a capability-gated radial-velocity run form, the validated scope, and a run-provenance manifest labelled as a fixture replay.](docs/screenshots/web/03-scientific-replay.png)

## Try it

**Hosted builds.** The [live app](https://sebastianspicker.github.io/otherlight-exoplanets/)
runs the Education simulation in your browser and shows the Scientific profile as
a labelled fixture replay — it never contacts a service. The
[screenshot tour](https://sebastianspicker.github.io/otherlight-exoplanets/demo/) is the
same three frames above, as a standalone page.

**Run it locally.** Requires Node 22.13 or later and pnpm 11.4. Node 25 and
later no longer bundle Corepack; on those versions run `npm install -g corepack`
first. From the repository root:

```bash
corepack enable
corepack install
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://localhost:5173>. Education runs entirely in the browser and needs
no service. The dev server refuses to start when port 5173 is busy instead of
moving to another port, because the loopback science service accepts requests
only from the local origins on ports 5173 (`pnpm dev`), 4173 (`pnpm preview`)
and 4174 (the Pages smoke test); stop the other process rather than changing
the port. The page footer shows the version and build commit; please include
it in bug reports. To check the production bundle:

```bash
pnpm build
pnpm preview
```

## What's in the box

| Path                                     | What it is                                                                               | Runtime                 | Guide                                                      |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------- |
| `apps/browser/`                          | Primary app: Education simulation, Guided Labs, plots, exports, `.otherlight` workspaces | TypeScript, Vite        | [Browser](apps/browser/README.md)                          |
| `apps/apple/`                            | SwiftUI Education app plus a macOS host with a native scientific runtime                 | Swift 6.3.3, Xcode 26.6 | [Apple](apps/apple/README.md)                              |
| `apps/apple/Packages/OtherlightCore/`    | Portable Education, visualization, and contract libraries                                | SwiftPM                 | [Package](apps/apple/Packages/OtherlightCore/README.md)    |
| `apps/apple/Packages/OtherlightScience/` | Experimental macOS DOP853 and Arrow runtime                                              | SwiftPM                 | [Package](apps/apple/Packages/OtherlightScience/README.md) |
| `services/science/`                      | Optional loopback radial-velocity service                                                | Python 3.14             | [Service](services/science/README.md)                      |
| `apps/demo/`                             | Static screenshot tour                                                                   | HTML, CSS, JavaScript   | [Tour](apps/demo/README.md)                                |
| `contracts/`                             | Versioned cross-language schemas, fixtures, and the capability registry                  | JSON                    | [Architecture](docs/ARCHITECTURE.md)                       |

This is one pnpm project, not a JavaScript package monorepo, and the Browser is
a modular monolith rather than a set of published packages. New to the code?
[Architecture](docs/ARCHITECTURE.md) shows what runs where, traces what happens
when you apply a scenario or run a scientific job, and covers dependency
directions, persistence, the release pipeline, and non-goals.

## The loopback science service

The service is optional and stays on your machine. It binds only to
`127.0.0.1:8765`, has no authentication, tenancy, or remote deployment model,
and refuses non-loopback requests. It requires Python 3.14.6 or a later 3.14
patch.

```bash
python3.14 -m venv services/science/.venv
source services/science/.venv/bin/activate
python -m pip install -e './services/science[dev]'
pnpm science:backend:serve
```

With the service running, open the Scientific profile in `pnpm dev` or
`pnpm preview` and choose **Check backend**. If the page says the service could
not be reached, check that it is still running and that the page is on one of
the approved origins above.

Supported output today is barycentric radial velocity only. Photometry,
time-scale conversion, relativity, atmosphere retrieval, and inference are not
implemented. The [service guide](services/science/README.md) covers routes,
capability gating, limits, cache behavior, and error semantics.

## Verifying changes

The ordinary Browser gate is:

```bash
pnpm contracts:check
pnpm ci:verify
```

`ci:verify` runs the public-surface and documentation hygiene checks, the Browser
architecture and physics-registry checks, lint and format checks, TypeScript 7
and TypeScript 6 compatibility, and the production build.
`contracts:check` is a separate command in the CI workflow.

Run the independent lane when its code or contracts change:

```bash
pnpm science:backend:check
pnpm native:core:build
pnpm native:science:build
pnpm smoke:pages
```

The unit and regression suites for the Browser (Vitest), the service (pytest)
and the Swift packages (XCTest) are maintained outside the public tree and are
not part of a source release; only the Apple app test targets are published.
In a public checkout `pnpm test` says so and exits with an error. GitHub CI runs
the gates above and the Apple app tests, but not those suites, so each release
qualification records which local suite runs were made for that revision.

Exact CI lanes, Apple packaging, and maintenance commands live in
[Continuous integration](docs/ci.md), the [operations runbook](docs/RUNBOOK.md),
and the component guides.

## Documentation

- [Documentation map](docs/README.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Product](docs/PRODUCT.md)
- [Design system](docs/DESIGN.md)
- [Operations](docs/RUNBOOK.md)
- [Physics model status](docs/physics/model-status.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

Otherlight is licensed under [MIT](LICENSE). Third-party attribution notes are
in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
