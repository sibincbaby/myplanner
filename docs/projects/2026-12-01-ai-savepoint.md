# AI Savepoint

**Source:** <https://github.com/YildizDikme/ai-savepoint>
**Discovered:** 2026-12-01
**Viability:** 3/4

> Session diary and logging for Claude Code with a project dashboard. It matches the dev-productivity and diary interests, and its zero-infrastructure design is easy to copy.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 0/1 |
| Daily utility | 1/1 |
| **Total** | **3/4** |

Weekend_buildable 1 (score 1 if the MVP is a focused sprint, 0 if it needs months): a plugin that reads Claude session JSONL files and git history, injects a last-session note and adds search is a one-to-two session build, and the desktop dashboard is optional. Fills_gap 1 (1 if it adds a missing capability, 0 if they already have it): the user runs 168+ projects with heavy Claude Code use and Codex-to-Claude handoff, so a cross-project "where I left off" view is useful. Novel 0 (1 if existing tools are poor, 0 if mature alternatives exist): session resume, claude-mem, ccusage-style session browsers and built-in /resume already overlap, so the concept is not distinct. Daily_utility 1 (1 if used every day, 0 if monthly): it would be opened daily when switching between many projects. This is a borderline pass at 3, and I did not fetch the repo to check its quality or maturity.

**Prior-art check (added after the run, 2026-12-01):** `YildizDikme/ai-savepoint` is itself an 11★ repo created 2026-11-29, so this plan builds a clone. Three same-pitch Claude Code handoff/session-memory plugins also exist (`claude-handoff`, `claude-context-kit`, `claude-handoff-guard`, all 0★, Sept 2026). This lane is already saturated, so the Novel 0 stands and the 3/4 pass is marginal. Treat it as optional.

---

## Implementation Plan


## Overview

**AI Savepoint (clone)** is a zero-infrastructure "where did I leave off" tool for Claude Code and Codex. It has three parts:

- A **Claude Code plugin** with a `SessionStart` hook. The hook reads the newest prior session for the current project (the Claude session JSONL files plus `git log` and `git status`) and injects a short "last session" note into the new chat.
- A **CLI** (`savepoint`) with commands for listing, searching, handing off and summarizing.
- A **local dashboard**: a single static HTML page served by a tiny Node HTTP server, showing every project and its last-session note.

There is no MCP server, API key or database. Everything is derived from files that already exist:

- `~/.claude/projects/<encoded-cwd>/<uuid>.jsonl` (Claude Code sessions)
- `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` (Codex sessions)
- `git` in each project directory

The build is a Node.js core library that the hook, CLI and dashboard all reuse. That keeps it small and testable.

**Differentiator over `/resume` and claude-mem:** a cross-project view of all 168+ projects, with git state next to each session's last intent and last assistant message. It also covers Codex-to-Claude handoff and weekly digests, and it injects the note automatically with no manual resume.

## Stack Recommendation

- **Language:** Node.js 20+ with ESM and zero runtime dependencies (`node:fs`, `node:readline`, `node:child_process`, `node:http`, `node:test`). Plugin hooks start fast, and installation is just copying files.
- **Plugin format:** `.claude-plugin/plugin.json`, `hooks/hooks.json` and `commands/*.md` slash commands. The hook runs `node ${CLAUDE_PLUGIN_ROOT}/src/hook-session-start.js`.
- **Search:** a streaming line scan, with an optional inverted-index cache at `~/.cache/ai-savepoint/index.json` (plain JSON, not a database). It is rebuilt incrementally by comparing each session file's mtime and size.
- **Dashboard:** vanilla HTML/CSS/JS in `dashboard/` served by `node:http` on `127.0.0.1:4777`. Skip Electron and Tauri for the MVP. Wrapping in Tauri later is optional.
- **Weekly summary:** deterministic and heuristic (counts, files touched, commit subjects, first user prompt per session). An optional `--llm` flag can pipe the digest to `claude -p`, which uses the user's existing login and needs no key.
- **Tests:** `node --test` with fixture JSONL files in `test/fixtures/`.

## MVP Scope

**In:**
1. Parse Claude session JSONL into `{sessionId, cwd, startedAt, endedAt, firstPrompt, lastUserPrompt, lastAssistantText, filesTouched[], messageCount}`.
2. A `SessionStart` hook that injects a ≤1500-char last-session note, with git branch, dirty files and the last 3 commits.
3. The CLI `savepoint ls | show <project> | search <query> | handoff | week | serve`.
4. A dashboard listing all projects sorted by recency, with a detail drawer and a search box.
5. Codex session reader plus `handoff`, which prints a markdown brief ready to paste into Claude (or inject via the hook with `--from codex`).
6. A weekly summary in markdown.

