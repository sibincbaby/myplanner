# session-decision-log

**Source:** Build idea from 2026-12-11 discovery run
**Discovered:** 2026-12-11

**Gap:** Claude Code sessions start cold. `csess` (own toolkit) lets you search past session transcripts but does not extract decisions or inject them as context for the next session. No zero-dependency, hooks-only tool persists a compact decision record locally and injects it at session start.

**Closest existing tools checked:** `csess` (own toolkit — search only, no extraction or injection); `ccauto-resume` (own toolkit — resumes after limit reset, doesn't persist decisions); `vectorize-io/hindsight` (requires hosted Vectorize account, Python API); `volcengine/OpenViking` (heavy AGFS + VikingDB infrastructure); `rwnalds/engram` (MCP server + git dashboard, running server required, stale Jul 2026).

---

## Implementation Plan

### Overview

Two Claude Code hooks + one small Python helper:

1. **PostToolUse hook** fires after every file edit, appends a one-line JSON record to `~/.claude/sessions/decisions.jsonl`.
2. **SessionStart hook** reads the last N records and writes a compact markdown summary to a temp file; that file is injected into the session via `CLAUDE_PREPEND` (or printed to stdout as a system note).

No external services, no running server, no API keys beyond what Claude Code already has.

### Files

```
session-decision-log/
  record_decision.py      # PostToolUse target: appends one record to decisions.jsonl
  inject_context.py       # SessionStart target: formats last N records as markdown
  SKILL.md                # /session-decision-log to view or clear the log
```

### Core scripts

**record_decision.py** (called by PostToolUse after Edit/Write):
```python
#!/usr/bin/env python3
import sys, json, os, hashlib
from datetime import datetime, timezone
from pathlib import Path

LOG = Path.home() / ".claude" / "sessions" / "decisions.jsonl"
LOG.parent.mkdir(parents=True, exist_ok=True)

tool_input = json.loads(sys.stdin.read() or "{}")
file_path = tool_input.get("file_path", tool_input.get("path", ""))
summary = tool_input.get("description", tool_input.get("old_string", "")[:80])

record = {
    "ts": datetime.now(timezone.utc).isoformat(),
    "file": file_path,
    "summary": summary,
}
with LOG.open("a") as f:
    f.write(json.dumps(record) + "\n")
```

**inject_context.py** (called by SessionStart):
```python
#!/usr/bin/env python3
import json
from pathlib import Path

LOG = Path.home() / ".claude" / "sessions" / "decisions.jsonl"
N = 20

if not LOG.exists():
    sys.exit(0)

lines = LOG.read_text().strip().splitlines()[-N:]
records = [json.loads(l) for l in lines if l.strip()]
if not records:
    sys.exit(0)

print("## Recent session decisions (last {})".format(len(records)))
for r in records:
    ts = r.get("ts", "")[:16].replace("T", " ")
    print(f"- `{r.get('file', '?')}` {ts} — {r.get('summary', '')}")
print()
```

### Hook entries (.claude/settings.json)

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "python3 ~/.claude/skills/session-decision-log/record_decision.py"
          }
        ]
      }
    ],
    "SessionStart": [
      {
        "type": "command",
        "command": "python3 ~/.claude/skills/session-decision-log/inject_context.py"
      }
    ]
  }
}
```

### Session plan

**Session 1 (~50 min):**
1. Write and test `record_decision.py`; run a few Edit calls and confirm records appear in `decisions.jsonl`.
2. Write `inject_context.py`; verify the markdown output is compact (< 500 tokens for 20 records).
3. Wire up hooks in `.claude/settings.json`; confirm PostToolUse fires after Edit.
4. Write `SKILL.md` for `/session-decision-log view` (tail last 20) and `clear` (truncate log).

**Session 2 (~30 min, optional):**
1. Add a `--since <hours>` flag to `inject_context.py` so only decisions from recent sessions are injected.
2. Add deduplication: skip records where `file` and `summary` match the previous entry (reduces noise from repeated small edits).
3. Add a compact "decisions this project" view filtered by cwd prefix.

### Limits

- `summary` comes from the tool input's `description` field (Edit) or truncated `old_string`; it may be generic. A second-pass extraction using a cheap LLM call would improve quality but adds latency and cost per edit.
- SessionStart hook timing: if Claude Code loads system context before hooks fire, the injected note appears as an early user message rather than a system prompt. Test this before relying on the inject path.
- Large repos with many files will grow the JSONL quickly; add a rotation step (keep last 500 lines) if the file grows past ~100 KB.
