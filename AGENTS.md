# Workspace Agent Rules

These rules apply to every coding agent working on this repository (Claude Code, Google Antigravity, and any agent adopted later). `CLAUDE.md` imports this file; other agents read it directly.

## 0. Execution Environment (Cloud-First, Agent-Agnostic)

- Agents run in ephemeral cloud environments. Do not assume a fixed local machine, a persistent working copy, or tools installed on the maintainer's desktop.
- Use the Git and GitHub credentials provided by the execution environment. Never rely on personal SSH keys, global host credentials, or locally installed plugins.
- Rules in this file describe required outcomes (e.g. "open a PR targeting `preview`"), not specific tools. Use whichever CLI or API your environment supports to achieve them.
- If your environment mandates a branch name (e.g. `claude/*`), use it; otherwise use `<type>/<slug>` (`feat/`, `fix/`, `docs/`, `chore/`). The Conventional Commits type always appears in the PR title, which is what CI validates.
- Anything not committed and pushed is lost when the environment is reclaimed. Push work-in-progress branches before ending a session.
- Always state which verification steps ran and which could not run in your environment (e.g. no Docker daemon).
- **Language**: everything written to the repository or GitHub (code, comments, docs, commit messages, PR/issue titles and bodies, GitHub comments, release notes) is in English (en_US). Replies to the maintainer in chat follow the maintainer's language (currently Portuguese).
- **Environment limits**: if your environment refuses a GitHub operation this file asks for (e.g. some cloud sessions cannot edit branch protection), do not work around it. Tell the maintainer what is needed and give a ready-to-use link to the setting or page.

## Agent Identification (Required)

Every commit, Pull Request, issue, and GitHub comment created by an agent must identify the agent. GitHub may show the maintainer's account as the author, so identification lives in the content itself.

- **Agent ID fields**:
  - `Agent-Id`: the agent's short lowercase ID from the registry below.
  - `Agent-Model`: the exact model ID in use, as reported by your environment (e.g. `claude-opus-5-5`). If the environment does not expose an ID, use the model name shown in the agent's settings, lowercase with hyphens; never guess a version.
  - `Agent-Session`: session URL or ID, when the environment exposes one; omit otherwise.
- **Registry**: `claude` (Claude Code), `agy` (Google Antigravity). New agents (e.g. `codex`, `hermes`, `openbot`) are added here by the maintainer before they start contributing. An agent without a registered ID must ask the maintainer instead of inventing one.
- **Commits**: append the fields as Git trailers after a blank line at the end of the message, keeping any `Co-Authored-By` trailer your environment adds:

  ```text
  feat: add weekly volume chart to workout stats

  Adds a stacked bar chart of weekly training volume per muscle group.

  Refs #190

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

---

## 1. Development & Branching Hierarchy

```
main (Production, tagged releases only)
  ▲
  │ (User-Approved Release PR)
preview (Staging / Integration base)
  ▲
  │ (User-Approved Feature/Fix PR)
