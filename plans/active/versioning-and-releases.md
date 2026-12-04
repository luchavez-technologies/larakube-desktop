# Desktop versioning and releases (ADR 0046)

**Status:** PLANNED. Follows the LaraKube CLI's [ADR 0046](../../../cli/docs/decisions/0046-versioning-across-larakube-software.md): software people install gets SemVer computed from Conventional Commits.

## Today

- Stable releases need a hand-pushed `v*` tag (`.github/workflows/release.yml`).
- Canary is `0.0.1-canary.<run number>` under the moving `canary` tag.
- `config/nativephp.php` defaults `NATIVEPHP_APP_VERSION` to `1.0.0`, so local builds show "Desktop v1.0.0" in the sidebar.

## Changes

1. **Version script:** copy the LaraKube CLI's `scripts/calculate-next-version.php` (same ADR 0025 rules, never a major bump pre-v1). On a push to `main`, CI computes the version, creates the annotated tag and publishes the release; the hand-pushed tag path stays only as a fallback.
2. **Canary:** `<next stable>-canary.<run number>` (e.g. `0.1.0-canary.42`), still under the moving `canary` tag, so electron-builder gets valid SemVer that sorts below the coming stable.
3. **Local builds:** default `NATIVEPHP_APP_VERSION` to `0.0.0-dev`; the sidebar shows "dev" for it.
4. **First stable release:** `v0.1.0`. No `v1.0.0` without explicit instruction.
5. **Branch flow:** a `develop` → `main` pull request releases, as in the CLI.

## Verification

- Run the version script against `develop` before merging: it must print `v0.1.0` for the first release.
- Canary build installs and auto-updates from the `canary` release; a stable install updates from `releases/latest`.
- Desktop tests pass; the sidebar shows the right version in dev, canary and stable.
