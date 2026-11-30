# agentdex — coding agent session analytics dashboard

**Source:** <https://socket.dev/npm/package/agentdex>
**Discovered:** 2026-11-30
**Viability:** 4/4

> Local analytics and search tool for AI coding agent conversations from Cursor, Claude Code, Codex, and OpenCode. `dex stats` opens an analytics dashboard; data stays local with no telemetry. MIT-licensed.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: a session-log parser + local web dashboard is a focused weekend project. Fills a gap: despite heavy daily Claude Code use, there is no way to review cost by session, tokens wasted on retries, or which tool calls dominate the context. Novel: cross-agent session analytics (Claude Code + Codex + OpenCode) in a single local CLI is not covered by existing tools. Daily utility: reviewing yesterday's sessions each morning is an instant habit.

---

## Overview

**Working name: `sessionlens`.** A clean-room local CLI + dashboard for coding agent session analytics.

`sessionlens` reads the session log files written by Claude Code (`.claude/session_*.jsonl`), Codex (`~/.codex/logs/`), OpenCode, and Cursor, normalises them into a common schema, and serves a local web dashboard. The dashboard shows:

- **Session list:** date, agent, total tokens in/out, estimated cost (using public per-model pricing), duration
- **Tool call breakdown:** which tools consumed the most tokens this session
- **Error timeline:** tool calls that returned errors, with the error message and surrounding context
- **Search:** full-text search across session messages

All data stays local in a SQLite database. No network calls.

## Stack Recommendation

- **CLI:** Node 20, TypeScript, `commander` for the CLI, `tsx` for dev, `esbuild` for packaging
- **Parsers:** one module per agent (Claude Code JSONL, Codex JSONL, OpenCode JSONL, Cursor SQLite)
- **Storage:** SQLite via `better-sqlite3` — a single `~/.sessionlens/db.sqlite` file
- **Dashboard:** Vite + React 18, Recharts for charts, served by an Express static server
- **Pricing config:** `~/.sessionlens/pricing.json` with per-model in/out prices; bundled defaults match current public rates
- **Tests:** `vitest` unit tests for each parser

## MVP Scope

**In scope:**
- `sessionlens sync` reads all log files, upserts into SQLite
- `sessionlens stats` opens the dashboard in the default browser
- Dashboard: session list table, tokens in/out, estimated cost, duration
- Dashboard: tool call breakdown chart for the selected session (bar chart, tokens per tool)
- Dashboard: error timeline for the selected session
- Claude Code JSONL parser (primary target)
- Codex JSONL parser

**Out of scope for MVP:**
- OpenCode and Cursor parsers (add in Phase 4)
- Full-text search
- Week/month aggregate views
- Alert thresholds

## Implementation Phases

### Phase 1: Claude Code JSONL parser + SQLite schema
**Goal:** `sessionlens sync` reads Claude Code sessions and stores normalised events in SQLite.
**Files:** `src/parsers/claude-code.ts`, `src/db.ts` (SQLite schema + upsert), `tests/parsers/claude-code.test.ts`.
**Key steps:**
1. Define schema: `sessions(id, agent, started_at, ended_at, model)` and `events(id, session_id, turn, role, tool_name, tokens_in, tokens_out, error, raw_json)`.
2. `ClaudeCodeParser.parse(filePath)` reads the JSONL, extracts per-turn token usage and tool calls, returns `NormalisedSession`.
3. `db.upsertSession()` and `db.upsertEvents()` with `INSERT OR IGNORE` on the event ID (derived from session_id + turn index).
4. Verify: run `sessionlens sync` on a real Claude Code session log; check the SQLite rows.

### Phase 2: Dashboard — session list + cost
**Goal:** `sessionlens stats` opens a browser showing the session list with costs.
**Files:** `client/src/App.tsx`, `client/src/SessionTable.tsx`, `src/server.ts` (Express + `/api/sessions`).
**Key steps:**
1. `GET /api/sessions` returns sessions ordered by `started_at DESC`, each with `total_tokens_in`, `total_tokens_out`, `estimated_cost_usd` (computed from pricing.json).
2. `SessionTable` renders date, agent, model, tokens, cost, duration; clicking a row selects it.
3. Verify: open the dashboard; confirm sessions appear with correct token counts.

### Phase 3: Tool call breakdown + error timeline
**Goal:** Clicking a session shows per-tool token breakdown and errors.
**Files:** `client/src/ToolBreakdown.tsx`, `client/src/ErrorTimeline.tsx`, `src/server.ts` (`/api/session/:id/tools`, `/api/session/:id/errors`).
**Key steps:**
1. `GET /api/session/:id/tools` groups events by `tool_name`, sums `tokens_in + tokens_out`, returns sorted list.
2. `ToolBreakdown` renders a horizontal bar chart (Recharts) with one bar per tool.
3. `GET /api/session/:id/errors` returns events where `error IS NOT NULL`.
4. `ErrorTimeline` renders a timeline of error events with the error message and turn number.
5. Verify: select a session that had Bash errors; confirm the timeline shows them.

### Phase 4: Codex parser + sync automation
**Goal:** Codex sessions are also tracked; `sync` can run automatically.
**Files:** `src/parsers/codex.ts`, `src/watcher.ts` (chokidar for auto-sync), `tests/parsers/codex.test.ts`.
**Key steps:**
1. `CodexParser.parse()` reads Codex log format and maps to `NormalisedSession`.
2. `sessionlens watch` runs `chokidar` on the log directories and re-syncs on change (useful as a background daemon).
3. Add a `--watch` flag to `sessionlens stats` that auto-refreshes the dashboard when new sessions are synced.
4. Verify: run a Codex session while `sessionlens watch` is running; confirm the dashboard updates within 5 s.

## Estimated Effort

About 1.5 Claude Code sessions.
- **Session 1:** Phases 1 and 2 — parser, schema, server, session list table.
- **Session 2 (half):** Phase 3 (tool breakdown + error timeline) and Phase 4 (Codex parser + watcher).

## Potential Blockers

- **Log format stability:** Claude Code's JSONL format is undocumented and may change between versions; pin to a tested version and add a schema-validation guard.
- **Token count accuracy:** Per-turn token counts in the JSONL may be cumulative or per-turn depending on the version; validate against the actual API usage numbers.
- **Pricing drift:** Model prices change; make the pricing file easy to update and document the update process.
- **Large sessions:** Very long sessions (100k+ events) may be slow to parse; add a progress bar and consider batch inserts.