**Out (post-MVP):**
- Tauri/Electron packaging.
- Embedding-based semantic search.
- Cloud sync.
- Editing or deleting sessions.
- A marketplace listing.

## Implementation Phases

### Phase 1: Session parsing core and CLI list/show
**Goal:** `savepoint ls` prints every Claude Code project with its last-session summary and git state.
**Files to create/modify:**
- `package.json` — `"type":"module"`, `"bin":{"savepoint":"bin/savepoint.js"}`, scripts `test` and `lint`, no dependencies
- `src/paths.js` — resolves `~/.claude/projects` and `~/.codex/sessions` (honors `CLAUDE_CONFIG_DIR` and `CODEX_HOME`); decodes project dir names
- `src/claude-sessions.js` — streaming JSONL parser and `listProjects()` / `getSessions(projectDir)`
- `src/git.js` — `gitState(cwd)` using `execFileSync('git', [...])` with a 2s timeout; returns branch, dirty count, last N commits, and null if not a repo or the path is missing
- `src/summarize.js` — `lastSessionNote(session, git)` renders the compact note
- `bin/savepoint.js` — argv router (`ls`, `show`)
- `test/claude-sessions.test.js`, `test/fixtures/claude/*.jsonl`
**Key steps:**
1. Inspect 3 real session files first (`head -c 3000` on files under `~/.claude/projects/*/`). Confirm the line shapes: `type` is `user` / `assistant` / `summary`, `message.content` is a string or an array of blocks (`text`, `tool_use`, `tool_result`), and each line has `cwd`, `timestamp` and `sessionId`. Copy 2 to 3 sanitized samples into fixtures.
2. Write `parseSession(file)`. Read with `readline` over `createReadStream`. Wrap each `JSON.parse` in try/catch and skip bad lines. Skip meta lines (`isMeta`), tool results, and system-reminder or command-wrapper user messages (content starting with `<command-` or `<system-reminder>`) when picking prompts. Collect `tool_use` inputs (`Edit`, `Write`, `MultiEdit`, `NotebookEdit` `file_path`) into `filesTouched`.
3. Take the real `cwd` from the first line that has one. Never rely on decoding the directory name alone, since `/` and `.` both become `-` and the encoding is lossy. Use the decoded name only as a fallback.
4. Write `listProjects()`: for each dir, `stat` the `*.jsonl` files, sort by mtime, parse only the newest (lazy), and cache `{mtimeMs,size}` per file in memory.
5. Write `gitState`. Use `git -C <cwd> rev-parse --abbrev-ref HEAD`, `status --porcelain` and `log -3 --pretty=%h %s`. Return null on any error.
6. Write `lastSessionNote`, a markdown block: `## Last session (2h ago, branch X)`, then "You were working on: <lastUserPrompt trimmed>", "Last assistant said: <first 300 chars>", "Files touched: …", "Uncommitted: N files", "Recent commits: …". Hard-cap at 1500 chars.
7. Add the `ls` table (project, relative time, branch, dirty, first 60 chars of the last prompt) and `show <name-or-path>` (fuzzy match on the project basename). Add `--json` to both.
**Verify:** `node --test` passes, and `node bin/savepoint.js ls --json | head -c 600` lists real projects. `node bin/savepoint.js show myplanner` prints a note under 1500 chars.

