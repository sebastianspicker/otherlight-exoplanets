---
name: Bug report
about: Report a reproducible product bug
title: "[Bug] "
labels: bug
---

## Summary

Describe the issue in one or two sentences.

## Actual behavior

What happened? A screenshot or a short recording helps a lot.

## Expected behavior

What should happen instead?

## Reproduction steps

1.
2.
3.

A minimal scenario (calculation profile, preset, and the parameters you changed)
makes the issue much easier to reproduce.

## Environment

- Product surface (browser, Scientific backend, or native Apple):
- Otherlight build (Browser: shown in the page footer, for example `0.2.0-alpha.1 · build 1a2b3c4d5e6f`):
- OS:
- Node (`node -v`):
- pnpm (`pnpm -v`):
- Python (`python3 --version`), for Scientific problems:
- Browser:
- Native app version/build, if applicable:
- Apple platform/device and OS, if applicable:
- Mac architecture and Gatekeeper result, if applicable:
- Install/review source (local build or internal TestFlight), if applicable:

## Scenario details

- Calculation profile (Education or Scientific):
- Education workflow (Simulation or Guided Labs), if applicable:
- Preset:
- Key parameter changes:
- Timestamp/range where issue is visible:
- Scientific status message, with its request id if it shows one:

## Verification evidence

- [ ] Reproduced on latest `main`
- [ ] Reproduced after `pnpm ci:verify`
- [ ] Browser console checked
- [ ] Native Apple issue reproduced after a clean relaunch, if applicable

## Logs / screenshots

Attach redacted console output, stack traces, screenshots, or short recordings. For
Scientific problems, add the output of the terminal where the science service runs. A
saved workspace file lets us start from your exact state; it contains your lesson answers.
Please leave out tokens, private paths, unpublished data, and personal
information.
