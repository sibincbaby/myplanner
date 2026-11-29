# Plannotator — agent review workspace for coding agents

**Source:** <https://github.com/backnotprop/plannotator>
**Discovered:** 2026-11-29
**Viability:** 4/4

> A local, browser-based plan-annotation and code-review surface that lets you inspect what a coding agent (Claude Code, Codex, Copilot CLI, Gemini CLI) plans to do, annotate it, approve it, or return requested changes — before the agent acts.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: a minimal plan-review UI with approve/reject is a small React + file-watcher project. Fills a gap: the user uses Claude Code heavily and no review surface is in their toolkit. Novel: an annotation + return-changes loop over agent plans is specific and new. Daily utility: reviewing every agent run before approval is daily use.

---

## Overview

**Working name: `planview`.** This is a clean-room build of the plannotator concept. It is not a fork of `backnotprop/plannotator`.

`planview` watches the coding agent's plan file (or a Claude Code `/plan` output piped to a file) and opens a local browser UI where you can annotate the plan, approve it, or return a list of requested changes to the agent. The agent gets your feedback as a structured JSON file it can read in the next turn.

## Stack Recommendation

- **Backend:** Node 20, TypeScript, `ws` for a WebSocket server, `chokidar` for plan-file watching, `express` for the JSON API.
- **Frontend:** Vite + React 18, no router, single page, `codemirror` for the diff/annotation view.
- **Storage:** Plain files in `.planview/` in the repo root — no database needed for MVP.
- **CLI:** A single bin `planview` that starts the server and opens the browser.
- **Tests:** `vitest` unit tests for the annotation schema and the feedback compiler. No browser tests in the MVP.

## MVP Scope

**In scope:**
- `planview` starts a local server on `localhost:7733` and opens the browser.
- It watches `~/.config/planview/plan.json` (or a path from `--plan-file`).
- When the file changes, the UI refreshes and shows the plan as a list of steps, each with a title, description, and affected files.
- Each step has an approve / reject toggle and a free-text annotation field.
- An "Approve all and send" button writes `~/.config/planview/feedback.json` with the approval decisions and annotations.
- A Claude Code hook (`PostToolUse` on `TodoWrite` or a custom `plan` command) writes the plan file and reads the feedback file.

**Out of scope for MVP:**
- Multi-agent sessions.
- Diff-level annotations (line by line).
- Authentication.
- Persistence across sessions beyond the current feedback file.

## Implementation Phases

### Phase 1: Scaffold and file watcher
**Goal:** `planview` starts, watches a plan file, and logs changes to the terminal.
**Files:** `package.json`, `tsconfig.json`, `src/server.ts` (Express + chokidar), `src/schema.ts` (zod plan schema), `test/schema.test.ts`.
**Key steps:**
1. Define the `Plan` zod schema: `{steps: {id, title, description, files: string[]}[]}`.
2. `chokidar.watch(planFile)` on change reads and validates the file, emits over WebSocket to any connected browser.
3. `express` serves `GET /plan` (the latest plan JSON) and `POST /feedback` (writes feedback JSON).
**Verify:** Write a sample `plan.json`, start the server, curl `/plan`, confirm the JSON is returned.

### Phase 2: Browser UI
**Goal:** The UI shows the plan steps and lets the user annotate and approve each one.
**Files:** `client/index.html`, `client/src/App.tsx`, `client/src/PlanStep.tsx`, `client/vite.config.ts`.
**Key steps:**
1. `App` connects to `ws://localhost:7733/ws`, renders `PlanStep` for each step.
2. `PlanStep` shows title, description, and affected files; has an approve/reject toggle and a `<textarea>` for annotation.
3. An "Send feedback" button posts `{steps: [{id, approved, annotation}]}` to `POST /feedback`.
4. After a successful post, the UI shows a "Feedback sent" banner.
**Verify:** Open the browser, change `plan.json`, confirm the UI updates without a page reload.

### Phase 3: Claude Code hook integration
**Goal:** A Claude Code hook writes the plan file and blocks until feedback arrives.
**Files:** `src/hook.ts` (a `PlanReview` hook that writes the plan and polls for feedback), `README.md`.
**Key steps:**
1. `PlanReview` is a `PostToolUse` hook on `Bash` that intercepts the agent's planning step (or a custom slash command output).
2. It writes the plan to the watch file, opens the browser if `planview` is not already running, and polls `~/.config/planview/feedback.json` for up to 5 minutes.
3. When feedback arrives, it returns the structured feedback as `additionalContext` so the agent sees it in the next message.
4. If the user rejects a step, the hook surfaces the annotation as a `requested_change` and the agent reacts.
**Verify:** Set up the hook in `.claude/settings.json`, run an agent task, confirm the browser opens, approve/annotate, and confirm the agent continues with the feedback visible.

### Phase 4: Polish and packaging
**Goal:** Distributable as an npm package with zero extra setup.
**Files:** Update `package.json` bin, add `src/open.ts` (cross-platform browser open), CI workflow.
**Key steps:**
1. Bundle the Vite client into `dist/client/` with `tsup` for the server and `vite build` for the client. The Express server serves `dist/client/` as a static root.
2. Add `--port` and `--no-open` flags.
3. Write a `README.md` covering install, hook setup, the plan file format, and the feedback format.
4. Add a GitHub Actions CI: `npm test`, `npm run build`.
**Verify:** `npm pack --dry-run` lists only `dist/`, `README.md`, `package.json`. Install globally and run in a fresh repo.

## Estimated Effort

About 1.5 Claude Code sessions.
- **Session 1:** Phases 1 and 2 — schema, server, file watcher, browser UI, unit tests. The WebSocket live-refresh and the approve/annotate UI are the main work.
- **Session 2 (half):** Phase 3 — the hook integration and manual end-to-end test with a real agent run. Phase 4 polish.

## Potential Blockers

- **Hook timing:** The `PostToolUse` hook may not be the right integration point if the agent never calls a specific tool for planning. A slash command or a manual `planview --pipe` mode may be more reliable.
- **WebSocket in a Claude Code hook:** Hooks run in a subprocess. Opening a browser from a subprocess may not work in headless CI. Gate the auto-open behind a TTY check.
- **Plan format drift:** The plannotator project has its own plan format. If the user wants interop with plannotator rather than a clean-room tool, read the upstream schema first and align.
- **Blocking the agent:** Polling for feedback blocks the agent run. Use a generous timeout (5 min), and add a `--timeout` flag. If the server is not running, fail open (log a warning, return no feedback) so the agent is never blocked unexpectedly.
