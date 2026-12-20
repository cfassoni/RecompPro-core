# Workspace Agent Rules

These rules apply to every coding agent working on this repository (Claude Code, Google Antigravity, and any agent adopted later). `CLAUDE.md` imports this file; other agents read it directly.

The file has two parts. **Part A** (between the `common` markers) is kept word for word identical across the maintainer's repositories (e.g. `cfassoni/mcp-hub-platform`); a change to it is proposed in one repository and mirrored in the others by a separate PR. **Part B** holds the rules specific to `RecompPro-core`.

<!-- common:start -->

# Part A — Shared Rules

## A0. Execution Environment (Hybrid Cloud/Local, Agent-Agnostic)

- Agents run either in **ephemeral cloud sessions** (remote/mobile) or **locally on the maintainer's laptop**. Never assume a cloud session has local desktop tools, and never hardcode machine-specific paths or plugins into the repository.
- Use the Git and GitHub credentials provided by the current execution environment: in cloud sessions, rely only on the environment's injected credentials (never personal SSH keys or desktop plugins); in local sessions, use the machine's configured `git`/SSH/`gh` and local container runtime as available.
- Rules in this file describe required outcomes (e.g. "open a PR targeting `preview`"), not specific tools. Use whichever CLI or API your environment supports to achieve them.
- If your environment mandates a branch name (e.g. `claude/*`), use it; otherwise use `<type>/<slug>` (`feat/`, `fix/`, `docs/`, `chore/`, `ci/`, `test/`, `refactor/`). The Conventional Commits type always appears in the PR title, which is what CI validates.
- In ephemeral cloud sessions, anything not committed and pushed is lost when the environment is reclaimed—always push work-in-progress branches before ending a session. In local sessions, push WIP branches when handing off work to continue from another device or cloud session.
- Always state which verification steps ran and which could not run in your environment (e.g. no Docker daemon in cloud sessions).
- **Language**: everything written to the repository or GitHub (code, comments, docs, commit messages, PR/issue titles and bodies, GitHub comments, release notes) is in English (en_US), except where Part B allows a user-facing locale. Replies to the maintainer in chat follow the maintainer's language (currently Portuguese).
- **Environment limits**: if your environment refuses a GitHub operation this file asks for (e.g. some cloud sessions cannot create releases or edit branch protection), do not work around it. Tell the maintainer, and give a ready-to-use link or step-by-step instructions instead.
- **CLI safety**: pass multiline Markdown (PR bodies, issue bodies, comments) through a file (`--body-file`, `--input`), never inline flags. Keep scratch files in the gitignored `scratch/` directory and never stage them.

## A1. Agent Identification (Required)

Every commit, Pull Request, issue, and GitHub comment created by an agent must identify the agent. GitHub may show the maintainer's account or a bot as the author, so identification lives in the content itself.

- **Agent ID fields**:
  - `Agent-Id`: the agent's short lowercase ID from the registry below.
  - `Agent-Model`: the exact model ID in use, as reported by your environment (e.g. `claude-opus-5-5`). If the environment does not expose an ID, use the model name shown in the agent's settings, lowercase with hyphens; never guess a version.
  - `Agent-Session`: session URL or ID, when the environment exposes one; omit otherwise.
- **Registry**: `claude` (Claude Code), `agy` (Google Antigravity). New agents (e.g. `codex`, `hermes`, `openbot`) are added here by the maintainer before they start contributing. An agent without a registered ID must ask the maintainer instead of inventing one.
- **Commits**: commit with the agent's own Git author/committer identity (e.g. `google-antigravity <noreply@antigravity.google>` for `agy`, `Claude <noreply@anthropic.com>` for `claude`), never the maintainer's personal Git author, and append the fields as Git trailers after a blank line at the end of the message, including a `Co-Authored-By` trailer so agent attribution survives GitHub squash merges:

  ```text
  feat(fiainvest): add option chain tool

  Adds a read-only tool that returns the upstream option chain unchanged.

  Refs #140

  Agent-Id: claude
  Agent-Model: claude-opus-5-5
  Agent-Session: https://claude.ai/code/session_...
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  ```

  Query with `git log --format='%h %(trailers:key=Agent-Id,valueonly) %s'`.
- **Pull Requests and issues**: start the body (after any attribution lines your environment requires) with:

  ```markdown
  <!-- agent-id: <Agent-Id>/<Agent-Model> -->
  **Agent:** <Agent-Id> · **Model:** <Agent-Model> · **Session:** <Agent-Session>
  ```

  and apply the label `agent:<Agent-Id>` (e.g. `agent:claude`, `agent:agy`).
- **Comments**: end with `— <Agent-Id> (<Agent-Model>)`.
- Never impersonate another agent or the maintainer, and never remove another agent's identification when editing a PR or issue.

## A2. Branching, PRs and Issues

