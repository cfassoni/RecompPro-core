# Core Invariants

Non-negotiable technical and architectural rules for `RecompPro-core`. Every change must comply with them. `AGENTS.md` (Part B) points here; humans and agents read the same rules.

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

- **Docker Volume Naming (Portainer/Arcane Compatibility)**:
  - Pre-existing (legacy) named volumes are declared `external: true` so Portainer and Arcane reuse them instead of creating new ones.
