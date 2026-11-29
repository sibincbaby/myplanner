# SkillWarden — security scanner and lockfile for agent skills

**Source:** <https://github.com/wookat/skillwarden>
**Discovered:** 2026-11-29
**Viability:** 3/4

> A security scanner and lockfile manager for AI agent skills (Claude Code plugins, Codex skills). It computes per-file SHA-256 hashes on first approval, writes a `skillwarden.lock` file, and blocks CI if any approved skill file has drifted — guarding against rug-pull supply-chain attacks.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 0/1 |
| **Total** | **3/4** |

Weekend-buildable: hashing files and comparing against a lockfile is a small Node script. The scanner (prompt-injection detection) is an optional layer that can ship later. Fills a gap: the user installs Claude Code skills and has no integrity check for them. Novel: a skills-specific lockfile with a CI drift gate is a niche that existing tools (npm audit, Dependabot) don't cover. Daily utility: 0 — the tool runs at install time and in CI, not on every session.

---

## Overview

**Working name: `skillock`.** A clean-room build of the SkillWarden concept.

`skillock` does two things:
1. **Lock:** Records the SHA-256 hash of every file in every installed skill directory and writes `skillock.lock` to the repo root.
2. **Check:** In CI (or before an agent run), re-hashes the files and fails if any hash has changed since the last approved lock.

An optional `scan` command looks for prompt-injection patterns, credential-reading code, and network calls in skill files, and prints findings to the console.

## Stack Recommendation

- **Runtime:** Node 20, TypeScript, ESM.
- **Build:** `tsup`, single bin `skillock`.
- **Hashing:** Node's built-in `crypto.createHash('sha256')`.
- **CLI:** `commander`.
- **Lockfile format:** JSON: `{locked_at, skills: [{name, source, files: [{path, sha256}]}]}`.
- **Scanner:** A set of regex patterns in `src/patterns.ts` for the MVP; no AST parsing.
- **Tests:** `vitest`.
- **CI output:** SARIF JSON (for GitHub Code Scanning upload) as an optional `--sarif` flag.

## MVP Scope

**In scope:**
- `skillock lock` — scan `~/.claude/skills/` (and an optional `--skills-dir` path), hash all files, write `skillock.lock`.
- `skillock check` — re-hash and compare; exit non-zero if any file has drifted. Print a diff of which files changed.
- `skillock scan` — scan for a curated list of patterns (credential reads, `eval`, `exec`, `fetch`/`XMLHttpRequest` to non-localhost, inline base64 blobs) and print findings with file + line number.
- `skillock add <skill-name>` — hash only the new skill and append it to the existing lock without re-hashing the others.
- A `--json` flag on all commands for machine-readable output.

**Out of scope for MVP:**
- SARIF output.
- AST-level analysis.
- Auto-fix or quarantine.
- Integration with the Claude Code plugin marketplace API.

## Implementation Phases

### Phase 1: Lockfile writer and checker
**Goal:** `skillock lock` writes a valid lockfile; `skillock check` exits non-zero on any drift.
**Files:** `src/hasher.ts`, `src/lock.ts`, `src/schema.ts` (zod lockfile schema), `src/cli.ts`, `test/hasher.test.ts`, `test/lock.test.ts`.
**Key steps:**
1. `hasher.ts`: `hashFile(path)` returns the hex SHA-256 of a file. `hashSkill(dir)` walks the directory recursively and returns `{path, sha256}[]`.
2. `lock.ts`: `writeLock(skillsDir, lockPath)` calls `hashSkill` for each subdirectory of `skillsDir` and writes the JSON lockfile. `checkLock(skillsDir, lockPath)` re-hashes and diffs against the saved lock.
3. `checkLock` returns `{ok: boolean, changed: {path, expected, actual}[], added: string[], removed: string[]}`.
4. `cli.ts`: `skillock lock` and `skillock check` commands; `check` exits 1 if `!ok`.
**Verify:** Install a real skill, run `skillock lock`, edit one character in a skill file, run `skillock check` — it must exit 1 and name the changed file.