feat/* | fix/* | docs/* (Isolated feature branches)
```

- **Branch Hierarchy & PR Targets**:
  - All feature and task development must occur on dedicated feature branches (e.g., `feat/<feature-name>`, `fix/<bug-name>`, or the branch name mandated by the environment; see §0).
  - Pull Requests from feature branches must **ALWAYS** target the **`preview`** branch.
  - Direct pushes to `main` or `preview` are strictly forbidden. Branch protection on both branches requires a Pull Request (and, on `preview`, a green `Next.js Tests, Build & Lint` check), with no admin bypass. CI also runs `Docker Image Build` and `Validate PR Title` on every PR; treat any red check as blocking even if it is not marked required.
  - The `main` branch is strictly reserved for release cutovers promoted from `preview`.

- **Semantic Pull Request & Release Titles**:
  - All Pull Request titles must strictly follow Conventional Commits format (`feat:`, `fix:`, `chore:`, `docs:`, `style:`, `refactor:`, `perf:`, `test:`, `build:`, `ci:`, `revert:`).
  - For Release Pull Requests from `preview` to `main`, always use: `chore(release): v<version> — <summary>` so that PR title semantic validation passes.
  - For GitHub Releases, the release title must be **strictly the version code** (e.g., `v0.7.0`), with **no descriptive text or subtitle**.

- **Link and Close GitHub Issues**:
  - `preview` is the repository's default branch, so GitHub auto-closes any issue named with a closing keyword (`Closes`, `Fixes`, `Resolves`) as soon as the PR merges into `preview`, before the maintainer has tested the release candidate.
  - Feature and fix Pull Requests targeting `preview` must therefore reference issues with **`Refs #<issue_number>`** only, never with closing keywords. The same applies to commit messages.
  - Every Release Pull Request (`preview` ➔ `main`) must list **`Closes #<issue_number>`** for every issue delivered in that release cycle. Because `main` is not the default branch, GitHub does not act on these keywords, so after the maintainer merges the Release PR the agent closes each listed issue explicitly (state reason `completed`) with a comment naming the release (`Released in vX.Y.Z`).

- **Testing Model (Release Candidates, Not Branches)**:
  - The maintainer tests release candidates, not feature branches. After review and green CI, PRs are merged into `preview` on the maintainer's approval; a pre-release bump (`vX.Y.Z-rc.N`) publishes the image to GHCR, and the maintainer pulls it on the VPS (Arcane/podman) to test.
  - Fixes found while testing a release candidate go into a new branch and ship in the next `rc.N`.

- **Streamlined Release Cutover Workflow**:
  - Once the user initiates a release and confirms the target version (`vX.Y.Z`), do NOT pause for separate micro-approvals on intermediate commits, branch pushes, or tag creation:
    1. Create `chore/bump-vX.Y.Z` off `preview` (or the environment-mandated branch), sync `origin/main` ancestry (`git merge --no-edit origin/main`), run `npm run version:bump X.Y.Z`, run `npm run mcp:build-plugins` and `npm run mcp:build-plugins -- --check`, verify build/tests, commit, push, and open the PR targeting `preview`. Output the PR URL and wait for the user's manual merge.
    2. As soon as the user confirms the bump PR is merged into `preview`, update from `origin/preview` and open the Release PR (`preview` ➔ `main`). Output the PR URL and wait for the user's manual merge.
    3. Merging the Release PR into `main` makes `auto-release.yml` create the GitHub Release and tag `vX.Y.Z` on the merge commit and publish the image (`latest`, `X.Y`, `X.Y.Z`, `sha-*`). As soon as the user confirms the merge, check that the release exists, then close every issue listed with `Closes #N` in the Release PR (see **Link and Close GitHub Issues**).

- **Provisional Pre-Release Bumps (`-rc.N`) on `preview`**:
  - **Default Rule for Bumps in `preview`:** Unless the user **explicitly** initiates a production release cutover to `main`, **every** version bump requested during `preview` work (e.g., *"novo bump minor/patch"*, *"bump para testar na preview"*) MUST use a pre-release version `vX.Y.Z-rc.N` (dot before `N`, starting at `1` for each new `X.Y.Z` target — e.g., `0.8.2-rc.1` ➔ new minor `0.9.0-rc.1`, or next fix candidate `0.9.0-rc.2` — NEVER a bare `vX.Y.Z`).
  - **Branch & Increment Semantics:**
    - Previous version `X.Y.Z-rc.N` or `X.Y.Z`:
      - Same cycle / pre-release fix candidate ➔ increment `rc.(N+1)` on the same `X.Y.Z`.
      - Next patch bump on `preview` ➔ `X.Y.(Z+1)-rc.1` (if currently on `X.Y.Z`), or finalize `X.Y.Z-rc.1` if already staged.
      - Next minor bump on `preview` ➔ `X.(Y+1).0-rc.1`.
  - **Full Streamlined Pre-Release Flow:** `chore/bump-vX.Y.Z-rc.N` off `preview` ➔ `npm run version:bump X.Y.Z-rc.N` + `npm run mcp:build-plugins` (`--check`) ➔ verify (`lint`, `test`, `build`) ➔ commit ➔ push ➔ PR targeting `preview` ➔ merge into `preview` once the maintainer approves. The merge makes `auto-release.yml` create the GitHub pre-release `vX.Y.Z-rc.N` on the merge commit (title strictly equal to the version code) and publish the image; agents do not create releases by hand.
  - **Automatic releases (`auto-release.yml`)**: on every push to `preview` or `main` that changes `VERSION`, the workflow creates the tag and GitHub Release if they do not exist yet (`X.Y.Z-rc.N` on `preview` ➔ pre-release; `X.Y.Z` on `main` ➔ release; any other combination is skipped) and then calls `release.yml`, which pushes the multi-arch image to GHCR. Pre-releases get `X.Y.Z-rc.N`, `sha-*` and the moving `preview` tag and must **NEVER** move `latest`; final releases get `latest`, `X.Y`, `X.Y.Z` and `sha-*`. Pre-releases never require a PR to `main`.
  - **Only the bump PR changes `VERSION`.** Any other PR that edits `VERSION` would publish a release on merge.
  - If image publishing fails after the release was created, re-run it with **Actions ➔ Publish Release Artifacts ➔ Run workflow** and the existing tag (`workflow_dispatch`). A release created by hand in the GitHub UI still publishes through the `release` event.
  - The final release still follows the Streamlined Release Cutover Workflow (`preview` ➔ `main`, human merge, GitHub Release `vX.Y.Z` targeting `main`).

- **Streamlined Post-Approval Feature Delivery Flow**:
  - Once the maintainer approves shipping (e.g., `"aprovado, merge e prossiga"`), do NOT pause between opening the PR and merging into `preview`:
    1. Commit on the feature branch, push, open the PR targeting `preview`, and merge it into `preview`.
    2. Update from `origin/preview`, create the next branch off `preview`, and proceed immediately with the next milestone.

- **Zero-Polling on Remote CI/CD & GitHub Procedures (Token Conservation)**:
  - Do NOT poll, sleep, or loop checking status of GitHub Actions workflows, CI runs, PR checks, or release image builds.
  - If your environment offers event subscriptions for PR activity (CI results, reviews, comments), use them instead of polling.
  - Once a remote action requiring asynchronous human review/merge (release PRs to `main`, unapproved PRs, GitHub Releases) is executed, output the relevant GitHub URL to the user and immediately end the turn. The user will monitor remote status asynchronously and return to the agent if any follow-up is needed.

---

## 2. Hard Autonomy Boundaries (The Approval Gates)

| Action | Allowed Autonomously? | Protocol / Requirement |
| :--- | :---: | :--- |
| **Researching codebase / reading files** | **YES** | Proactive exploration. |
| **Editing code files** | **YES** | Keep changes isolated and focused on the active task. |
| **Running verification suite (`lint`, `test`, `build`)** | **YES** | Always verify before declaring work complete; report any step your environment could not run. |
| **Starting the app inside the agent's own environment for smoke tests** | **YES** | Automated checks (curl, Playwright) against an instance the agent started. Never probe the maintainer's environments. |
| **Creating a feature branch (`fix/*`, `feat/*`)** | **YES** | Always branch off latest `preview`. |
| **Committing on a feature branch** | **YES** | Use Conventional Commits plus the Agent Identification trailers. |
| **Pushing feature branch & Opening PR to `preview`** | **YES** | Allowed on isolated branches after passing verification; always target `preview`. |
| **Merging PRs into `preview`** | **ON APPROVAL** | Only after the maintainer's explicit approval in the current conversation, with CI green. |
| **Pre-Release Bump (`vX.Y.Z-rc.N` on `preview`)** | **ON BUMP REQUEST** | Default for any version bump requested on `preview`. The bump PR's merge creates the pre-release automatically (`auto-release.yml`). |
| **Final Release Bump PR, Release PR & Tag (`vX.Y.Z` on `main`)** | **ON MAIN RELEASE** | Only when the user explicitly initiates a production release to `main`: bump PR (`➔ preview`), Release PR (`➔ main`), wait for human merge into `main`; the final GitHub Release is created automatically. |
| **Pushing or Merging into `main`** | **NEVER** | **Human-only.** Agents must not merge, push to, or open a merge path into `main` other than the Release PR. Agents often act with the maintainer's token, so this rule is enforced by instruction and must never be bypassed. |

---

## 3. Technical & Architectural Invariants

- **100% Pure Node.js Toolchain (Zero Python)**:
  - The application runtime and developer tooling are strictly Node.js 26 and TypeScript.
  - Version bumping is managed via `npm run version:bump <version>` (updating `VERSION`, `package.json`, `package-lock.json`, `Version.tsx`, and `Version.test.tsx`), immediately followed by `npm run mcp:build-plugins` and `npm run mcp:build-plugins -- --check` to keep `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, and `plugins/recomp-pro/*` aligned with `VERSION`.

- **Database Migrations (Drizzle ORM)**:
  - Schema changes in `src/db/schema.ts` must include corresponding Drizzle migration scripts generated via `npm run db:generate`.
  - Migrations run automatically on startup via `src/instrumentation.ts`. Direct/manual changes to production databases are strictly forbidden.

- **Zero-FOUC, Hydration-Safe i18n & Client Persistence**:
  - All user-facing text, tooltips (`title`), screen reader descriptions (`aria-label`), and menu/button labels must be fully internationalized with exact key parity across `src/locales/{en,pt,es}.json`.
  - Server components (e.g., `src/app/layout.tsx`) must **NEVER** import client-only `react-i18next` modules. Use pure server-safe helpers (`src/lib/locale.ts`) with native `next/headers` (`cookies()`, `headers()`) to prevent React hydration errors (Error #418) and flashes of untranslated content (FOUC).
  - Client components (`AuthProvider`) must only synchronize initial language from SSR props on mount (e.g., in `useEffect` on initial mount) and never perform synchronous render-body resets that overwrite user selections.
  - Browser cookie utilities (`setLanguageCookie`) must condition `;Secure` on HTTPS (`window.location.protocol === 'https:'`) to ensure cookies persist properly on `http://localhost` and HTTP Docker environments.

- **Unit-Aware Spreadsheet & Data Importers**:
  - CSV/XLSX parsers and import utilities must inspect unit tokens (`%`, `kg`, `kcal`, `m²`) during header classification rather than performing strip-only normalization. Metrics sharing common names (e.g., skeletal muscle percentage vs skeletal muscle mass in kg, total muscle mass, muscle rate) must map unambiguously to their respective database fields.

- **Dynamic Runtime Configuration (Zero-Rebuild Flags)**:
  - Feature flags (like `ENABLE_WIP_PAGES`) must be read on the server (`layout.tsx`) and injected into context/props so that environment variable changes in `docker-compose.yml` take effect upon container restart without requiring Docker image rebuilds.

- **Server Secrets**:
  - `SECRET_KEY` (or `JWT_SECRET`) is required in production; `src/lib/secrets.ts` makes the server exit at startup when it is missing, shorter than 16 characters, or the legacy default. Never reintroduce a hardcoded fallback secret in code or compose files; compose files use `${SECRET_KEY:?...}`.
  - Changing `SECRET_KEY` or `INTEGRATIONS_ENCRYPTION_KEY` on an existing install signs users out and/or requires reconnecting integrations (see `DEPLOYMENT.md#secrets`); call this out in any PR that touches them.

- **Brand Sanitization in Client Storage**:
  - Never use legacy branding identifiers (`fitdays*`) in client-accessible storage (`localStorage`, session cookies, URL query params). Always use active brand namespaces (`recomp_pro_*` / `recomp_*`).

- **Infrastructure & Operational Logging**:
  - All Node.js server logging and Docker container shell commands/init containers must format timestamps with `[YYYY-MM-DD HH:MM:SS]` for observability.
  - Always specify explicit `name` properties for Docker named volumes (e.g., `volumes: recomp_pro_data: name: recomp_pro_data`) to prevent Docker Compose from prefixing project names.

- **MCP Feature Parity Invariant (`docs/MCP_SERVER_SPEC.md` §5.3 & §7.4)**:
  - New backend domain capabilities must be implemented in `src/lib/services/<domain>Service.ts` first, with `/api/*` Route Handlers acting as thin HTTP adapters, and evaluated/exposed in `src/lib/mcp/modules/<domain>.ts` (registered in `ALL_MCP_MODULES` and verified by `src/lib/mcp/__tests__/registry.test.ts`).
  - Hard-excluded security operations (account deletion, full data wipe, password changes/resets, email changes/verification, third-party integration credential setup/disconnect/webhook rotation, OAuth grant/PAT management) must remain strictly Web-UI-only and never be exposed via MCP tools.

- **MCP OAuth 2.1 & SEP-2640 Wire Conformance Invariants**:
  - CIMD/DCR and `/oauth/token` must support both public PKCE (`"none"`) and asymmetric RFC 7523 `"private_key_jwt"` clients (e.g., ChatGPT CIMD with `jwks_uri`, optional `client_id` in token form body when `client_assertion` is supplied, SSRF-safe JWKS caching with key-rotation retry, and `jti` replay protection). `getCanonicalOrigin(req)` must preserve `https://` behind reverse proxies sending `Host` + `X-Forwarded-Proto` even when `X-Forwarded-Host` is absent.
  - SEP-2640 (`io.modelcontextprotocol/skills`) responses must remain schema-compliant with MCP Inspector conformance checks: `skills/list` returns entries with `{ uri: "skill://<slug>/SKILL.md", frontmatter (matching SKILL.md YAML keys 1:1), resources: [{ uri, digest: "sha256:<hex>", size, mimeType }] }`; `skills/get` returns `{ skill }`; `resources/directory/read` returns `{ resources }`.

- **End-User AI Surfaces UX Standard**:
  - End-user navigation and headings must use human-friendly labels (`"AI Assistants"` / `"Assistentes de IA"` / `"Asistentes de IA"`) rather than protocol acronyms (`"AI / MCP"`).
  - Keep primary flows centered on plain-language connection steps, official platform docs links, and example prompts; place developer-only artifacts (`.zip` plugin bundles, `mcpServers` JSON snippets, PATs) under collapsed *Advanced Options* disclosures.

- **Modal & Drawer Dismissal Ergonomics**:
  - All dialogs, sheets, modals, and slide-over drawers must support dismissal via backdrop/overlay click and the `Escape` keyboard key (with cleaned-up event listeners in `useEffect`), in addition to explicit close buttons.

- **Non-Destructive Background Revalidation**:
  - Re-fetching or syncing data following user actions (e.g., CSV imports, form submissions) must use silent/background revalidation flags rather than setting page-level loading spinners that unmount active modal windows, feedback banners, or summary cards.

- **Data Table Ergonomics & Action Icon Standards**:
  - Table scrolling must be contained within the table container card (`max-h-[...] overflow-y-auto` with sticky headers `sticky top-0 bg-card z-10`) rather than forcing full-page scrolling.
  - Row action icons must use consistent ghost button styling (`hover:bg-muted/80`, no mismatched borders or shadows), and table rows should trigger primary drill-downs on click.
  - Analytical charts and tabular views must share uniform time-horizon filter presets (`All`, `1M`, `3M`, `6M`, `1Y`).

---

## 4. DOs and DON'Ts Reference Table

### DOs

- **DO** keep all active work isolated on dedicated `feat/*` or `fix/*` branches (or the branch name mandated by the environment).
- **DO** run and pass `npm run lint`, `npm test`, and `npm run build` before presenting completed work; also run `docker compose build` when Docker is available (Compose requires `SECRET_KEY`, e.g. `SECRET_KEY="$(openssl rand -hex 32)" docker compose build`), and say so when it is not.
- **DO** identify yourself in every commit, PR, issue, and comment as defined in **Agent Identification**.
- **DO** leave functional testing to the maintainer on release candidates (`vX.Y.Z-rc.N`) before any release to `main`.
- **DO** reference issues with `Refs #64` in feature PRs and commits; use `Closes #64` only in Release PRs to `main`, then close those issues after the release merge.
- **DO** use `chore(release): vX.Y.Z — ...` for release PR titles to satisfy Semantic PR CI checks.
- **DO** output the GitHub URL directly upon creating PRs or releases and yield immediately without entering polling loops.
- **DO** ensure Docker volumes use explicit names (e.g., `recomp_pro_data`) and legacy volumes use `external: true` for Portainer/Arcane compatibility.
- **DO** write comprehensive unit/integration tests for every newly added feature or bug fix.
- **DO** consult [docs/UI_AND_I18N_GUIDELINES.md](docs/UI_AND_I18N_GUIDELINES.md) for UI consistency, locale-aware formatting, and integration standards.
- **DO** push work before ending a session; the environment's working copy is not persistent.

### DON'Ts

- **DON'T EVER** push directly to `main` or merge PRs into `main` — promotions to `main` are strictly human-only.
- **DON'T EVER** rely on personal SSH keys, global host credentials, or tools that only exist on the maintainer's machine.
- **DON'T EVER** merge a PR into `preview` without the maintainer's explicit approval.
- **DON'T EVER** target `main` directly for feature PRs (all feature PRs must target `preview`).
- **DON'T EVER** use closing keywords (`Closes`, `Fixes`, `Resolves`) in feature PRs or commits targeting `preview`; they close issues before the release candidate is tested.
- **DON'T EVER** poll or wait in loops for GitHub Actions, CI checks, or release image builds.
- **DON'T EVER** invent an `Agent-Id`, use another agent's ID, or omit agent identification.
- **DON'T EVER** perform synchronous language resets inside component render bodies based on static SSR props.
- **DON'T EVER** strip unit indicators (`%`, `kg`) before classifying spreadsheet columns with overlapping names.
- **DON'T EVER** introduce Python scripts or `uv` dependencies into the repository.
- **DON'T EVER** import `react-i18next` inside Next.js Server Components.
- **DON'T EVER** delete Git branches without explicit user instruction.
- **DON'T EVER** attempt large "big-bang" architectural changes in a single step; always deliver in testable, incremental milestones.
- **DON'T EVER** probe the maintainer's own environments (VPS, desktop) with `curl` or similar; smoke tests run only against instances the agent started in its own environment.
