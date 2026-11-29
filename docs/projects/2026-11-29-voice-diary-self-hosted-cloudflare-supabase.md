# voice-diary — self-hosted voice diary on Cloudflare + Supabase

**Source:** <https://github.com/leochiu-a/voice-diary>
**Discovered:** 2026-11-29
**Viability:** 4/4

> A self-hosted voice diary: speak or type a note, it is transcribed to text (OpenAI Whisper), stored in Supabase, and served from a Cloudflare Worker. The whole stack costs under $1/month at personal scale.

## Viability Scores

| Criterion | Score |
|-----------|-------|
| Weekend-buildable | 1/1 |
| Fills a gap | 1/1 |
| Novel | 1/1 |
| Daily utility | 1/1 |
| **Total** | **4/4** |

Weekend-buildable: Cloudflare Workers + Supabase is a well-documented combination and both have generous free tiers. Fills a gap: no diary or daily logging tool is in the user's toolkit. Novel: a self-hosted, Cloudflare-native voice diary avoids a third-party app and keeps data under the user's control. Daily utility: a quick voice note at day's end is a natural daily habit.

---

## Overview

**Working name: `vlog`.** A clean-room build of the leochiu-a/voice-diary concept.

`vlog` is a minimal web app: a single page with a record button. Press it, speak, release. The audio is uploaded to a Cloudflare Worker, which forwards it to OpenAI Whisper for transcription, stores the transcript in Supabase, and optionally summarises it with the Claude API. The app shows a timeline of past entries.

## Stack Recommendation

- **Backend:** Cloudflare Worker (TypeScript), using the Workers `fetch` handler and R2 for audio storage.
- **Database:** Supabase (Postgres) for entries: `id, created_at, transcript, summary, audio_key`.
- **Audio storage:** Cloudflare R2 (free tier: 10 GB). Audio files are keyed by entry ID.
- **Transcription:** OpenAI Whisper (`gpt-4o-audio-preview` or the standard Whisper API).
- **Summary:** Claude API (`claude-haiku-5-5` for cost — one sentence summary of each entry). Optional.
- **Frontend:** A single HTML file served from the Worker (no build step), using the browser MediaRecorder API and vanilla JS fetch.
- **Auth:** A single hardcoded secret in the Worker env vars (`DIARY_TOKEN`). The page includes the token in every request header. Good enough for a personal tool.
- **Deployment:** `wrangler deploy`.

## MVP Scope

**In scope:**
- A web page with a "Hold to record" button.
- On release: upload the WebM audio blob to `POST /entries`; the Worker transcribes it, stores the entry, and returns the transcript.
- The page shows the new entry immediately.
- `GET /entries` returns the last 30 entries in reverse-chronological order.
- Each entry card shows the transcript and the timestamp. No edit, no delete in the MVP.
- A `DIARY_TOKEN` header check on all routes; a missing or wrong token returns 401.

**Out of scope for MVP:**
- Claude summarisation (Phase 3 add-on).
- Search.
- Tags or moods.
- Mobile app.
- Text-only entry without audio.

## Implementation Phases

### Phase 1: Supabase schema and Worker skeleton
**Goal:** `GET /entries` returns an empty array; `POST /entries` with a JSON body stores an entry.
**Files:** `supabase/migrations/001_initial.sql`, `src/worker.ts`, `wrangler.toml`, `package.json`.
**Key steps:**
1. `001_initial.sql`: `create table entries (id uuid primary key default gen_random_uuid(), created_at timestamptz default now(), transcript text not null, summary text, audio_key text)`.
2. `wrangler.toml`: set `name = "vlog"`, add `[[r2_buckets]]` binding for audio, add env vars `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `DIARY_TOKEN`, `OPENAI_API_KEY`.
3. `worker.ts`: a `fetch` handler that routes `GET /entries` and `POST /entries`. Use the Supabase REST API directly (no npm client needed in the Worker) via `fetch`.
4. Add the token check middleware: compare `request.headers.get('x-diary-token')` to `env.DIARY_TOKEN`.
**Verify:** `wrangler dev`, curl `GET /entries` with the right token — returns `[]`. Curl `POST /entries` with `{transcript: "hello"}` — returns the new entry.

### Phase 2: Audio upload and Whisper transcription
**Goal:** `POST /entries` with a multipart audio blob transcribes it and stores the entry.
**Files:** Update `src/worker.ts` with multipart parsing and R2 upload, add `src/transcribe.ts`.
**Key steps:**
1. Parse the multipart form body with the Workers `request.formData()` API. The form has one field: `audio` (a `File`).
2. Upload the audio blob to R2: `env.AUDIO_BUCKET.put(entryId, audioBlob)`.
3. `transcribe.ts`: forward the audio to OpenAI's Whisper API (`POST https://api.openai.com/v1/audio/transcriptions`, `model: whisper-1`, `file: audioBlob`). Return the transcript string.
4. Store the entry in Supabase with the transcript and the R2 key.
**Verify:** Use `wrangler dev` and the browser's MediaRecorder to record 5 seconds of speech. The returned entry has a correct transcript.

### Phase 3: Frontend and Claude summary
**Goal:** A usable single-page app; each entry has a one-sentence AI summary.
**Files:** `public/index.html` (served from the Worker as a static response), update `src/worker.ts` to serve the page and add `src/summarise.ts`.
**Key steps:**
1. `index.html`: a minimal page with a "Hold to record" button (uses `mousedown`/`mouseup` and `touchstart`/`touchend`), a loading spinner, and an entries list. No framework, no build step.
2. After `POST /entries` resolves, prepend the new entry card to the list.
3. `summarise.ts`: call the Claude API with the transcript, ask for a one-sentence summary in the same language as the transcript. Use `claude-haiku-5-5`.
4. Store the summary in the `summary` column. Show it in the entry card as a subtitle.
5. Gate summarisation behind `env.CLAUDE_API_KEY` — if the env var is absent, skip it silently.
**Verify:** Record a 30-second voice note. The entry card shows the full transcript and a one-sentence summary beneath it.

### Phase 4: Polish and deployment docs
**Goal:** A shareable README and a one-command deploy.
**Files:** `README.md`, update `wrangler.toml` with comments, add `scripts/setup.sh`.
**Key steps:**
1. `README.md`: prerequisites (Cloudflare account, Supabase project, OpenAI key, optional Claude key), 5-step deploy (`wrangler login`, create R2 bucket, set secrets, run migration, `wrangler deploy`).
2. `scripts/setup.sh`: automates the R2 bucket creation, Supabase migration, and `wrangler secret put` prompts.
3. Add `GET /entries/:id/audio` to stream the R2 audio back (for a future playback button). Return 404 if `audio_key` is null.
4. Set a `Cache-Control: max-age=0` on the page response so changes deploy immediately.
**Verify:** Follow the README from scratch on a fresh Cloudflare account. The app is live in under 10 minutes.

## Estimated Effort

About 1 Claude Code session.
- **Session 1:** All four phases. The Cloudflare Workers + Supabase + Whisper plumbing is well-documented, so the main work is the multipart audio handling in the Worker and the MediaRecorder integration in the frontend.

## Potential Blockers

- **MediaRecorder codec:** Browsers record in WebM/Opus by default. Whisper accepts it, but confirm the MIME type before sending. Add `{type: 'audio/webm;codecs=opus'}` to the MediaRecorder constructor.
- **Cloudflare Worker body size:** Workers have a 100 MB body limit. A 10-minute voice note at 128 kbps is about 10 MB, well within the limit. Document a recommended 5-minute cap.
- **Supabase free tier limits:** The free tier allows 500 MB of database storage and 1 GB of egress per month. At a few entries per day this is comfortable. R2 free tier is 10 GB storage and 1 million Class B operations per month — also comfortable.
- **OpenAI Whisper cost:** Whisper is $0.006 per minute. At 5 minutes per day that's about $0.90/month. Document this in the README.
- **Claude summary latency:** Haiku is fast, but adding a second API call adds 1–3 seconds to the upload response. Run the summary asynchronously (store the entry first, return to the browser, then update the summary column in the background) if latency is noticeable.