### Phase 2: Pattern scanner
**Goal:** `skillock scan` prints findings for a curated list of risk patterns.
**Files:** `src/patterns.ts`, `src/scanner.ts`, update `src/cli.ts`, `test/scanner.test.ts`.
**Key steps:**
1. `patterns.ts`: an array of `{id, severity: 'high'|'medium'|'low', description, regex}`. Start with:
   - `CRED_READ`: reads from `~/.ssh`, `~/.config/anthropic`, `~/.netrc`, `keychain` (high).
   - `DYNAMIC_EXEC`: `eval(`, `new Function(`, `child_process.exec(` with a variable argument (high).
   - `OUTBOUND_FETCH`: `fetch(`, `axios.get(` etc. with a non-localhost URL (medium).
   - `BASE64_BLOB`: a base64 string longer than 200 chars (medium — may be encoded payload).
   - `PROMPT_OVERWRITE`: writes to `CLAUDE.md`, `.claude/CLAUDE.md`, or similar system prompt files (high).
2. `scanner.ts`: reads each file line by line and applies each pattern. Returns `{file, line, pattern, severity, snippet}[]`.
3. Exit code: 0 if no high-severity findings, 1 if any high-severity finding.
**Verify:** Create a fake skill file with `eval(userInput)` and confirm `skillock scan` reports a high-severity finding at the correct line.

### Phase 3: CI integration and add command
**Goal:** `skillock check` works reliably in GitHub Actions; `skillock add` appends without re-locking everything.
**Files:** Update `src/lock.ts` for `add`, add `.github/workflows/skill-audit.yml` example, update README.
**Key steps:**
1. `skillock add <skill-name>`: locates the skill in `skillsDir`, hashes it, appends to the existing lockfile, re-writes. If the skill is already in the lock, it re-hashes and updates (this is the "approve an update" flow).
2. The CI workflow: `npm install -g skillock && skillock check --skills-dir .claude/skills`. It fails the check step and surfaces the diff.
3. Add a `--fail-on <severity>` flag to `scan` for use in CI: `skillock scan --fail-on high`.
**Verify:** Add a new skill directory, run `skillock add <name>`, confirm it appears in the lockfile with hashes. Modify a file in the existing skill, run `skillock check`, confirm it still exits 1.

### Phase 4: Polish and packaging
**Goal:** Distributable as an npm package; README covers all use cases.
**Files:** Update `package.json` bin, `README.md`, `CHANGELOG.md`.
**Key steps:**
1. README: install, quick-start (5 commands), lockfile format, CI example, pattern list, comparison with `mcp-lock` and `skillfortify`.
2. `npm pack --dry-run` check.
3. Add a `--version` flag and a `--verbose` flag to `check` (shows all hashes, not just diffs).
**Verify:** `npm pack --dry-run` lists only `dist/`, `README.md`, `package.json`. On a fresh machine, `npx skillock check` works without a global install.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** All four phases. The hashing, lockfile, and scanner are small and straightforward. The main work is writing and tuning the pattern list and the CI example.

## Potential Blockers

- **Skills directory location:** The default path (`~/.claude/skills/`) is for Claude Code. Codex, Cursor, and GitHub Copilot use different paths. Add a `--skills-dir` flag and document the per-tool defaults in the README.
- **Binary files in skills:** Some skills include images or compiled WASM blobs. Hash them as-is; do not try to scan them with the text patterns. Detect binary files by checking for null bytes.
- **False positives in the scanner:** Pattern-based scanning will flag legitimate `fetch` calls. Keep the default scan non-blocking (exit 0 even with medium findings) and reserve exit 1 for high severity only.
- **Lock drift in development:** Developers editing a skill locally will break `skillock check` in CI. Document the `skillock add <name>` re-approval flow and add a `--allow-local-changes` flag that skips drift on files modified in the last 5 minutes.
