# Headroom — token compression layer for coding agents

**Source:** <https://github.com/chopratejas/headroom>
**Discovered:** 2026-11-30
**Viability:** 4/4

> Middleware that sits between your coding agent and the LLM. It compresses tool outputs, logs, RAG chunks, files, and conversation history before they reach the model — with originals stored locally and retrievable on demand. Claims 60–95% token reduction on JSON/structured data, 15–20% on code.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: a minimal compression proxy for one tool type (e.g. Bash output) is a focused weekend project. Fills a gap: running Claude Code heavily generates expensive tool outputs; no compression layer is in the toolkit. Novel: 60-95% reduction on structured outputs via local-first reversible compression is a distinct approach. Daily utility: every agent session benefits from lower token usage.

---

## Overview

**Working name: `ctx-trim`.** A clean-room inspired build, not a fork of headroom.

`ctx-trim` is a lightweight middleware daemon that intercepts tool call responses before they reach the LLM context. For each tool type (Bash, file read, search results) it applies the most appropriate compression strategy:

- **Bash output:** strip ANSI codes, deduplicate repeated log lines, truncate stack traces to the first unique frame chain
- **File reads:** suppress unchanged file sections using a session-local diff cache
- **Search/JSON results:** flatten nested structures, omit null/empty fields, deduplicate array values

Compressed chunks are stored in a local SQLite cache keyed by content hash. When the LLM requests the original (`retrieve <id>`), `ctx-trim` serves it from the cache without a re-read.

## Stack Recommendation

- **Language:** Python 3.12 (fast startup, `uv` for packaging)
- **Compression:** `zstandard` for binary, custom rule-based text compressors per tool type
- **Cache:** SQLite via `sqlite-utils` — single file, no server
- **Integration:** Claude Code hook (`PostToolUse`) to intercept tool responses; `headroom wrap claude` pattern for other agents
- **Config:** `~/.config/ctx-trim/rules.toml` per tool type
- **Tests:** `pytest` unit tests per compressor

## MVP Scope

**In scope:**
- `PostToolUse` hook for Claude Code that intercepts Bash, Read, and WebSearch tool responses
- Three compressors: Bash (ANSI strip + dedup lines), Read (session diff cache), JSON (flatten + drop nulls)
- Local SQLite cache with auto-expiry (7 days default)
- A `retrieve <id>` tool the agent can call to get the original
- `ctx-trim stats` command: tokens saved this session, cache hit rate
- Config file with per-tool enable/disable flags

**Out of scope for MVP:**
- Streaming support
- Semantic compression (LLM-based summarisation)
- Multi-agent session sharing
- UI dashboard

## Implementation Phases

### Phase 1: Bash compressor + hook
**Goal:** `ctx-trim` intercepts Bash output and returns a compressed version to Claude Code.
**Files:** `src/compressors/bash.py`, `src/cache.py` (SQLite), `src/hook.py` (PostToolUse hook script), `tests/test_bash.py`.
**Key steps:**
1. `BashCompressor.compress(raw: str) -> (compressed: str, id: str)` — strips ANSI, deduplicates, truncates stack traces.
2. `Cache.put(id, raw)` and `Cache.get(id)` backed by SQLite `chunks(id, compressed, original, created_at)`.
3. `hook.py` reads the tool response from `$CLAUDE_TOOL_RESPONSE`, runs the compressor, writes the compressed result back.
4. Register in `.claude/settings.json` as a `PostToolUse` hook on `Bash`.
**Verify:** Run `ls -laR /` via Claude Code; confirm the hook fires and the response visible to the agent is shorter.

### Phase 2: Read and JSON compressors
**Goal:** File reads and JSON results are also compressed.
**Files:** `src/compressors/read.py`, `src/compressors/json_comp.py`, `tests/test_read.py`, `tests/test_json.py`.
**Key steps:**
1. `ReadCompressor` maintains a session diff cache: on the first read it stores the full file; on subsequent reads it outputs only changed lines with line numbers.
2. `JsonCompressor` flattens nested objects, removes nulls/empties, and deduplicates arrays.
3. Update `hook.py` to dispatch to the right compressor based on `$CLAUDE_TOOL_NAME`.
**Verify:** Read the same file twice; confirm the second read shows only a diff. Send a large JSON search result; confirm the compressed version is materially shorter.

### Phase 3: `retrieve` tool and stats
**Goal:** The agent can recover originals; the user can see savings.
**Files:** `src/retrieve.py` (MCP tool), `src/stats.py`, `ctx-trim` CLI entry point.
**Key steps:**
1. Register `retrieve` as a Claude Code slash command or MCP tool that calls `Cache.get(id)` and returns the original.
2. `ctx-trim stats` queries the cache for the current session and prints: raw tokens (estimated), compressed tokens, % saved, cache hit rate.
3. Add a `config` command to enable/disable per compressor.
**Verify:** Ask Claude Code to retrieve a compressed chunk by its ID; confirm the original is returned verbatim.

### Phase 4: Packaging
**Goal:** `pip install ctx-trim` works; a one-command hook setup.
**Files:** `pyproject.toml`, `README.md`, `ctx-trim setup` command.
**Key steps:**
1. `ctx-trim setup` reads `.claude/settings.json` and adds the hooks for all tool types.
2. Package on PyPI via `uv publish`.
3. Write a README with a "before/after" token count example.
**Verify:** Fresh environment, `pip install ctx-trim && ctx-trim setup`, run a Claude Code session, confirm hooks fire.

## Estimated Effort

About 1.5 Claude Code sessions.
- **Session 1:** Phases 1 and 2 — the three compressors, the SQLite cache, the hook integration.
- **Session 2 (half):** Phase 3 (retrieve + stats) and Phase 4 (packaging + README).

## Potential Blockers

- **Hook environment:** The `PostToolUse` hook receives `$CLAUDE_TOOL_RESPONSE` as a JSON string; check the exact env-var schema before building the hook.
- **Token counting:** Estimating "tokens saved" without calling the tokeniser is approximate. Use a heuristic (characters / 4) for the stats command; note the approximation in the UI.
- **Semantic compression:** Aggressive summarisation (LLM-based) is out of scope for the MVP to avoid recursive LLM calls, but it is the natural Phase 5.
- **Context window drift:** If the agent's visible context differs significantly from what the hook saw, the agent may refer to content that was compressed away. Add a warning if `retrieve` is called more than 3 times in a session.
