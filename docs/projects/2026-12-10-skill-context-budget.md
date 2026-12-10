# skill-context-budget

**Source:** Build idea from 2026-12-10 discovery run
**Discovered:** 2026-12-10

**Gap:** No tool tells you which installed Claude Code skills add the most tokens to context, or which ones are loaded but contribute no active instructions ("zombie skills"). Skills accumulate silently; each one inflates every session.

**Closest existing tools checked:** `quotch` (own toolkit, tracks per-session usage limits, not per-skill overhead); `ccplug` (own toolkit, toggles plugins, no cost reporting); `rdemirian/claude-usage-budget` (live 5h/weekly limits in context, no per-skill breakdown); `addyosmani/agent-skills` (skill management CLI, no overhead reporting); `kurtpayne/skillscan-security` (retired, was a security scanner not a cost reporter).

---

## Implementation Plan

### Overview

A Python CLI + optional Claude Code hook that walks the skills directories, counts tokens per skill, and prints a ranked table. Run it once to audit; hook keeps it updated after installs.

### Files

```
skill-context-budget/
  skill_budget.py      # core: walk dirs, count tokens, print table
  SKILL.md             # Claude Code skill (optional — /skill-budget)
  .claude/settings.json # PostToolUse hook entry
```

### Core script (`skill_budget.py`)

```python
#!/usr/bin/env python3
"""Rank installed Claude Code skills by approximate token overhead."""
import sys
from pathlib import Path

SKILLS_DIRS = [
    Path.home() / ".claude" / "skills",
    Path.cwd() / ".claude" / "skills",
]

def approx_tokens(path: Path) -> int:
    try:
        return len(path.read_text(encoding="utf-8", errors="replace")) // 4
    except OSError:
        return 0

def scan():
    rows = []
    for d in SKILLS_DIRS:
        if not d.is_dir():
            continue
        for skill_dir in sorted(d.iterdir()):
            md = skill_dir / "SKILL.md"
            if md.exists():
                rows.append((skill_dir.name, approx_tokens(md), str(d)))
    rows.sort(key=lambda r: -r[1])
    if not rows:
        print("No skills found.")
        return
    total = sum(r[1] for r in rows)
    print(f"{'Skill':<40} {'Tokens':>8}  {'Dir'}")
    print("-" * 70)
    for name, tok, loc in rows:
        flag = "  ← heavy" if tok > 2000 else ""
        print(f"{name:<40} {tok:>8}  {loc}{flag}")
    print("-" * 70)
    print(f"{'TOTAL':<40} {total:>8}")

if __name__ == "__main__":
    scan()
```

### Hook entry (PostToolUse, fires after plugin installs)

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "mcp__.*__.*install.*|Bash(.*plugin install.*)",
        "hooks": [
          { "type": "command", "command": "python3 ~/.claude/skills/skill-context-budget/skill_budget.py" }
        ]
      }
    ]
  }
}
```

### Session plan

**Session 1 (~45 min):**
1. Write and test `skill_budget.py` against the local skills directory.
2. Add `--json` flag for machine-readable output.
3. Write `SKILL.md` so `/skill-budget` invokes it from inside Claude Code.

**Session 2 (~30 min, optional):**
1. Add the PostToolUse hook wiring.
2. Add a "zombie" flag: skills whose SKILL.md contains only a title and no imperative sentences (regex heuristic).
3. Add `--diff` flag: compare token totals before and after a skill install.

### Limits

- Token count is approximate (`len // 4`); real tokenization needs `tiktoken` or the Anthropic token-counting API.
- Skills that Claude Code loads only on invocation (not always-on) are still counted — the report is a worst-case ceiling.
- PostToolUse hook matching depends on the exact tool name; test after Claude Code updates.
