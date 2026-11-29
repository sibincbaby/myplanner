# fleet — multi-agent Claude Code coordinator over Docker + git

**Source:** <https://github.com/danrex/fleet>
**Discovered:** 2026-11-29
**Viability:** 3/4

> A bash-script orchestrator that runs multiple Claude Code agents in isolated Docker containers, coordinating them through shared git branches. Each task gets its own container and branch; a terminal dashboard shows all agents and their status.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 0/1 |
| **Total** | **3/4** |

Weekend-buildable: a bash script that launches Docker containers with the Claude Code CLI and coordinates them over git branches is achievable in one focused session. Fills a gap: the user has no parallel-agent tool in their toolkit. Novel: coordinating through git files rather than message-passing or shared memory is a fresh approach. Daily utility: 0 — parallel agents are for larger tasks, not daily one-off prompts.

---

## Overview

**Working name: `agentfleet`.** A clean-room build of the danrex/fleet concept.

`agentfleet` takes a task list (a plain text file or inline arguments), spins up one Docker container per task with the Claude Code CLI installed, runs each agent on its own git branch, and shows a live terminal dashboard. When an agent finishes, its branch can be reviewed and merged or discarded.

## Stack Recommendation

- **Language:** Bash (the coordinator script) + a small TypeScript dashboard using `blessed` or `ink`.
- **Containers:** Docker with the official Debian slim image, Claude Code installed at build time via `npm install -g @anthropic-ai/claude-code`.
- **Coordination:** A shared git bare repo mounted as a volume. Each container clones it, works on its task branch, and pushes results when done.
- **Dashboard:** A Node.js process that tails each container's log stream and renders a split-pane terminal view, one pane per agent.
- **Config:** A `fleet.yaml` at the repo root: `tasks: [{name, prompt, branch}]`, `container_image`, `max_parallel`.

## MVP Scope

**In scope:**
- `agentfleet run fleet.yaml` reads the task list and launches up to `max_parallel` containers.
- Each container runs `claude --dangerously-skip-permissions -p "<prompt>"` on a fresh branch cut from the current HEAD.
- The dashboard shows each agent's name, status (queued / running / done / failed), and the last line of its log output.
- When all agents are done, `agentfleet` prints a summary: which branches succeeded, which failed, and their commit SHAs.
- A `--dry-run` flag prints the task list and container plan without launching.

**Out of scope for MVP:**
- An orchestration agent that decides what tasks to run.
- Automatic merge.
- Support for agents other than Claude Code.
- Windows.

## Implementation Phases

### Phase 1: Docker image and single-agent run
**Goal:** `agentfleet run --single "add type hints to src/utils.py"` runs one Claude Code container on a new branch and exits.
**Files:** `Dockerfile`, `scripts/run_agent.sh` (the per-container entrypoint), `agentfleet` (the coordinator script skeleton).
**Key steps:**
1. `Dockerfile`: start from `node:20-slim`, `npm install -g @anthropic-ai/claude-code`, install `git`. Expose no ports.
2. `run_agent.sh` takes `TASK_BRANCH`, `TASK_PROMPT`, `GIT_REMOTE` as env vars; clones the remote, checks out the branch, runs `claude --dangerously-skip-permissions -p "$TASK_PROMPT"`, and pushes the branch.
3. The coordinator script mounts `~/.config/anthropic` read-only into the container so the agent uses the host's Claude auth.
**Verify:** `agentfleet run --single "add a TODO comment to README"` creates a new branch with the commit.

### Phase 2: Parallel launcher
**Goal:** `agentfleet run fleet.yaml` launches multiple containers up to `max_parallel`, queuing the rest.
**Files:** Update coordinator script with a process pool, add YAML parsing via `python3 -c "import yaml…"` or `yq`.
**Key steps:**
1. Read `fleet.yaml` with `yq` (or fall back to Python). Extract the task list.
2. Maintain a queue; when a container exits, start the next task.
3. Write each container's PID and branch name to a lockfile in `/tmp/agentfleet/`.
4. On SIGINT, kill all running containers and clean up.
**Verify:** A `fleet.yaml` with 4 tasks and `max_parallel: 2` runs 2 at a time, then the remaining 2.

### Phase 3: Terminal dashboard
**Goal:** A live terminal view shows each agent's status and last log line while tasks run.
**Files:** `dashboard/` — a small Node.js script using `blessed` for the multi-pane layout.
**Key steps:**
1. The coordinator script writes agent status and last-log-line to named pipes in `/tmp/agentfleet/status/`.
2. The dashboard reads those pipes and renders one row per agent with status, branch name, and last log line.
3. Launch the dashboard in a background process from the coordinator, kill it when all tasks are done.
**Verify:** Run with 3 tasks; the dashboard updates in real time and clears when done.

### Phase 4: Polish and summary
**Goal:** A usable end-to-end tool with error handling, a summary report, and docs.
**Files:** `README.md`, update coordinator for error codes, add `--report` flag.
**Key steps:**
1. After all agents finish, print a markdown summary: task name, branch, commit SHA, success or failure, and the last 5 lines of the log for failed agents.
2. Add `--report <file>` to write the summary to a file.
3. Write a `README.md` covering prerequisites (Docker, Claude Code auth), `fleet.yaml` format, and `--dry-run`.
4. Handle the case where the Docker daemon is not running: print a clear error.
**Verify:** Run a full fleet with one intentionally failing task (bad prompt). The summary correctly marks it as failed with the log tail.

## Estimated Effort

About 1.5 Claude Code sessions.
- **Session 1:** Phases 1 and 2 — Docker image, run_agent.sh, parallel launcher, process pool.
- **Session 2 (half):** Phase 3 dashboard and Phase 4 polish. The dashboard is optional for the first usable version.

## Potential Blockers

- **Claude Code auth in containers:** The host's `~/.config/anthropic` works if mounted read-only, but if the agent needs interactive auth it will fail. Test auth before building the full tool.
- **Git coordination:** Concurrent pushes to the same remote can fail if branches collide. Use a unique branch name per task (e.g. `agentfleet/<task-name>-<timestamp>`).
- **Docker socket access:** The coordinator needs Docker. On macOS with Docker Desktop the socket path may differ from Linux. Add a socket detection step.
- **Resource limits:** Running many containers in parallel can exhaust RAM. Add a `max_parallel` default of 2 and document the memory cost (~500 MB per Claude Code container).
- **`--dangerously-skip-permissions`:** This flag lets the agent run any command inside the container. The container isolation mitigates the host risk, but audit the mounted volumes before enabling it.
