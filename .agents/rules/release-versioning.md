---
trigger: model_decision
description: Semantic Versioning (SemVer 2.0.0) bump rules, develop-to-main release strategy, and GitHub Actions CD release pipeline invariants. Activate when bumping package.json versions, preparing releases, or evaluating SemVer impact.
---

# Semantic Versioning & Release Conventions

Always update the application version in `package.json` according to strict **Semantic Versioning (SemVer 2.0.0)** principles:

- **Format**: `MAJOR.MINOR.PATCH` (e.g. `1.0.0`) or `MAJOR.MINOR.PATCH-PRERELEASE` (e.g. `1.0.0-rc.1`).
- **Release Strategy (`develop` -> `main`)**:
  - `develop`: All new ongoing development and feature branches land here first, keeping `version` in `package.json` one version ahead of `main` (bump `package.json` directly on `develop` or in feature PRs targeting `develop` rather than waiting for a separate release commit).
  - `main`: Every PR merged into `main` constitutes a formal release.
  - Because `develop` is already bumped ahead of `main`, merging `develop` into `main` triggers the CD pipeline (`.github/workflows/cd.yml`) directly without needing an extra version-bump commit.
- **Patch Bumps (`1.0.0` -> `1.0.1`)**: Backward-compatible bug fixes, performance improvements, or minor non-breaking UI adjustments.
- **Minor Bumps (`1.0.0` -> `1.1.0`)**: Backward-compatible new features or capabilities (e.g. adding new reports, optional cloud/adapter sync, new account categories) where existing SQLite schemas and databases continue to operate without breaking.
- **Major Bumps (`1.0.0` -> `2.0.0`)**: Incompatible changes, breaking schema alterations requiring destructive migration or manual reset, or public contract breaks.
- **Pre-releases (`1.0.0-rc.1`, `1.0.0-beta.1`)**: Used prior to a major/minor milestone release for candidate testing and qualification.
- **Release Notes (`CHANGELOG.md`)**: Maintain `CHANGELOG.md` using newest-first `## [<version>]` headings (optional ` - YYYY-MM-DD`, no diff comparison links required) and user-facing entries grouped by `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, and `Security`. On `develop`, write upcoming changes directly under the `## [<version>]` heading matching `package.json` so no release-prep commit is needed before merging to `main`. On release, `.github/workflows/cd.yml` extracts the matching `## [<version>]` section as the GitHub Release body (keeping `generate_release_notes: true` to append the PR list, and falling back to auto-generated notes if no section matches).
- **Release Invariant**: Keep `package.json` ahead of the latest `main` release on `develop` according to SemVer 2.0.0. Upon merging `develop` into `main`, the CD pipeline (`.github/workflows/cd.yml`) automatically derives the release tag (`v<version>`), pushes the tag, packages cross-platform desktop binaries, extracts release notes from `CHANGELOG.md`, and publishes the GitHub Release.
