# claude-task-classifier-hook

**Discovered:** 2026-12-12
**Status:** idea

## Gap

Claude Code routes every incoming turn to the same model regardless of task complexity. A one-line "explain this" costs the same as "refactor the auth module". There is no lightweight, zero-infrastructure hook that annotates task complexity so the user can quickly switch models or a downstream router can act on it.

## Closest existing tools

| Tool | Why it doesn't cover this gap |
|------|-------------------------------|
| `quotch` (own toolkit) | Tracks token usage limits, not per-task complexity |
| `ccauto-resume` (own toolkit) | Resumes sessions after a limit reset, unrelated |
| `weave-os/router` (seen 2026-12-11) | Full Go service requiring endpoint swap; too heavy for single-dev use |
| PraisonAI routing tier | Platform-level multi-agent framework, not a Claude Code hook |

## First version (1 session)

A `PreTurnHook` registered in `settings.json`:

```json
{
  "hooks": {
    "PreTurnHook": "python3 ~/.claude/hooks/task_classifier.py"
  }
}
```

`task_classifier.py` (~60 lines):
1. Reads `$CLAUDE_TURN_INPUT` (the user message).
2. Scores on three signals:
   - Length > 120 words → +1 complex
   - Keywords `refactor|architect|design|migrate|rewrite|convert all` → complex
   - Keywords `explain|list|what is|summarise|translate` → simple
   - Default → medium
3. Writes `<!-- task: simple|medium|complex -->` to `~/.claude/task-hint.txt`.
4. A `CLAUDE_PREPEND` env var or `SessionStart` hook injects the hint as a one-liner system note at the top of the next turn.

Output is a single annotated line the user sees at the top of Claude's response preamble. No server, no API key, no external state.

## Stretch (session 2)

- Surface the hint in the status line via a Claude Code plugin so it's visible without reading the transcript.
- Track a rolling 10-turn histogram of complexity labels to `~/.claude/task-hist.json` for `quotch`-style reporting.
