# agweb — focused browser for AI coding agents

**Source:** <https://aiindigo.com/tool/agweb>
**Discovered:** 2026-11-30
**Viability:** 4/4

> A macOS browser created November 11, 2026 for coding agents. Built on WebKit; agents drive it from the shell. Its headline feature is "no focus stealing" — agents can open and navigate tabs without the window grabbing keyboard input from the terminal. Version 0.4 adds a dashboard showing all open agent tabs.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: an Electron/Tauri browser wrapper with focus-prevention and a tab dashboard is achievable in a weekend. Fills a gap: when Claude Code opens a browser for verification or scraping, the window steals focus from the terminal; there is no controlled agent browser in the toolkit. Novel: "quiet browser" with explicit agent-only tab management is a fresh framing. Daily utility: every web-verification step in a coding session benefits.

---

## Overview

**Working name: `agentbrowser`.** A clean-room cross-platform (macOS + Linux) agent browser built with Tauri + a WebView, targeting the same "quiet browser" concept.

`agentbrowser` is a slim desktop app that exposes a local HTTP control API. Coding agents send commands (`navigate`, `screenshot`, `click`, `type`, `eval`) over HTTP rather than through the browser's DevTools Protocol or Playwright. The window is always present but never raises itself or steals focus. A compact dashboard panel lists all open sessions by URL and last command.

## Stack Recommendation

- **Shell:** Tauri 2 (Rust + WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux)
- **Control API:** Axum HTTP server in the Tauri sidecar; all agent commands go through it
- **Dashboard UI:** Svelte 5 (small bundle, good Tauri integration) — a sidebar showing sessions, last URL, last command timestamp
- **Agent integration:** Claude Code MCP server or a simple shell script using `curl`
- **Config:** `~/.config/agentbrowser/settings.json` for port, default user-agent, focus-prevention policy

## MVP Scope

**In scope:**
- `agentbrowser` starts minimised / no-focus; exposes `http://localhost:8787`
- `POST /navigate {url, session_id}` — opens or reuses a session, navigates to URL
- `POST /screenshot {session_id}` — returns a base64 PNG
- `POST /eval {session_id, js}` — evaluates JavaScript, returns JSON result
- `GET /sessions` — lists open sessions (session_id, url, last_active)
- Dashboard sidebar showing sessions list (Svelte), auto-refreshes every 2 s
- Focus-prevention: the window never calls `window.focus()` or raises its Z-order on navigation

**Out of scope for MVP:**
- Click/type automation (use `eval` for MVP)
- Multiple windows
- Cookie/session persistence across restarts
- Proxy or network-intercept

## Implementation Phases

### Phase 1: Tauri scaffold + no-focus window
**Goal:** `agentbrowser` opens as a background window that never raises itself.
**Files:** Tauri project scaffold, `src-tauri/src/main.rs` (window config), `src/App.svelte` (empty shell).
**Key steps:**
1. `tauri::WindowBuilder::new().focused(false).always_on_bottom(false).skip_taskbar(true)`.
2. On macOS, set `NSWindowLevel` to `NSNormalWindowLevel` and suppress the activation policy so the app does not steal focus on launch.
3. Verify: open the app, type in a terminal — the window is visible but the terminal cursor stays active.

### Phase 2: HTTP control API + navigate/screenshot
**Goal:** Agents can navigate and screenshot from the shell.
**Files:** `src-tauri/src/api.rs` (Axum router), `src-tauri/src/session.rs` (session map), `tests/api_test.sh`.
**Key steps:**
1. Axum server starts on port 8787; routes `POST /navigate`, `POST /screenshot`, `GET /sessions`.
2. Sessions are stored in a `HashMap<String, WebviewWindow>` in the Tauri app state.
3. `navigate` calls `window.eval("window.location.href = '...'")` for MVP; screenshot calls `window.capture_image()`.
4. Verify: `curl -X POST http://localhost:8787/navigate -d '{"url":"https://example.com","session_id":"s1"}'`; confirm the window navigates without stealing focus.

### Phase 3: `eval` + dashboard UI
**Goal:** Agents can run JS; the dashboard shows sessions.
**Files:** `src-tauri/src/api.rs` (eval route), `src/Dashboard.svelte`, `src/Session.svelte`.
**Key steps:**
1. `POST /eval {session_id, js}` calls `window.eval(js)` and captures the return value via a Tauri event.
2. `GET /sessions` returns `[{session_id, url, last_active}]` as JSON.
3. `Dashboard.svelte` polls `/sessions` every 2 s and renders a card per session with URL and age.
4. Verify: run `eval` with `document.title`; confirm the title is returned.

### Phase 4: MCP server + Claude Code integration
**Goal:** Claude Code can call `navigate`, `screenshot`, and `eval` as MCP tools.
**Files:** `mcp/index.ts` (MCP server wrapping the HTTP API), `README.md`.
**Key steps:**
1. MCP server exposes `browser_navigate`, `browser_screenshot`, `browser_eval` tools; each proxies to the HTTP API.
2. Add to `.claude/settings.json` under `mcpServers`.
3. Write a README with a GIF showing Claude Code navigating a site and screenshotting it without focus stealing.
4. Verify: ask Claude Code to navigate to `https://example.com` and describe the page content.

## Estimated Effort

About 1.5 Claude Code sessions.
- **Session 1:** Phases 1 and 2 — Tauri scaffold, focus prevention, HTTP API, navigate + screenshot.
- **Session 2 (half):** Phase 3 (eval + dashboard) and Phase 4 (MCP + packaging).

## Potential Blockers

- **WKWebView `eval` return value:** Capturing the return value of `window.eval()` in Tauri requires a Tauri event roundtrip; test this early.
- **macOS focus policy:** `NSApp.activationPolicy = .prohibited` prevents the dock icon but may require entitlements; test on a real Mac before claiming macOS support.
- **Screenshot API:** Tauri's `capture_image` may not capture cross-origin iframes; note this limitation in the README.
- **Port conflict:** 8787 may be used by other local tools; make the port configurable from the start.
