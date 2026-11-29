# finance-mcp — card-aware spending manager with Claude guardrails

**Source:** <https://github.com/Arety30/finance-mcp>
**Discovered:** 2026-11-29
**Viability:** 4/4

> An MCP server that models your cards (debit, credit, prepaid) with per-card monthly limits and per-category budgets. Claude can check whether a planned purchase fits within the card's remaining limit before you spend, and log the expense when you do.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: a local MCP server with SQLite for card and transaction storage is a small TypeScript project. Fills a gap: the user has seen generic expense trackers in the discovery feed, but none with a card-first guardrail model. Novel: "can I afford this on this card this month?" as a Claude tool call is a fresh interaction pattern. Daily utility: pre-purchase checks and expense logging are genuinely daily.

---

## Overview

**Working name: `cardwatch`.** A clean-room build of the finance-mcp concept.

`cardwatch` is a local MCP server. You register your cards (a nickname, last-four digits, type, and monthly limit). When you're about to spend, you ask Claude "can I put £85 on the Monzo card?" and Claude calls `check_purchase`, which returns whether it fits, the remaining budget, and which category it falls into. After spending, `log_expense` records the transaction. A `monthly_summary` tool returns a breakdown by card and category.

## Stack Recommendation

- **Runtime:** Node 20, TypeScript, the official Anthropic MCP SDK (`@anthropic-ai/mcp`).
- **Storage:** SQLite via `better-sqlite3` (synchronous, no process management).
- **Schema migration:** `better-sqlite3-migrations` (a small library that runs numbered SQL files).
- **MCP transport:** stdio (for Claude Desktop / Claude Code local MCP).
- **Tests:** `vitest` with an in-memory SQLite database.
- **Config:** A `~/.config/cardwatch/config.json` for the DB path and default currency.

## MVP Scope

**In scope:**
- `add_card(nickname, last_four, type: 'debit'|'credit'|'prepaid', monthly_limit, currency)` — register a card.
- `list_cards()` — list all cards with their current-month spend and remaining limit.
- `check_purchase(amount, card_nickname, description?)` — returns `{fits: boolean, remaining_after: number, category: string, warning?: string}`.
- `log_expense(amount, card_nickname, description, date?)` — record a transaction; date defaults to today.
- `monthly_summary(year?, month?)` — returns spend by card and by category for the month.
- `delete_card(nickname)` — remove a card and its transactions.

**Out of scope for MVP:**
- Bank statement import.
- Recurring subscriptions.
- Multi-currency conversion.
- A web or mobile UI.

## Implementation Phases

### Phase 1: SQLite schema and data layer
**Goal:** Cards and transactions can be created, read, and queried from tests.
**Files:** `src/db.ts`, `migrations/001_initial.sql`, `src/models/card.ts`, `src/models/transaction.ts`, `test/models.test.ts`.
**Key steps:**
1. `001_initial.sql`: two tables — `cards (id, nickname UNIQUE, last_four, type, monthly_limit, currency, created_at)` and `transactions (id, card_id, amount, description, category, date, created_at)`.
2. `card.ts`: `createCard`, `listCards`, `getCard(nickname)`, `deleteCard`.
3. `transaction.ts`: `logExpense`, `monthlySpendByCard(year, month)`, `monthlySpendByCategory(year, month)`.
4. `db.ts`: opens the database, runs pending migrations, exports the `Database` instance.
**Verify:** `npm test` passes model tests for CRUD and monthly aggregates.

### Phase 2: MCP tools
**Goal:** `cardwatch` starts as an MCP server and all six tools are callable.
**Files:** `src/server.ts`, `src/tools/check_purchase.ts`, `src/tools/log_expense.ts`, `src/tools/monthly_summary.ts`, update `src/server.ts` to register tools.
**Key steps:**
1. `server.ts`: instantiate `McpServer`, register all six tools with their zod input schemas, start stdio transport.
2. `check_purchase`: get the card, compute month-to-date spend, subtract from `monthly_limit`, decide if `amount` fits. Assign a category from a simple keyword list (food, transport, subscriptions, shopping, other). Return the structured result.
3. `log_expense`: validate the card exists, infer category, insert the transaction row.
4. `monthly_summary`: aggregate spend from `transaction.ts` helpers, return an array of `{card, spent, limit, remaining, by_category}`.
**Verify:** Start the server with `node dist/server.js`, send a raw MCP `tools/call` JSON to stdin, confirm the response is valid MCP JSON.

### Phase 3: Claude Desktop / Claude Code integration
**Goal:** Claude can call all tools from a conversation.
**Files:** Update `README.md` with the MCP config snippet for Claude Desktop and Claude Code.
**Key steps:**
1. Add an `npx cardwatch` entry point so users can add it to Claude's MCP config without a global install.
2. Write the Claude Desktop config snippet: `{"mcpServers": {"cardwatch": {"command": "npx", "args": ["cardwatch"]}}}`.
3. Write the Claude Code config snippet for `.claude/settings.json`.
4. Test manually: add a card, ask Claude to check a purchase, log it, ask for a summary.
**Verify:** From a Claude Desktop conversation, "can I put £50 on Monzo this month?" returns a sensible answer after `add_card` has been called.

### Phase 4: Category customisation and polish
**Goal:** The user can configure their own category keywords; the tool handles edge cases cleanly.
**Files:** `src/categorizer.ts`, update `~/.config/cardwatch/config.json` schema, `README.md`.
**Key steps:**
1. Move the category keyword list to `~/.config/cardwatch/categories.json`. The user can add or override entries.
2. Add `set_card_limit(nickname, new_limit)` as a seventh tool (common need after a card limit change).
3. Handle the case where `monthly_limit` is `null` (unlimited card): `check_purchase` always returns `fits: true` with `remaining_after: null`.
4. Add a `--db-path` CLI flag to point at a non-default database (useful for testing or multiple profiles).
5. Write a full README: install, MCP config, tool reference, category customisation.
**Verify:** Add a category override, log an expense that matches it, confirm `monthly_summary` groups it under the custom category.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** All four phases. SQLite + MCP is well-trodden ground, so the main work is the category inference and the manual integration test with Claude Desktop or Claude Code.

## Potential Blockers

- **MCP SDK version drift:** The `@anthropic-ai/mcp` API changes between minor versions. Pin to an exact version and check the CHANGELOG before upgrading.
- **SQLite on different platforms:** `better-sqlite3` has native bindings. Add `--build-from-source` or use `@databases/sqlite` (a pure-JS alternative) if native build fails on the user's machine.
- **Category inference quality:** Keyword matching is brittle. Keep the default list minimal (10–15 keywords), document it clearly, and prioritise the customisation file so the user can fix wrong categorisations without editing code.
- **Multi-month rollover:** Transactions older than the current month must not count toward the current limit. The `date` column makes this safe if queries always filter by `strftime('%Y-%m', date) = ?`.
- **Sensitive data:** Card last-four digits and spending data are sensitive. The SQLite file is local and unencrypted by default. Add a note in the README about where the file lives and how to back it up safely.
