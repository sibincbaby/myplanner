# asr-gapcheck — find the speech your transcript left out

**Discovered:** 2027-01-03
**Status:** idea
**Effort:** 1–2 Claude sessions for phases 1–4; phase 5 is optional

## Gap

Speech-to-text engines sometimes drop whole phrases without an error, and the transcript still reads well, so nobody notices. Evidence:

- TinyASR [issue #107](https://github.com/dkaraush/tinyasr/issues/107) (open): in file mode, speech after an internal pause can be lost, and audio that starts mid-speech can come back empty.
- TinyASR [issue #91](https://github.com/dkaraush/tinyasr/issues/91) (opened on 29 December, now closed): dictated clinical notes lost whole sentences, including the one with the drug doses.
- TinyASR [issue #174](https://github.com/dkaraush/tinyasr/issues/174) (open): one user reports that most or all words were lost in 15 of 60 Hindi-English clips. Community fixes brought that to 0 on short clips, but losses remained on longer audio.
- [tinyasr_native](https://github.com/lab517io/tinyasr_native), a Flutter wrapper, warns: "The engine can leave words out without saying so… Keep the recording."
- Whisper users report the same kind of loss ([1](https://community.openai.com/t/whisper-leaves-out-chunks-of-speech-in-longer-transcript/715999), [2](https://community.openai.com/t/whisper-asr-model-skipping-chunks-in-audio-transcription/1067744)).

None of these reports were reproduced here.

## Closest existing tools

| Tool | What it does | What is missing |
|---|---|---|
| [asr-akhada](https://github.com/piyushrajyadav/asr-akhada) | Scores engines on your clips, counts empty outputs | Needs a correct reference transcript, so it cannot check a new recording |
| [asr-guard](https://github.com/naufalandya/asr-guard) | Flags text that Whisper invented during silence | The opposite error: it does not look for speech without text |
| [Voice-Transcript-Timing-Auditor](https://github.com/Govind-Singh999/Voice-Transcript-Timing-Auditor) | Measures gaps between timestamps | Never opens the audio, so a pause and lost speech look the same |
| [FR-EN-Profanity-Review](https://github.com/FabriceM76/FR-EN-Profanity-Review) | Its repo description says it finds speech that no subtitle covers | A Subtitle Edit plugin for finished subtitles, with no command line or retry |
| [AudiobookQC](https://github.com/kus142kus/AudiobookQC) | Finds omissions in narrated audiobooks | Needs the manuscript, and is built for Russian |

Repository and web searches on 3 January found no command-line tool that does this without a reference transcript. That is not proof that none exists.

## Stack

- Python 3.12, `numpy`, `onnxruntime` and the [Silero VAD](https://github.com/snakers4/silero-vad) model. `ffmpeg` decodes the audio.
- Input is the audio plus word timings as JSON: `{"text", "start", "end"}` in seconds. TinyASR already produces this shape, and a small adapter covers faster-whisper.
- No cloud calls, no database and no interface beyond the terminal.

## MVP scope

**In:** one command, `gapcheck audio.wav words.json`, that prints each stretch of speech with no words in it, with start, end, length and the words on either side. Exit code 1 if any gap is found.

**Out:** choosing the right words, live audio, speaker labels, a mobile app, fixing the engine.

## Phases

### Phase 1 — Detect gaps
- Decode to 16 kHz mono and run the VAD to get speech regions.
- Merge word timings into covered intervals with 0.3 s of padding, then subtract them from the speech regions. Report leftovers of 0.6 s or more.
- Drop impossible timings (negative, or past the end of the audio) and report how many were dropped. Issue #174 mentions word times of millions of seconds.
- **Verify:** unit tests with hand-made intervals, including overlaps, a gap at the very start and a gap at the very end.

### Phase 2 — Measure the detector
- Take 30 clips with good transcripts and remove known runs of 1, 3 and 6 words from the JSON.
- Report precision and recall by run length, and false alarms per hour on the untouched transcripts.
- **Go or stop:** continue only if recall is at least 90% for 3-word gaps with fewer than 5 false alarms per hour. If not, publish the numbers and stop.

### Phase 3 — Stretched timings
- Some engines hide a loss by stretching a neighbouring word or segment across it. Flag any word longer than 2 s, and any segment whose words per second of speech is far below the recording's own median.
- **Verify:** stretched versions of the phase 2 clips are caught.

### Phase 4 — Retry the gaps
- `--retry "<command>"` cuts each gap with 0.3 s of silence in front, runs the user's engine on that slice, and prints the recovered text as a suggestion. It never edits the transcript. The reporter of #107 says cutting at pauses and adding that lead-in recovered the lost word.
- Run the command without a shell, passing the file path as an argument.
- **Verify:** on clips where an engine really lost words, count how many gaps the retry recovers.

### Phase 5 — Optional: Flutter
- Port phase 1 to Dart as a small package, so a voice-notes app can mark "something was said here" and replay that part.

## Blockers and risks

- **Upstream may fix it first.** TinyASR 0.2.0 landed on 2 January. Re-test #107 on that version before starting. The tool stays useful only if it works across engines.
- **Shared blind spot:** TinyASR also uses Silero VAD. Speech that the VAD misses is invisible to both, so the report must say "no gap found", never "complete".
- **False alarms:** laughter, coughs, music and background voices look like speech. Phase 2 decides whether this is usable.
- **Short losses:** a single dropped word inside fast speech will usually be missed.
- **Test data:** the CoSHE Hinglish clips are non-commercial. Use them for local testing only and do not redistribute them.

## First prompt for Claude

> Build phases 1 and 2 of asr-gapcheck in Python 3.12: a CLI that takes an audio file and a JSON list of words with start and end times, runs Silero VAD, and lists speech regions of 0.6 s or more that no word covers. Ignore and count impossible timings. Then write an evaluation script that deletes runs of 1, 3 and 6 words from known-good transcripts and reports precision, recall and false alarms per hour. Stop after the evaluation and show me the numbers.
