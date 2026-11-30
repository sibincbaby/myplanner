# HeyZoku — offline voice orchestrator for coding agents

**Source:** <https://www.producthunt.com/posts/heyzoku>
**Discovered:** 2026-11-30
**Viability:** 4/4

> Terminal tool that listens for a hotkey, records a voice command, runs it through Parakeet (offline ASR), and routes it to the active coding agent CLI (Claude Code, Codex, Gemini). No internet required for speech recognition; all processing happens on-device.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: a hotkey daemon + Parakeet inference + stdin injection is under 300 lines of Python. Fills a gap: the user has a voice dictation plugin (voice-to-claude, hns) but all require the internet; an offline equivalent doesn't exist in the toolkit. Novel: Parakeet is a state-of-the-art on-device ASR (released by NVIDIA in 2025, optimised for CPU on modern hardware) — using it in a coding-agent context is fresh. Daily utility: voice input for long prompts is a daily time-saver.

---

## Overview

**Working name: `vox`.** An offline voice-to-agent CLI daemon.

`vox` runs as a background process. Press the global hotkey (default: `Ctrl+Alt+V`), speak your command, release to stop. `vox` transcribes with Parakeet, formats the transcription (optional prefix/suffix), and types it into the active terminal window using `xdotool` (Linux) or `osascript` (macOS). The agent in the terminal receives it as if the user typed it.

## Stack Recommendation

- **Language:** Python 3.12
- **ASR:** `parakeet-tdt-0.6b` via `nemo_toolkit` or the lighter `faster-whisper` with the `tiny.en` model as a fallback
- **Hotkey:** `pynput` for global hotkey detection (cross-platform)
- **Audio capture:** `sounddevice` (wraps PortAudio, works headless)
- **Terminal injection:** `xdotool type` on Linux, `osascript` / `cliclick` on macOS
- **Config:** `~/.config/vox/config.toml` — hotkey, model choice, prefix/suffix, target app
- **Tests:** `pytest` unit tests for the transcription formatter and config loader

## MVP Scope

**In scope:**
- Background daemon started with `vox start`
- Global hotkey: hold to record, release to transcribe and type
- Parakeet `tdt-0.6b` for transcription (CPU, ~0.3 s for a 5-second clip on modern hardware)
- Text injection into the focused terminal window (xdotool on Linux, osascript on macOS)
- Optional prefix: `--prefix "claude: "` so the agent sees `claude: <your words>`
- `vox status` shows daemon state; `vox stop` shuts it down
- Config file for hotkey and model

**Out of scope for MVP:**
- Wake-word activation (always-on listening)
- Multi-language support
- Agent-aware routing (always types into the focused window)
- GUI

## Implementation Phases

### Phase 1: Audio capture + Parakeet transcription
**Goal:** Record a clip and transcribe it offline.
**Files:** `src/audio.py`, `src/transcribe.py`, `tests/test_transcribe.py`.
**Key steps:**
1. `AudioCapture.record(duration_s) -> np.ndarray` using `sounddevice.rec()`; 16 kHz mono.
2. `Transcriber.transcribe(audio: np.ndarray) -> str` loads `parakeet-tdt-0.6b` on first call, caches the model.
3. `tests/test_transcribe.py` loads a 5-second WAV fixture and asserts the transcript contains expected words.
4. Verify: `python -c "from src.transcribe import Transcriber; t=Transcriber(); print(t.transcribe_file('test.wav'))"`.

### Phase 2: Hotkey daemon + hold-to-record
**Goal:** Hold `Ctrl+Alt+V`, speak, release, get text.
**Files:** `src/daemon.py`, `src/hotkey.py`.
**Key steps:**
1. `pynput.keyboard.GlobalHotKeys` watches for the hotkey press/release.
2. On press: start `AudioCapture` in a thread. On release: stop capture, pass clip to `Transcriber`.
3. `daemon.py` runs the event loop; `vox start` launches it via `subprocess.Popen` and writes the PID to `~/.config/vox/daemon.pid`.
4. Verify: start the daemon, hold the hotkey, speak, release, confirm the transcript is printed to the daemon log.

### Phase 3: Terminal text injection
**Goal:** Transcribed text is typed into the focused terminal.
**Files:** `src/inject.py` (platform-specific), updated `src/daemon.py`.
**Key steps:**
1. `Injector.type(text: str)` — on Linux calls `xdotool type --clearmodifiers '<text>'`; on macOS uses `osascript -e 'tell application "System Events" to keystroke "<text>"'`.
2. Apply the configured prefix/suffix before injecting.
3. Verify: start the daemon, focus a terminal running Claude Code, hold the hotkey, say "explain this function", release — confirm the text appears at the Claude Code prompt.

### Phase 4: Config + packaging
**Goal:** `pip install vox-agent` and `vox start` works out of the box.
**Files:** `pyproject.toml`, `~/.config/vox/config.toml` defaults, `vox status` / `vox stop` commands, `README.md`.
**Key steps:**
1. `vox init` writes a default `config.toml` and prints a setup checklist (xdotool install, model download).
2. `vox status` reads the PID file and reports daemon state + last transcript.
3. Write a README with a GIF of the full flow.
4. Verify: install from a fresh virtualenv; `vox init && vox start`; test on a live Claude Code session.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** All four phases. The audio + Parakeet pipeline is the main work; injection is straightforward.

## Potential Blockers

- **Parakeet model size:** `tdt-0.6b` is ~600 MB; first-run download may be slow. Offer `faster-whisper tiny.en` as a 150 MB fallback with a note in the README.
- **macOS accessibility permissions:** `osascript` keyboard injection requires Accessibility permission; `vox init` should print the exact System Settings path.
- **Linux Wayland:** `xdotool` does not work under Wayland. Detect `$XDG_SESSION_TYPE` and warn; a Wayland-compatible path (via `ydotool`) is a future improvement.
- **Hotkey conflicts:** `Ctrl+Alt+V` may conflict with other apps. Make the hotkey fully configurable from the first commit.
