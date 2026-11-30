# dex — agent-driven data analytics CLI

**Source:** <https://github.com/exmergo/dex>
**Discovered:** 2026-11-30
**Viability:** 3/4

> CLI that lets a coding agent explore data sources, generate dbt-style models and metrics, and detect schema drift before it reaches production. Treats the coding agent as the analyst and the CLI as the scaffolding.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 0/1 |
| **Total** | **3/4** |

Weekend-buildable: a schema-inference + SQL generation CLI is a focused 1-session project. Fills a gap: no tool in the toolkit lets Claude Code directly explore a database, infer models, and produce queries. Novel: "agent as the analyst" framing (the CLI provides tools, the agent drives the exploration) is distinct from BI tools or generic SQL clients. Daily utility: 0 — most useful when actively doing data work, not every day.

---

## Overview

**Working name: `datapilot`.** A clean-room CLI that exposes a database as agent-readable tools.

`datapilot` connects to a database (SQLite, Postgres, DuckDB) and exposes a small set of tools the agent can call:
- `schema` — list tables, columns, types, row counts
- `sample` — return 5 sample rows from a table
- `query` — run a read-only SQL query and return results as JSON
- `explain` — run EXPLAIN on a query

The agent uses these to explore the data, then `datapilot write-model <name> <sql>` saves a named view/query as a versioned model file. `datapilot check` re-runs all saved models against the live schema and reports drift.

## Stack Recommendation

- **Language:** Python 3.12
- **DB connectors:** `duckdb` (embedded), `psycopg[binary]` (Postgres), `sqlite3` (stdlib)
- **MCP server:** `mcp` Python SDK — the four tools above as MCP tools
- **Model storage:** Plain SQL files in `./models/` with a `models.json` manifest (name, sql, schema_hash, created_at)
- **Drift detection:** recompute `schema_hash` on each `check` run, diff against stored hashes
- **CLI:** `click` for the CLI wrapper around the MCP server

## MVP Scope

**In scope:**
- `datapilot serve --db <path>` starts an MCP server with schema/sample/query/explain tools
- `datapilot write-model <name> <sql>` saves a model and records the current schema hash
- `datapilot check` re-queries the schema, compares hashes, reports which models are affected
- SQLite and DuckDB connectors
- Read-only enforcement on `query` (no INSERT/UPDATE/DELETE/DROP)

**Out of scope for MVP:**
- Postgres connector
- Automatic fix suggestions
- CI integration
- Visualisation

## Implementation Phases

### Phase 1: DB connectors + schema/sample tools
**Goal:** `datapilot serve --db ./data.duckdb` exposes schema and sample as MCP tools.
**Files:** `src/connectors/duckdb_connector.py`, `src/connectors/sqlite_connector.py`, `src/tools/schema.py`, `src/tools/sample.py`, `tests/test_connectors.py`.
**Key steps:**
1. `BaseConnector` protocol with `tables()`, `columns(table)`, `sample(table, n)`, `query(sql)`.
2. `DuckDBConnector` and `SQLiteConnector` implement it.
3. MCP tools `schema` and `sample` wrap the connector methods.
4. Verify: `datapilot serve --db test.duckdb`; ask Claude Code "list all tables and their row counts."

### Phase 2: query + explain tools + read-only guard
**Goal:** Agents can run queries; write operations are blocked.
**Files:** `src/tools/query.py`, `src/tools/explain.py`, `src/safety.py` (SQL read-only check).
**Key steps:**
1. `ReadOnlyGuard.check(sql)` runs the SQL through `sqlglot.parse_one()` and raises if it contains any mutating statement.
2. `query` and `explain` tools call the guard before running.
3. Verify: ask Claude Code to run `SELECT COUNT(*) FROM orders`; confirm it works. Ask it to run `DROP TABLE orders`; confirm it is blocked.

### Phase 3: write-model + check
**Goal:** Agents can save named models and drift is detected.
**Files:** `src/models.py` (manifest read/write), `src/drift.py`, `datapilot check` command.
**Key steps:**
1. `datapilot write-model revenue_by_day "SELECT date, SUM(amount) FROM orders GROUP BY 1"` saves `models/revenue_by_day.sql` and updates `models.json` with the current schema hash.
2. `datapilot check` loads each model, recomputes the schema hash, diffs against stored, prints affected models.
3. Verify: save a model, rename a column in the test DB, run `datapilot check`, confirm the model is flagged as drifted.

### Phase 4: packaging + Claude Code MCP integration
**Goal:** `pip install datapilot` and `datapilot serve` works; Claude Code can use it.
**Files:** `pyproject.toml`, `README.md`, `datapilot init` command.
**Key steps:**
1. `datapilot init` writes a `.datapilot.json` config (db path, model dir) for the current directory.
2. Add to `.claude/settings.json` under `mcpServers`.
3. Write a README with a worked example: explore a DuckDB file, write 3 models, run check.
4. Verify: clone a fresh repo, run `datapilot init`, start Claude Code, ask it to explore the data.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** All four phases. The connector abstraction and read-only guard are the main engineering effort; the CLI wrapping is routine.

## Potential Blockers

- **sqlglot coverage:** `sqlglot` may not catch all dialects' mutation syntax; add an allow-list (`SELECT`, `WITH`, `EXPLAIN`) rather than a deny-list for the guard.
- **DuckDB in-memory vs file:** Some schemas only exist in a DuckDB in-memory session; document that `datapilot` requires a persistent file or Postgres connection.
- **Model hash stability:** The schema hash must be stable across connector versions; use a sorted, normalised representation of `(table, column, type)` tuples.
