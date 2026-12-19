# Contributing to Recomp Pro

Thank you for contributing to **Recomp Pro (Core)**!

---

## 1. Development Setup

1. **Install Node.js 26**
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Database**: A local SQLite database file (`recomp_pro.db`) is created and migrated automatically on startup.
4. **Run the development server**:
   ```bash
   npm run dev
   ```

---

## 2. Branching Hierarchy & Pull Request Workflow

```text
main (Production, tagged releases only)
  ▲
  │ (Release PR: chore(release): vX.Y.Z — ...)
preview (Staging / Integration base)
  ▲
  │ (Feature / Fix PR)
feat/* | fix/* | docs/* | chore/* (Isolated branches)
```

> Coding agents follow the additional rules in [AGENTS.md](AGENTS.md), including the agent identification trailers for commits, PRs, and issues.

- **Feature & Fix Branches**: Always branch off the latest `preview` branch (`git checkout -b feat/<name> preview`).
- **Merge Method**: Pull Requests are squash-merged, one topic per PR.
- **Pull Request Target**: All feature, fix, and documentation Pull Requests **must target `preview`** (`--base preview`). Direct pushes to `preview` or `main` are forbidden and blocked by branch protection.
- **Issue Linking**: `preview` is the default branch, so closing keywords there would close issues before release testing. Feature and fix PRs reference issues with `Refs #<issue>`; the Release PR (`preview` ➔ `main`) lists `Closes #<issue>` for every delivered issue, and those issues are closed once the release is merged.

---

## 3. Conventional Commits & Semantic PR Titles

All commits and Pull Request titles must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification (validated in CI by `.github/workflows/pr-title-check.yml`):

- Allowed prefixes: `feat:`, `fix:`, `chore:`, `docs:`, `style:`, `refactor:`, `perf:`, `test:`, `build:`, `ci:`, `revert:`.
- Release Pull Requests from `preview` to `main` must use:
  ```text
  chore(release): v<version> — <summary>
  ```

---

## 4. Verification Checks

Before opening a Pull Request, ensure the verification suite passes:

```bash
# 1. Linting
npm run lint

# 2. Unit & Integration Tests (Vitest)
npm test

# 3. Production Build (Next.js App Router)
npm run build

# 4. Container Build Verification (when Docker is available)
#    Compose requires SECRET_KEY to be set, even just to build (use a .env file or inline):
SECRET_KEY="$(openssl rand -hex 32)" docker compose build
```

If your environment has no Docker daemon (common for cloud agents), state that the container build was not run.

---

## 5. Database Schema Changes (Drizzle ORM)

When modifying `src/db/schema.ts`:
1. Generate the corresponding SQL migration and snapshot:
   ```bash
   npm run db:generate
   ```
2. Commit both `src/db/schema.ts` and the generated files under `src/db/migrations/`. Migrations are applied automatically on startup via `src/instrumentation.ts`.

---

## 6. Release Process

Releases are cut by merging a version bump; the GitHub Release and the image are created automatically.

```bash
npm run version:bump <X.Y.Z-rc.N | X.Y.Z>
npm run mcp:build-plugins
npm run mcp:build-plugins -- --check
```

The bump script updates `VERSION`, `package.json`, `package-lock.json`, `src/components/Version.tsx` and its test in lockstep. Open the bump PR against `preview`. Only the bump PR may change `VERSION`.

- Merging a `X.Y.Z-rc.N` bump into `preview` makes `.github/workflows/auto-release.yml` create the pre-release `vX.Y.Z-rc.N` and publish the image with tags `X.Y.Z-rc.N`, `sha-*` and `preview`.
- Merging the Release PR (`preview` ➔ `main`) with a final `X.Y.Z` makes it create the release `vX.Y.Z` and publish `X.Y.Z`, `X.Y`, `sha-*` and `latest`.

Images are multi-architecture (`linux/amd64`, `linux/arm64`) on `ghcr.io/cfassoni/recomppro-core/app`. To re-publish an existing release, run **Actions ➔ Publish Release Artifacts** with its tag.
