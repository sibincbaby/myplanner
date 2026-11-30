# Kokonut UI v2 — MCP-installable React component library

**Source:** <https://www.producthunt.com/posts/kokonut-ui-2>
**Discovered:** 2026-11-30
**Viability:** 3/4

> 100+ MIT-licensed React components (shadcn/ui registry format) that an AI agent can list and install over MCP with one command per component. Components arrive as editable source files in your repo. Product Hunt launch November 14, 2026.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 0/1 |
| **Total** | **3/4** |

Weekend-buildable: a personal shadcn/ui registry + a small MCP server exposing `list_components` and `install_component` is a focused weekend project. Fills a gap: when Claude Code builds UI, it re-invents the same form/card/table patterns from scratch; a personal component registry it can query and install from eliminates that. Novel: "MCP-first" component registry (the agent asks for a component and it materialises in the repo) is a fresh pattern not in the toolkit. Daily utility: 0 — only during active UI-building sessions.

---

## Overview

**Working name: `mykit`.** A personal shadcn/ui-compatible component registry with an MCP server.

`mykit` is a local directory of React components (Tailwind + Radix UI primitives, same format as shadcn/ui) with a companion MCP server. Claude Code asks `list_components` to see what is available, then calls `install_component <name>` to copy the component source into the target project, install its npm dependencies, and add any required Tailwind config.

The key insight: because the components live as source files in a known location on the developer's machine, the MCP server can copy them into any project without network access. The developer owns and can edit every component.

## Stack Recommendation

- **Registry format:** shadcn/ui v3 registry JSON — works with the standard `shadcn` CLI, so components can be installed without the MCP server too
- **Component library:** Radix UI primitives + Tailwind CSS v4 — same stack as shadcn/ui
- **MCP server:** TypeScript, `@modelcontextprotocol/sdk`, Node 20
- **Install tool:** `shadcn add <url>` for the actual file copy + dep install; the MCP server calls this via `execa`
- **Config:** `mykit.json` in the registry root (component list, registry URL for shadcn, metadata)

## MVP Scope

**In scope:**
- 5–8 personal components (Button, Card, Input, Modal, Table, Badge, Spinner, Toast) as shadcn/ui registry entries
- MCP server with two tools: `list_components` (returns name, description, dependencies) and `install_component (name, targetDir)` (runs `shadcn add` in the target directory)
- `mykit serve` to start the MCP server on a Unix socket
- Registration in `.claude/settings.json`
- Each component has a `description.md` the agent can read to understand its props

**Out of scope for MVP:**
- Component preview (Storybook / Ladle)
- Component generator (Claude Code creates a new component and saves it to the registry)
- Shared/hosted registry
- Non-React targets

## Implementation Phases

### Phase 1: Component registry structure
**Goal:** 5 components in shadcn/ui registry format, installable via `shadcn add`.
**Files:** `registry/index.json`, `registry/components/button.json`, `registry/ui/button.tsx`, etc.
**Key steps:**
1. Create `registry/index.json` following the shadcn v3 registry schema.
2. Write `button`, `card`, `input`, `modal`, `table` as registry entries — each is a JSON file pointing to source files plus a list of npm dependencies.
3. Verify: run `npx shadcn add <local-registry-url>/button` in a fresh Vite + React project; confirm the file is added and deps installed.

### Phase 2: MCP server — list_components
**Goal:** Claude Code can list available components via MCP.
**Files:** `mcp/index.ts`, `mcp/tools/list.ts`.
**Key steps:**
1. MCP server reads `registry/index.json`, returns `{name, description, dependencies}[]` for `list_components`.
2. `mykit serve` starts the MCP server on a Unix socket at `~/.config/mykit/mcp.sock`.
3. Register in `.claude/settings.json` under `mcpServers`.
4. Verify: start Claude Code, ask "what UI components do you have?"; confirm the list is returned.

### Phase 3: install_component tool
**Goal:** Claude Code can install a component into the current project.
**Files:** `mcp/tools/install.ts`.
**Key steps:**
1. `install_component(name, targetDir)` resolves the registry URL for the component and runs `npx shadcn@latest add <url> --path <targetDir>` via `execa`.
2. Streams stdout/stderr back as the tool response so Claude Code can see the install progress.
3. Returns the list of files created and the deps installed.
4. Verify: ask Claude Code "install the Modal component into ./src/components"; confirm the file appears and the import works.

### Phase 4: Add 3–5 more components + description.md
**Goal:** The registry has 8 components, each with a description the agent can read.
**Files:** `registry/components/badge.json`, `spinner.json`, `toast.json`, `description.md` per component.
**Key steps:**
1. Add Badge, Spinner, Toast components.
2. Each component directory has a `description.md` with props, usage example, and known limitations.
3. Add a `describe_component(name)` MCP tool that returns the description.
4. Verify: ask Claude Code "describe the Toast component"; confirm it returns the markdown.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** Phases 1–4. The shadcn registry format is well-documented; the MCP server is a small TypeScript wrapper.

## Potential Blockers

- **shadcn v3 registry schema:** The registry format is under active development; pin to the latest stable version and check for breaking changes before building.
- **npm install in a subprocess:** `execa` running `npx shadcn` in a target directory requires that directory to have a `package.json`; add a check and a helpful error if it doesn't.
- **Unix socket portability:** Unix sockets don't work on Windows; use a TCP port as the transport if cross-platform support matters.
- **Peer dependency conflicts:** Radix UI and Tailwind v4 have peer dependency constraints; test each component in a fresh project before adding it to the registry.