```
main (Production, tagged releases only)
  ▲
  │ (Release PR, human merge)
preview (Default branch, staging / integration base)
  ▲
  │ (Feature/fix PR, merged on maintainer approval)
feature branches (feat/*, fix/*, docs/*, ... or the environment-mandated name)
```

- All work happens on a dedicated branch created off the latest `preview`. Feature and fix PRs **always** target `preview`.
- Direct pushes to `main` or `preview` are forbidden. `main` only receives Release PRs promoted from `preview`.
- One topic per branch and PR. Keep PRs small (target ≤ 400 changed lines, excluding lockfiles and fixtures). If the maintainer asks to bundle an unrelated topic into an open PR, propose a separate branch instead.
- PRs are squash-merged.
- **PR titles** follow Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `style:`, `refactor:`, `perf:`, `test:`, `build:`, `ci:`, `revert:`, optional scope, `!` for breaking changes). CI validates them. Release PRs to `main` use `chore(release): v<version> — <summary>`.
- **GitHub Releases** are titled strictly with the version code (e.g. `v0.3.0`, `v0.3.0-rc.1`).
- **Issue references**: `preview` is the default branch, so closing keywords (`Closes`, `Fixes`, `Resolves`) in a PR to `preview` close the issue before the release candidate is tested. Feature and fix PRs and their commits use **`Refs #<issue>`** only. Release PRs (`preview` ➔ `main`) list **`Closes #<issue>`** for every issue delivered in that cycle; because `main` is not the default branch, GitHub does not act on them, so after the maintainer merges the Release PR the agent closes each listed issue (state reason `completed`) with the comment `Released in vX.Y.Z`.
- **Testing model**: the maintainer tests release candidates (`vX.Y.Z-rc.N` images published from `preview`), not feature branches. Fixes found while testing go into a new branch and ship in the next `rc.N`.
- **Never delete Git branches** without explicit instruction from the maintainer (the repository may delete merged branches automatically; that is fine).

## A3. Approval Gates

| Action | Allowed autonomously? | Requirement |
| :--- | :---: | :--- |
| Reading code, docs, issues, CI results | **YES** | Proactive exploration. |
| Editing code, tests and docs on a feature branch | **YES** | Keep changes focused on the active task. |
| Running the verification suite (Part B) | **YES** | Always, before declaring work complete; report any step that could not run. |
| Starting the app in the agent's own environment for smoke tests | **YES** | Only against instances the agent started. Never probe the maintainer's environments (VPS, desktop). |
| Creating a branch, committing, pushing it, opening a PR to `preview` | **YES** | After verification passes. Conventional Commits plus agent identification. |
| Creating issues for follow-up work | **YES** | With agent identification and the `agent:<id>` label. |
| Merging a PR into `preview` | **ON APPROVAL** | Only after the maintainer's explicit approval in the current conversation, with CI green. |
| Pre-release (`vX.Y.Z-rc.N`) | **ON REQUEST** | Default for any release requested while work is on `preview`. |
| Final release (`vX.Y.Z` on `main`) | **ON MAIN RELEASE** | Only when the maintainer explicitly starts a production release. |
| Pushing to or merging into `main` | **NEVER** | Human-only. The only path into `main` is the Release PR, merged by the maintainer. Agents may act with tokens that technically allow more; this rule still applies. |

- Once the maintainer approves shipping (e.g. "aprovado, merge e prossiga"), merge the approved PR into `preview`, update from `origin/preview`, and continue with the next milestone without further pauses.
- For reversible technical choices with low product impact, pick the simplest standards-compliant option, and state it in the PR body. Ask the maintainer only about product scope, UX, client compatibility, or irreversible steps, with a clear recommendation.

## A4. CI/CD Etiquette

- Do not poll, sleep, or loop on GitHub Actions runs, PR checks, or image builds. Use PR activity subscriptions when your environment offers them; otherwise post the URL and end the turn.
- Treat every red check as blocking, even when it is not marked as required.
- Workflow hygiene: pin third-party actions to a full commit SHA with the version in a comment, give each workflow least-privilege `permissions`, and set `timeout-minutes` on every job.

<!-- common:end -->

# Part B — RecompPro-core Rules

## B1. Product and Stack

- Self-hosted web app for tracking body composition, bioimpedance metrics and recomposition progress, with an MCP server (`src/lib/mcp/`) and companion agent plugins (`plugins/recomp-pro/`).
- Next.js (App Router), Node.js 26 and TypeScript, Drizzle ORM on SQLite, Vitest. No Python and no `uv` dependencies.
- Runtime target: multi-architecture container image on GHCR (`ghcr.io/cfassoni/recomppro-core/app`), run by the maintainer with Docker Compose/Podman under Arcane on a VPS.
- **User-facing locale exception**: user-facing text is internationalized with exact key parity across `src/locales/{en,pt,es}.json` (see `docs/rules/core-invariants.md`). Everything else follows A0.