### Phase 2: Claude Code plugin with SessionStart injection
**Goal:** Opening a new Claude Code chat in a project that has history shows the last-session note as injected context.
**Files to create/modify:**
- `.claude-plugin/plugin.json` — name `ai-savepoint`, version, description
- `.claude-plugin/marketplace.json` — a local marketplace entry so it can be installed with `/plugin marketplace add <path>`
- `hooks/hooks.json` — `SessionStart` hook, matcher `startup|resume|clear`, command `node "${CLAUDE_PLUGIN_ROOT}/src/hook-session-start.js"`
- `src/hook-session-start.js` — reads the hook JSON from stdin (`cwd`, `session_id`, `source`) and prints the output JSON
- `commands/savepoint.md` — `/savepoint` prints the last note on demand
- `commands/savepoint-search.md` — `/savepoint-search <query>` runs `node ${CLAUDE_PLUGIN_ROOT}/bin/savepoint.js search "$ARGUMENTS"` via Bash
- `test/hook.test.js`
**Key steps:**
1. Check the current hooks and plugin docs before writing the manifest (use the `mcp__claude_ai_Claude_Docs__*` tools or `claude --help`). Confirm the `SessionStart` input fields and the `hookSpecificOutput.additionalContext` output contract.
2. In the hook, read stdin, resolve the project dir from `cwd`, and choose the newest session **excluding** the current `session_id` and any file modified within the last 60s. This avoids summarizing the session that just started.
3. Output `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"<note>"}}`. If there is no prior session, or on any exception, print nothing and `exit 0`. The hook must never block or break startup.
4. Add a hard 3-second internal time budget. Parse only the tail of the newest file (the last ~256KB) for the hook path to stay under about 100ms. The full parse is only for the CLI.
5. Support opt-out via the env var `SAVEPOINT_DISABLE=1` and a `.savepointignore` file in the project root.
6. Skip injection when `source` is `compact`.
7. Write `test/hook.test.js`: spawn the hook with piped stdin against a temp `CLAUDE_CONFIG_DIR` fixture and assert the JSON output and the empty-output cases.
**Verify:** `echo '{"cwd":"'$PWD'","session_id":"x","source":"startup","hook_event_name":"SessionStart"}' | node src/hook-session-start.js | jq .hookSpecificOutput.additionalContext` prints the note. Then run `claude --plugin-dir /path/to/ai-savepoint` in a project with history and ask "what was I working on?". Claude should answer from the injected note.

### Phase 3: Full-text search and Codex handoff
**Goal:** `savepoint search "query"` finds matches across all Claude and Codex sessions, and `savepoint handoff` produces a Codex-to-Claude brief.
**Files to create/modify:**
- `src/codex-sessions.js` — parser for `~/.codex/sessions/**/rollout-*.jsonl`
- `src/search.js` — scanner plus incremental index
- `src/handoff.js` — builds the handoff markdown
- `bin/savepoint.js` — add the `search` and `handoff` subcommands
- `test/search.test.js`, `test/codex.test.js`, `test/fixtures/codex/*.jsonl`
**Key steps:**
1. Inspect real Codex rollout files (`ls ~/.codex/sessions/*/*/*/ | head`, then `head -c 3000`). Record the shapes: a `session_meta` line carries `cwd` and `id`, and `response_item` / `event_msg` lines carry the messages and function calls. Normalize to the same `Session` shape as the Claude parser, plus `source: 'claude'|'codex'`. Make the parser tolerant of unknown line types.
2. `search.js` builds, per session, a list of `{role, text, ts}` chunks (user and assistant text only; skip tool-result bulk, truncating each chunk to 2000 chars). Tokenize lowercase and persist the inverted index to `~/.cache/ai-savepoint/index.json`. Re-index only files whose `mtimeMs` or `size` changed. Rank by term frequency, with a bonus for phrase matches and a recency decay.
3. CLI output: `project  date  source  …snippet with the match in context…` and the `session id`. Flags: `--project`, `--since 7d`, `--source codex|claude`, `--json`, `--limit`.
4. `handoff`: pick the newest Codex session for the cwd (or `--from codex --project X`), then emit markdown with the goal (first user prompt), the last 5 user and assistant turns trimmed, commands run (the last 10 function calls), files changed, and git status. Print to stdout, and with `--copy` pipe to `wl-copy` or `xclip` if present. Also make the SessionStart hook prefer the handoff when the newest session in that dir is a Codex one and is newer than the newest Claude one.
5. Redact obvious secrets in all injected or printed text with the regexes `sk-[A-Za-z0-9_-]{20,}`, `ghp_[A-Za-z0-9]{36}`, `AKIA[0-9A-Z]{16}`, and `(?i)(api[_-]?key|token|secret)\s*[:=]\s*\S+`. Put this in `src/redact.js` and call it from `summarize.js` and `handoff.js`.
**Verify:** `node --test` passes. `node bin/savepoint.js search "SessionStart" --since 30d` returns real hits with snippets. The second run completes in under 1s on the warm index (`time` it). `node bin/savepoint.js handoff --from codex | head -40` shows a coherent brief.

