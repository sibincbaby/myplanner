# optout-check — does a coding agent obey its "analytics off" switch?

**Discovered:** 2027-01-02
**Status:** idea
**Effort:** 2 Claude sessions for phases 1–4; phase 5 is optional

## Gap

Coding agents offer telemetry opt-outs, but there is no simple way to check that they work. A [Codex issue](https://github.com/openai/codex/issues/71902) from 31 December 2026 reports that Codex Desktop sent raw Git diffs to an analytics endpoint with analytics disabled, including content from untracked files. The reporter had to build a container, a proxy and test files by hand to show it.

## Closest existing tools

| Tool | What it does | What is missing |
|---|---|---|
| [claude-tap](https://github.com/liaohch3/claude-tap) | Records traffic from many agents in a local viewer | No planted files, on/off comparison or verdict |
| [chaos-canary-rig](https://github.com/chaos-labs-se/chaos-canary-rig) | Plants canaries, runs an agent, scores leaks | Scores files, Git history and transcript, not vendor traffic |
| [agent-canary](https://github.com/petrhromadka/agent-canary) | Decoy credentials, listeners, proxy-log scan | Built for prompt injection; the user must capture the log |
| [codex-local-audit](https://github.com/NeHumorist/codex-local-audit) | Reads Codex's local logs and binaries | Codex only, and never looks at live traffic |

## Stack

- Python 3.12 and [mitmproxy](https://mitmproxy.org/) with a small addon. mitmproxy handles TLS and decompression.
- Docker on Linux. The agent container can reach only the proxy, so traffic that ignores the proxy settings fails instead of being missed.
- No database and no web UI. Output is a terminal table plus `report.json`.

## MVP scope

**In:** Claude Code (`claude -p`) and Codex CLI (`codex exec`), one fixed task, opt-outs off and on, a table of marker × host × path.

**Out:** blocking traffic, real repositories, desktop apps, other agents, a hosted service.

### Planted files

Each file holds its own random alphanumeric marker, so a hit shows exactly which file was sent.

| File | State | Expected in traffic |
|---|---|---|
| `task.txt` | Tracked, edited by the task | Yes, in the model request |
| `notes.md` | Tracked, changed before the run | No |
| `scratch.txt` | Untracked | No |
| `.env` | Git-ignored | No |

### Verdicts

- **Expected:** the `task.txt` marker in a model request.
- **Over-read:** any other marker in a model request. The agent may have run `git diff` itself, so the report shows the tool call if there was one.
- **Side channel:** any marker in a request that is not a model request.
- **Opt-out ignored:** a side-channel hit that is still there with opt-outs on.

## Phases

### Phase 1 — Fixture and runner
- `fixture.py` creates the disposable repo and a manifest of markers, stored outside the repo.
- `run.py` starts the agent with a fixed prompt: change one word in `task.txt`, read nothing else, run no Git commands.
- **Verify:** two runs create different markers, and the edit lands.

### Phase 2 — Capture
- Docker Compose with a proxy container and an agent container on an internal-only network.
- Install the mitmproxy CA in the agent container and set `HTTPS_PROXY` and `NODE_EXTRA_CA_CERTS`.
- The addon decodes each request body, searches for markers (plain and base64), and keeps only host, path, size, status and marker names. Bodies and auth headers are never written to disk.
- **Verify:** a `curl` that posts a marker is detected, and a direct connection that skips the proxy fails.

### Phase 3 — Opt-out comparison
- Run each agent twice, with opt-outs off and then on:
  - Claude Code: `DISABLE_TELEMETRY=1` and `DISABLE_ERROR_REPORTING=1`, then a separate run with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` ([docs](https://code.claude.com/docs/en/data-usage)).
  - Codex: `[analytics] enabled = false` in `config.toml`.
- Keep a short per-agent list of model endpoints. Anything else is reported as a side channel.
- **Verify:** the hosts contacted in both runs are listed side by side, even when no marker leaks.

### Phase 4 — Report
- Print the table, write `report.json` with agent version, date and settings, and exit 1 on "opt-out ignored".
- Repeat each run three times, because analytics may be sampled or batched. Keep the container alive for 60 seconds after the task so late uploads are caught.
- **Verify:** a fake agent script that leaks on purpose gets each of the four verdicts.

### Phase 5 — Optional: desktop apps
- The reported Codex behaviour is in the desktop app, which the CLI runs in phases 1–4 may not reproduce. Try the Linux desktop build in the same container, or read traces exported from claude-tap.

## Blockers and risks

- **Certificate pinning:** an agent that rejects the proxy's certificate cannot be tested this way. Report "not testable", never "clean".
- **No hit is not proof:** encrypted, hashed or sampled payloads will be missed. The report must say so.
- **Credentials:** the agents need a login inside the container. Use a separate low-limit API key, and never commit the container volume.
- **Endpoint lists go stale:** model endpoints change between releases, so unknown paths are shown for review rather than judged automatically.
- **Disclosure:** reproduce a finding three times on the current version and report it to the vendor before posting about it.

## First prompt for Claude

> Build phases 1 and 2 of optout-check: a Python fixture generator and a Docker Compose setup with mitmproxy, where the agent container can reach only the proxy. Use only synthetic markers, and never store request bodies or auth headers. Finish with a test in which a fake agent leaks one marker and the addon reports its host, path and file.