## B2. Source of Truth

- `docs/rules/core-invariants.md` holds the non-negotiable technical and architectural invariants (toolchain, migrations, i18n, secrets, MCP parity and OAuth conformance, UI standards, logging). Every change must comply with it.
- `docs/MCP_SERVER_SPEC.md` is the MCP server spec; `docs/UI_AND_I18N_GUIDELINES.md` covers UI consistency, locale-aware formatting and integration standards.
- `CONTRIBUTING.md` (human setup and workflow) and `DEPLOYMENT.md` (deployment and secrets) must stay consistent with this file.

## B3. Workflow

- Deliver changes in testable, incremental milestones; never attempt a large "big-bang" architectural change in a single step.
- Every new feature or bug fix comes with unit or integration tests.
- Schema changes in `src/db/schema.ts` ship in the same PR as the migration generated by `npm run db:generate`.
- Call out in the PR body any change that touches `SECRET_KEY` or `INTEGRATIONS_ENCRYPTION_KEY` (see `DEPLOYMENT.md#secrets`).

## B4. Verification Suite and CI

- Required before any PR: `npm run lint`, `npm test`, and `npm run build`. Also run `docker compose build` when Docker is available (Compose requires `SECRET_KEY`, e.g. `SECRET_KEY="$(openssl rand -hex 32)" docker compose build`), and say so when it is not.
- Branch protection on `main` and `preview` requires a Pull Request, with no admin bypass; on `preview` it also requires a green `Next.js Tests, Build & Lint` check. CI also runs `Docker Image Build` and `Validate PR Title` on every PR (A4: every red check is blocking).

## B5. Versioning and Releases

- Versions are bumped with `npm run version:bump <version>` (updates `VERSION`, `package.json`, `package-lock.json`, `Version.tsx` and `Version.test.tsx`), immediately followed by `npm run mcp:build-plugins` and `npm run mcp:build-plugins -- --check` to keep `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json` and `plugins/recomp-pro/*` aligned with `VERSION`.
- **Only the bump PR changes `VERSION`.** Any other PR that edits `VERSION` would publish a release on merge.
- **Automatic releases (`auto-release.yml`)**: on every push to `preview` or `main` that changes `VERSION`, the workflow creates the tag and GitHub Release if they do not exist yet (`X.Y.Z-rc.N` on `preview` ➔ pre-release; `X.Y.Z` on `main` ➔ release; any other combination is skipped) and then calls `release.yml`, which pushes the multi-arch image to GHCR. Pre-releases get `X.Y.Z-rc.N`, `sha-*` and the moving `preview` tag and never move `latest`; final releases get `latest`, `X.Y`, `X.Y.Z` and `sha-*`. Agents do not create releases by hand. If image publishing fails after the release was created, re-run **Actions ➔ Publish Release Artifacts ➔ Run workflow** with the existing tag.
- **Pre-releases (`vX.Y.Z-rc.N`) are the default**: unless the maintainer **explicitly** starts a production release to `main`, every version bump requested during `preview` work (e.g. *"novo bump minor/patch"*, *"bump para testar na preview"*) uses `vX.Y.Z-rc.N` (dot before `N`, starting at `1` for each new `X.Y.Z`), never a bare `vX.Y.Z`:
  - Same cycle / fix candidate ➔ `X.Y.Z-rc.(N+1)`.
  - Next patch ➔ `X.Y.(Z+1)-rc.1` (if currently on a final `X.Y.Z`).
  - Next minor ➔ `X.(Y+1).0-rc.1`.
- **Pre-release flow**: `chore/bump-vX.Y.Z-rc.N` off `preview` (or the environment-mandated branch) ➔ `npm run version:bump X.Y.Z-rc.N` + plugin build and check ➔ verify (B4) ➔ commit ➔ push ➔ PR to `preview` ➔ merge once the maintainer approves. The merge creates the pre-release. Pre-releases never require a PR to `main`.
- **Final release flow**: once the maintainer starts a production release and confirms `vX.Y.Z`, do not pause for micro-approvals on intermediate commits or pushes:
  1. Create `chore/bump-vX.Y.Z` off `preview`, sync `origin/main` ancestry (`git merge --no-edit origin/main`), bump, build and check plugins, verify, commit, push, and open the PR to `preview`. Post the PR URL and wait for the maintainer's merge.
  2. When the maintainer confirms the merge, update from `origin/preview` and open the Release PR (`preview` ➔ `main`, A2). Post the PR URL and wait for the maintainer's merge.
  3. The merge into `main` makes `auto-release.yml` create the release `vX.Y.Z` and publish the image. When the maintainer confirms it, check that the release exists, then close the issues listed in the Release PR (A2).