### Phase 4: Dashboard and weekly summary
**Goal:** `savepoint serve` opens a local dashboard of all projects with search, and `savepoint week` prints a weekly summary.
**Files to create/modify:**
- `src/server.js` — `node:http` server on `127.0.0.1:4777`, with routes `GET /api/projects`, `GET /api/project/:id`, `GET /api/search?q=`, `GET /api/week`, and static files
- `dashboard/index.html`, `dashboard/app.js`, `dashboard/style.css` — vanilla UI, no build step
- `src/week.js` — aggregates the last 7 days
- `commands/savepoint-week.md` — `/savepoint-week`
- `README.md` — install, usage, privacy notes, screenshot
- `test/server.test.js`, `test/week.test.js`
**Key steps:**
1. `week.js` groups sessions by project over the last N days (`--days`, default 7). Per project it reports session count, active days, top files touched, commit subjects from `git log --since=7.days --author=$(git config user.email)`, and the first prompt of each session as a bullet. Output is markdown. With `--llm`, pipe the markdown to `claude -p "Summarize this week's dev activity in 10 bullets"` using `execFile`, and fall back to the heuristic output if `claude` is missing.
2. `server.js` binds to `127.0.0.1` only. Validate the `Host` header against `localhost:4777` and `127.0.0.1:4777` to block DNS rebinding. Serve static files from `dashboard/` with path normalization (reject `..`). Responses are JSON, and reuse the Phase 1 to 3 library with the mtime-based caches.
3. The UI shows a table with project, last active (relative), branch, dirty badge, source icon (text label "claude" / "codex"), and last prompt. Click a row for a drawer with the last-session note, the recent sessions list, and a "Copy handoff" button (calls `/api/project/:id?handoff=1`). Add a search input with debounce (250ms) hitting `/api/search`, and filter chips for Claude, Codex, and "dirty only". Poll `/api/projects` every 30s.
4. Add `savepoint serve --open`, which calls `xdg-open`, `open` or `start` depending on `process.platform`.
5. Write the README with the three install paths (plugin dir, `npm link` for the CLI, marketplace add) and a privacy section stating that nothing leaves the machine except through the optional `--llm` flag.
**Verify:** run `node bin/savepoint.js serve & sleep 1; curl -s localhost:4777/api/projects | jq length` and expect the project count. Run `curl -s -H 'Host: evil.com' localhost:4777/api/projects -o /dev/null -w '%{http_code}'`, which returns 403. Open `http://localhost:4777` in the browser and confirm the list, search and drawer work. `node bin/savepoint.js week | head -30` prints per-project bullets.

## Estimated Effort

**4 Claude Code sessions** (about 10 to 14 hours of Claude work in total):
- **Session 1:** Phase 1. Inspect real JSONL, parser, git state, CLI, fixtures and tests.
- **Session 2:** Phase 2. Plugin manifest, hook, slash commands, injection tests, and live testing inside real Claude Code.
- **Session 3:** Phase 3. Codex parser, search index, handoff and secret redaction.
- **Session 4:** Phase 4. Server, dashboard UI, weekly summary, README and polish.

## Potential Blockers

- **Undocumented JSONL formats:** Claude Code and Codex session schemas are internal and can change between versions. Mitigation: tolerant parsing (skip unknown lines), fixtures from real files, and one `schemaVersion` guard so failures degrade to "no note" rather than errors.
- **Lossy project-dir encoding:** `~/.claude/projects` directory names replace `/` and `.` with `-`, which is ambiguous. Always read `cwd` from inside the JSONL.
- **Hook contract drift:** the exact `SessionStart` stdin/stdout format and the plugin manifest fields should be verified against current docs before Phase 2 (the plan assumes `hookSpecificOutput.additionalContext`). If plain-stdout injection is the documented path in the installed version, switch to that.
- **Hook latency:** a slow hook delays every session start. Use tail-only reads, the 3s budget, and no network calls. Large sessions (tens of MB) are the risk for the full-parse and search paths, so stream them and cap chunk sizes.
- **Hook self-reference:** the hook must exclude the just-created session file, otherwise it injects an empty note.
- **Stale or missing project paths:** many of the 168+ projects may have been moved or deleted. `gitState` must return null on a missing `cwd`, and the dashboard should show them as "path missing" instead of failing.
- **Sensitive content:** sessions contain secrets and pasted credentials. Injected text goes into model context and the dashboard is a local web server, so redaction, the loopback-only bind, and the Host-header check are required, not optional.
- **Search index growth:** with 168+ projects the JSON index may reach hundreds of MB. Cap chunk size, store only the last 90 days by default (`--all` to override), and switch to a line-scan fallback if the index exceeds a size limit.
- **Overlap with existing tools:** `/resume`, claude-mem and ccusage-style browsers already cover part of this, and I did not inspect the upstream repo's code or licence. Treat it as inspiration only and write the implementation from scratch. Check upstream's LICENSE before borrowing any code.
- **Platform gaps:** clipboard (`wl-copy` / `xclip`) and `xdg-open` may be absent. Detect and fall back to printing.
