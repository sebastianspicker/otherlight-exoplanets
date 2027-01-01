## What changed

- Scope:
- Files or subsystems touched:

## Why

- User/runtime issue addressed:
- Tradeoffs or compatibility notes:

## Verification

- [ ] `pnpm contracts:check` and `pnpm ci:verify`
- [ ] `pnpm smoke:pages` (when the Browser app, its build or its workflows change)
- [ ] `pnpm audit:security` (for dependency/security-impacting changes)
- [ ] Python backend: `pnpm science:backend:check` (when `services/science/` changes)
- [ ] Scientific contracts/physics: `pnpm physics-registry` (when models, contracts, or capability claims change)
- [ ] Swift package: `pnpm native:core:build` (when `apps/apple/` changes)
- [ ] Native Apple app: run the documented `xcodebuild test` command for each changed platform (when app/project code changes)
- [ ] UI smoke: `pnpm dev` and check preset switching + light curve render
- [ ] `docs/screenshots/web/` captures are refreshed when the public UI changes, and no generated capture output is committed
- [ ] `contracts/capabilities-v1/manifest.json` is reviewed when website/native Apple behavior or evidence changes
- [ ] `pnpm hygiene:public` passes; generated reports, local scientific artifacts, and credentials are absent

## Runtime / science notes

- Physics or units assumptions:
- V4 migration or scenario compatibility:
- Known limits or skipped checks:

## Review scope

- Runtime-critical paths touched:
- User-visible surfaces touched:
- Follow-up risks:
