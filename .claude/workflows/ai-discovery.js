export const meta = {
  name: 'ai-discovery',
  description: 'Daily AI/agent project discovery — search, viability screen, generate plans, write to VitePress',
  phases: [
    { title: 'Discovery', detail: 'Search internet for new AI projects' },
    { title: 'Viability', detail: 'Score each candidate on 4 criteria' },
    { title: 'Planning', detail: 'Generate Claude-executable plans for viable projects' },
    { title: 'Write', detail: 'Write markdown files and commit' },
  ],
}

// ponytail: workflow scripts can't call Date.now(); when the caller omits the date, derive it
// from the shell. Validate hard — the low-effort agent has echoed the literal `date +%F`
// instead of running it, which then poisons every filename and the commit message. Loud
// throw beats a garbage-but-committed result that looks done. Add args.date to skip entirely.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
async function deriveDate() {
  const prompts = [
    `Use the Bash tool to run \`date +%F\` and return ONLY its stdout — a 10-char YYYY-MM-DD date. Do NOT echo the command text back.`,
    `Execute the shell command  date +%F  via Bash, then reply with ONLY the resulting date. If your reply is not 10 chars matching NNNN-NN-NN, you failed.`,
  ]
  for (const p of prompts) {
    const out = (await agent(p, { label: 'today', effort: 'low' }))?.trim()
    if (out && DATE_RE.test(out)) return out
  }
  throw new Error('date derivation failed — agent never returned a YYYY-MM-DD date')
}
const DATE = (args?.date && DATE_RE.test(args.date)) ? args.date : await deriveDate()
// ponytail: repoRoot passed by caller so this works in both local and cloud environments
const REPO_ROOT = args?.repoRoot ?? '/home/sibin/my-works/myplanner'

const INTEREST_PROFILE = `
Interest profile (from analysis of 168+ personal projects in ~/my-works):
- Claude/LLM tooling: CLI tools, extensions, wrappers around Claude and other LLMs
- Agent UIs: custom agent interfaces (openclaw, claw-desk, gravity-claw variants)
- Dev productivity: coding assistants, voice tools, diary/logging, redmine integrations
- Personal finance AI: expense tracking, budget analysis, card management tools
- Flutter + web AI apps: mobile-first AI-powered personal tools

EXECUTOR CONTEXT: Claude is the builder. Viability and planning are scoped to what
Claude can execute autonomously. No stack constraint — user works in Flutter, Nuxt 4,
Node.js, Python, Rust all via Claude.
`

phase('Discovery')

const DISCOVERY_SCHEMA = {
  type: 'object',
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'url', 'source', 'description', 'why_interesting', 'interest_score'],
        properties: {
          title: { type: 'string' },
          url: { type: 'string' },
          source: { type: 'string' },
          description: { type: 'string' },
          why_interesting: { type: 'string' },
          interest_score: { type: 'number', minimum: 0, maximum: 4 }
        }
      }
    }
  }
}

const seenRaw = await agent(
  `Read the file ${REPO_ROOT}/state/seen.json and return its raw JSON content as a plain string. If the file is missing or contains invalid JSON, return the string "[]". Return ONLY the JSON string, nothing else.`,
  { label: 'read-seen', effort: 'low' }
)

const discovery = await agent(`
You are the Discovery Agent. Date: ${DATE}.

Search broadly across the internet for the NEWEST and most interesting AI/agent/automation projects that surfaced in the last 24-48 hours.

INTEREST PROFILE:
${INTEREST_PROFILE}

SEARCH STRATEGY:
- Determine the best currently-active sources yourself — do NOT use a fixed list. AI community activity shifts daily. Good source categories: code hosting platforms (trending sections), technical forums, developer social platforms, community aggregators, product launch platforms, AI-specific newsletters and communities.
- Search at least 5-6 distinctly different source types.
- Focus on NEWLY published or trending items, not evergreen popular projects.

WHAT TO FIND:
Projects and tools involving: LLMs, AI agents, MCP servers, Claude integrations, AI automation, AI productivity, AI finance, voice AI, coding assistants, agent UIs, multi-agent systems.

DEDUPLICATION:
Previously seen items (skip any URL from this list): ${seenRaw}

SCORING (interest_score = 0 to 4, one point per interest area hit):
- Claude/LLM tooling: +1
- Agent UI: +1
- Dev productivity: +1
- Personal finance AI: +1
- Flutter/web AI app: +1
Only include candidates with interest_score >= 2.
Return top 8-10 candidates ranked by interest_score descending.
`, {
  label: 'discover',
  schema: DISCOVERY_SCHEMA,
  effort: 'high'
})

const candidates = discovery?.candidates ?? []
log(`Discovered ${candidates.length} candidates`)

if (candidates.length === 0) {
  await agent(
    `Create directory ${REPO_ROOT}/docs/daily if it does not exist. Then write this exact content to ${REPO_ROOT}/docs/daily/${DATE}.md:\n\n# Discovery Digest — ${DATE}\n\nNo new candidates found today. All discovered items were either previously seen or scored below the interest threshold (score < 2/4).\n\nAfter writing the file run: cd ${REPO_ROOT} && git add docs/daily/${DATE}.md && git commit -m "chore: daily digest ${DATE} — no new items"`,
    { label: 'write-empty-digest', effort: 'low' }
  )
} else {

phase('Viability')

const VIABILITY_SCHEMA = {
  type: 'object',
  required: ['url', 'title', 'test', 'build', 'reasoning'],
  properties: {
    url: { type: 'string' },
    title: { type: 'string' },
    test: { type: 'boolean' },
    test_idea: { type: 'string' },
    post_angle: { type: 'string' },
    build: { type: 'boolean' },
    gap: { type: 'string' },
    closest_existing: { type: 'string' },
    first_version: { type: 'string' },
    reasoning: { type: 'string' }
  }
}

const viabilityResults = await parallel(candidates.map(c => () =>
  agent(`
Screen this find using the rules in ${REPO_ROOT}/routines/ai-discovery.md. Read that file first and follow its TEST / BUILD / SKIP definitions, own-toolkit list and safety rules exactly.

Title: ${c.title}
URL: ${c.url}
Description: ${c.description}

Check the repo (licence, creation date, README limits, issues) and search for existing alternatives before deciding. Set test=true and/or build=true, fill the related fields, and write 2-3 sentences of reasoning that name the alternatives you found.
`, {
    label: `screen:${c.title.slice(0, 25)}`,
    schema: VIABILITY_SCHEMA,
    phase: 'Viability',
    effort: 'medium'
  })
))

const scored = viabilityResults.filter(Boolean)
const tests = scored.filter(v => v.test)
const viable = scored.filter(v => v.build)
log(`Screening: ${tests.length} to test, ${viable.length} to build, ${scored.length} screened`)

phase('Planning')

const planResults = viable.length > 0
  ? await parallel(viable.map((v, idx) => () => {
      const c = candidates.find(c => c.url === v.url) ?? candidates[idx]
      return agent(`
Write a Claude-executable implementation plan for this project.

Project: ${v.title}
URL: ${v.url}
Description: ${c?.description ?? ''}
Why interesting: ${c?.why_interesting ?? ''}
Gap: ${v.gap}. First version: ${v.first_version}. Assessment: ${v.reasoning}

${INTEREST_PROFILE}

Write in markdown with these sections:
## Overview
## Stack Recommendation
## MVP Scope
## Implementation Phases

3-5 phases. For each phase use this exact format:

### Phase N: [Name]
**Goal:** one sentence describing what works at the end of this phase
**Files to create/modify:**
- \`path/to/file.ext\` — what it does
**Key steps:**
1. Numbered implementation step with enough detail to execute
2. ...
**Verify:** exact command or observable action to confirm this phase works

## Estimated Effort
X Claude Code sessions (1 session ≈ 2-4 hours of Claude work). Briefly describe what fills each session.

## Potential Blockers
Auth requirements, external APIs, complexity spikes, or anything that could derail. Be specific.

Be specific: name actual files, commands, libraries. Claude executes this directly.
`, {
        label: `plan:${v.title.slice(0, 25)}`,
        phase: 'Planning',
        effort: 'high'
      })
    }))
  : []

const successfulPlans = planResults.filter(Boolean)
log(`Planning: ${successfulPlans.length}/${viable.length} plans generated`)

phase('Write')

const slugOf = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const testMd = tests.length
  ? tests.slice(0, 3).map(v => `- **[${v.title}](${v.url})** — ${v.test_idea}\n  - Post angle: ${v.post_angle}`).join('\n')
  : '_Nothing worth testing today._'
const buildMd = viable.length
  ? viable.slice(0, 2).map(v => `- **[${v.title}](../projects/${DATE}-${slugOf(v.title)}.md)** — Gap: ${v.gap} Closest existing: ${v.closest_existing}. First version: ${v.first_version}`).join('\n')
  : '_No build ideas today._'
const skipMd = scored.filter(v => !v.test && !v.build).map(v => `| [${v.title}](${v.url}) | ${v.reasoning.replace(/\|/g, '/').replace(/\n/g, ' ')} |`).join('\n')

const digestMd = `# Discovery Digest — ${DATE}\n\n## Test today\n\n${testMd}\n\n## Build ideas\n\n${buildMd}\n\n## Skipped\n\n| Project | Why |\n|---------|-----|\n${skipMd}\n`

const projectFiles = viable.map((v, i) => {
  const c = candidates.find(c => c.url === v.url)
  const plan = planResults[i] ?? '_Plan generation failed — will retry tomorrow._'
  const slug = slugOf(v.title)
  return {
    slug,
    path: `${REPO_ROOT}/docs/projects/${DATE}-${slug}.md`,
    content: `# ${v.title}\n\n**Source:** <${v.url}>\n**Discovered:** ${DATE}\n**Gap:** ${v.gap}\n**Closest existing:** ${v.closest_existing}\n**First version:** ${v.first_version}\n\n> ${c?.why_interesting ?? ''}\n\n${v.reasoning}\n\n---\n\n## Implementation Plan\n\n${plan}\n`
  }
})

const newSeen = candidates.map(c => ({ url: c.url, title: c.title, date_seen: DATE }))

await parallel([
  () => agent(
    `Create directory ${REPO_ROOT}/docs/daily if it does not exist. Write this exact content to ${REPO_ROOT}/docs/daily/${DATE}.md:\n\n${digestMd}`,
    { label: 'write-digest', phase: 'Write', effort: 'low' }
  ),
  ...projectFiles.map(f => () => agent(
    `Create directory ${REPO_ROOT}/docs/projects if it does not exist. Write this exact content to ${f.path}:\n\n${f.content}`,
    { label: `write-project:${f.slug}`, phase: 'Write', effort: 'low' }
  ))
])

await agent(
  `Read ${REPO_ROOT}/state/seen.json. Parse as JSON array. Append these entries: ${JSON.stringify(newSeen, null, 2)}. Write the updated array back to ${REPO_ROOT}/state/seen.json as pretty-printed JSON.`,
  { label: 'update-seen', phase: 'Write', effort: 'low' }
)

// The sidebar is generated from docs/daily and docs/projects by config.ts; never edit config.ts here.

await agent(
  `Run: cd ${REPO_ROOT} && git add -A && git commit -m "chore: daily discovery ${DATE} — ${tests.length} to test, ${viable.length} to build". Report the commit hash.`,
  { label: 'git-commit', phase: 'Write', effort: 'low' }
)

log(`Done — digest + ${projectFiles.length} project plan(s) committed`)

} // end candidates.length > 0
