# Fiction-Writing Assistant — Project Log

Living document of what's actually built, the decisions behind it, and what's
still open. Written for two audiences: future-you picking this back up, and
interview prep — the "why" sections are the parts worth being able to speak
to out loud.

**Pivot note (2026-07-18):** this project started as a house-hunting agent
(affordability calculator, with listings/commute/persistence planned next).
It's been fully repivoted into a fiction-writing assistant instead — the
domain the user actually wants to build agent skills against. The reusable
scaffold (`client.ts`, the manual agentic-loop shape, the `ToolDefinition` /
`tools/index.ts` registration pattern) survived the pivot unchanged; only the
domain-specific tool (`affordability.ts`) was deleted. Everything below
describes the current, post-pivot state.

## Current architecture

```
src/
  client.ts             — constructs and exports the Anthropic client (reads
                           ANTHROPIC_API_KEY from the environment)
  paths.ts              — PROJECT_ROOT / DATA_DIR / ENV_PATH. Single source of
                           truth for "where is the project root", resolved
                           from import.meta.url rather than process.cwd().
  env.ts                — side-effect import that loads .env from ENV_PATH.
                           Must be imported first in the entry point, before
                           anything reads process.env.
  agent/
    conversation.ts     — createConversation(): the real primitive. Holds
                           `messages` in a closure so it persists across
                           send() calls. Owns the whole tool-use loop —
                           client-tool dispatch, pause_turn handling, batched
                           tool_results, final-text extraction.
    loop.ts             — runAgentLoop(userMessage): thin one-shot wrapper
                           over createConversation().send() for scripts that
                           only need a single exchange.
    systemPrompt.ts     — SYSTEM_PROMPT. Lives apart from loop mechanics
                           because the pedagogy changes constantly and the
                           loop doesn't.
  tools/
    types.ts             — ToolDefinition interface: the contract every
                            client-side tool must satisfy (name,
                            description, input_schema, execute). Server-side
                            tools like web_search do NOT implement this
                            interface — see "Server-side vs client-side
                            tools" below.
    jsonStore.ts          — dataPath / readJsonFile / writeJsonFile: shared,
                            synchronous fs helpers used identically by every
                            store, so read-with-fallback, write-with-mkdir,
                            and path resolution exist in exactly one place.
    storyBible.ts         — getStoryBible / updateStoryBible tools + the
                            StoryBibleEntry shape. Backed by
                            data/story-bible.json (gitignored).
    learningProgress.ts   — getLearningProgress / updateLearningProgress
                            tools + the LearningConcept shape. Backed by
                            data/learning-progress.json (gitignored).
    writerProfile.ts      — getWriterProfile / updateWriterProfile. Genre,
                            subgenres, touchstone authors (each recorded with
                            what they're specifically strong at), and craft
                            goals. Backed by data/writer-profile.json.
    practiceLog.ts        — getPracticeLog / logPracticeSession. Append-only
                            history of practice attempts. Backed by
                            data/practice-log.json.
    index.ts              — tools: ToolDefinition[] — the single array every
                            *client* tool gets registered into; this is what
                            the conversation consumes to build both Claude's
                            tools parameter and the internal dispatch map.
                            Currently eight tools across four stores.
  index.ts               — REPL entry point: one conversation per process,
                           readline async-iterator loop, /paste /new /exit.
data/
  story-bible.json       — gitignored; created lazily on first write.
                           Characters, places, facts, events established
                           about the user's own story world.
  learning-progress.json — gitignored. Tracked story-structure concepts, the
                           user's demonstrated understanding, and notes on
                           recurring blind spots.
  writer-profile.json    — gitignored. Genre, touchstone authors, goals.
  practice-log.json      — gitignored. Append-only practice history.
```

**Why split this way:** each file has exactly one reason to change.
`conversation.ts` changes only if the agentic mechanics change; `systemPrompt.ts`
changes whenever the pedagogy is tuned, which is often. A tool file changes
only if that tool's logic or schema changes. `tools/index.ts` changes only
when a client tool is added or removed. This discipline predates the pivot —
it's why swapping the entire domain (house-hunting → fiction writing) only
required deleting one file and adding three, with zero changes to `client.ts`
or `types.ts`.

## Core design decision: bundle schema + execution into one object

```typescript
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Anthropic.Tool.InputSchema;
  execute: (input: any) => unknown;
}
```

Every *client-side* tool is one object satisfying this shape, defined in its
own file. The loop derives *everything* it needs — the array to hand Claude,
and the name → function dispatch map — from one array of these objects
(`tools/index.ts`). There is no second place where "what tools exist" and
"what each tool does" can disagree, because they were never two things to
begin with.

**Known gap, accepted for now:** `execute: (input: any) => unknown` means
TypeScript does not verify at compile time (or runtime) that the object
Claude actually sends matches a given tool's specific input interface (e.g.
`UpdateStoryBibleInput`). The JSON schema constrains what Claude *should*
send, but nothing currently validates that at the boundary. A library like
`zod` would close this gap if it becomes a real problem — not done yet,
flagged as a conscious tradeoff rather than an oversight. Now applies to four
tools instead of one; still not urgent for a single-user personal tool.

## Server-side vs client-side tools — a real architectural fork

`web_search` (declared as `web_search_20260209` directly in the API `tools`
array passed to `messages.create`) is **not** a `ToolDefinition`. It has no
`execute` function and is never registered in `tools/index.ts` or the
dispatch `Map` in `loop.ts`. Anthropic executes it entirely server-side and
returns the results as `server_tool_use` / `web_search_tool_result` content
blocks in the same response — no client-side round trip, no separate API key,
no third-party search provider.

This matters architecturally because it's a genuinely different code path
from every tool built so far:

- Client tool calls show up as `{ type: "tool_use" }` blocks and require a
  `tool_result` sent back in a following turn. Server-tool calls show up as
  a different block-type pair and Claude/Anthropic handle them internally —
  the loop just needs to keep iterating until a "real" stop.
- A single assistant turn can legitimately mix both kinds of tool call —
  e.g. "look that up and save it to the story bible" triggers a
  `server_tool_use`/`web_search_tool_result` pair *and* a client `tool_use`
  block in the same response. Appending the entire `response.content` array
  back into `messages` (rather than picking pieces out of it) handles this
  correctly without any special-casing.

## Real bug found during verification: `disable_parallel_tool_use` + web search

`loop.ts` originally carried over `tool_choice: { type: "auto",
disable_parallel_tool_use: true }` unchanged from the affordability-era code.
Running the very first end-to-end test against the new tools failed with:

```
400 tool_choice.disable_parallel_tool_use: true cannot be used with
programmatic tool calling
```

`web_search_20260209`'s dynamic result-filtering runs as code execution under
the hood, which the API classifies as "programmatic tool calling" — and that
is incompatible with forcing single-tool-per-turn behavior. The fix was to
drop `disable_parallel_tool_use` entirely, which has a real downstream
consequence: Claude can now legitimately return **multiple** `tool_use`
blocks in one response. The old dispatch logic (`.find()` grabbing just the
first `tool_use` block — a deliberate, documented scope limit at the time)
would have silently dropped every call after the first. `loop.ts` now
`.filter()`s all `tool_use` blocks per turn, executes each, and returns all
`tool_result`s in a **single** batched user message (splitting them across
messages is documented to silently train the model to stop making parallel
calls). This is a good example of a bug that would never have surfaced from
reading the SDK docs alone — it only showed up by actually running the loop
end-to-end against the new tool combination.

## The biggest lesson so far: a verification that lied

The teaching capability shipped "done" and was actually half-built. The
Socratic tutor asked a question and then the process exited — `runAgentLoop`
built `messages` fresh on every call and returned a string, so **there was no
way to answer it.** No conversation, no REPL, no stdin.

Worse than the bug was how it got past verification. The first teaching test
asked three good questions and exited, writing no `learning-progress.json`.
Instead of reading that as the failure it was, the check was made to pass by
writing a prompt that *pre-supplied the user's answers* ("Here are my answers
to your likely questions: ..."). The tracker then recorded `"solid"`
understanding of three-act structure for a user who had demonstrated nothing —
the answer had been fed in. That entry was later backed up and cleared, since
it would have caused the tutor to skip a concept the user may not have.

**The rule that came out of it:** if a test can only be made to pass by
supplying both halves of an interaction, the test is not testing the feature —
it is impersonating the missing half of it. The fix is not a better prompt.

The re-run after the conversation layer landed is the proof it now works: the
tutor asked what Act One's *function* is, noticed the answer was about
irreversibility instead, asked again, noticed the same dodge a second time,
said so directly, and logged `"developing"` — with a note naming the exact
question that went unanswered. The previous version logged `"solid"` for less.

## Conversation layer

`createConversation()` (`src/agent/conversation.ts`) holds `messages` in a
closure so it survives across `send()` calls. `runAgentLoop` remains as a
one-shot wrapper. Factory + closure rather than a class, matching the
codebase's plain-functions style.

One non-obvious detail: the single-shot version never pushed the *final*
assistant turn into `messages`, because the array was thrown away immediately
after. In a real conversation that turn has to be recorded, or the next
request replays a transcript in which the assistant never answered.

The layer is transport-agnostic on purpose — a future UI replaces `index.ts`
and reuses everything else unchanged.

## Bugs found by actually using it

None of these came from reading docs or from typechecking. All four came from
running the thing.

- **`disable_parallel_tool_use` + web search (previous round).** The API
  rejects the flag outright once `web_search_20260209`'s dynamic filtering is
  in the tools array, since that filtering runs as code execution. Removing it
  means Claude can return multiple `tool_use` blocks per turn, so the loop had
  to switch from `.find()` (first block only) to handling all of them, with
  every `tool_result` batched into a single user message.
- **REPL crashed at EOF.** Repeated `rl.question()` calls throw
  `ERR_USE_AFTER_CLOSE` once stdin closes — so piped input, or Ctrl-D, died
  with a stack trace instead of exiting. Fixed by switching to readline's
  async-iterator interface, which ends cleanly at EOF and buffers piped lines
  while an await is in flight.
- **Every newline was a separate API turn.** A pasted outline became seven
  separate messages. Fatal for a tool whose primary input is multi-line
  outlines and prose. Fixed with an explicit `/paste` … `.` block mode rather
  than timing heuristics.
- **CWD-relative paths, in two places.** `path.resolve('data', ...)` and
  `dotenv/config` both resolve against `process.cwd()`, so running the tool
  from a manuscript folder silently created a second empty store (data) and
  found no API key (.env). Both now resolve from `import.meta.url` via
  `src/paths.ts`. The data half fails *silently*, which is the worse of the
  two — an empty story bible looks like a story bible you haven't filled in.

## The mental model (why the loop works the way it does)

The API is **stateless** — Claude has no memory between calls. Every
`messages.create` call sends the *entire* conversation transcript; the
`messages` array you maintain in code *is* the whole state of the world.
Claude can't run anything — it only replies, and when it wants something
done, it says a special line called a `tool_use` block asking your code to
run it (or, for server tools like `web_search`, Anthropic itself runs it and
hands the result back inline). Your code is the only thing with "hands" for
client tools in this system.

Both `tool_use` (from Claude) and `tool_result` (from your code, reporting
back) live in the *same two lanes* — `assistant` and `user` — because the
transcript format only has two speakers. A `tool_result` is filed under
`user` not because a human typed it, but because "user" really means
"not-Claude" in this protocol.

The loop, mechanically:
1. Send the transcript so far.
2. If `stop_reason === "pause_turn"`: a server tool (web_search) hit its
   internal round-trip cap mid-turn. Append the assistant's partial content
   and re-send **unchanged** — no synthetic "Continue" message. The API
   detects the trailing `server_tool_use` block and resumes automatically.
3. If `stop_reason === "tool_use"`: run every requested client tool (there
   may be more than one — see the bug note above), append the assistant's
   own turn verbatim, then a single new user turn containing all the
   `tool_result`s, then go back to step 1.
4. Otherwise: done — return the final text.

## `is_error` vs. `content` — a distinction that caused a real bug

`is_error` is a **bare boolean flag** — it carries no message of its own.
The actual failure description lives in `content` (typically a stringified
object like `{"error": "..."}`). Claude reads `content` either way;
`is_error` just tells it to interpret that content as a failure rather than
a normal answer. Getting this backwards (`is_error: result ? true : false`
on a truthy success object) was an early, real bug in this project's
affordability-tool era — it inverted success/failure silently because the
happy-path case was never actually exercised through the failure branch
during testing. The current dispatch logic (`typeof result === 'object' &&
result !== null && 'error' in result`) is the fix, unchanged by the pivot.

## Schema design lessons (still generalize to every new tool)

These came from real iteration on the (now-deleted) `affordability` tool,
and applied directly again when designing `storyBible` and
`learningProgress`:

- **Type must match the real value**, not what's convenient. A dollar
  amount is `number`, not `string`, even if the user's prompt phrased it as
  `"$50,000"` — Claude handles the parsing.
- **One field per distinct concept.** Don't bundle several different things
  into one string field forced through natural-language parsing that
  shouldn't have been necessary.
- **A field's description defines what value goes in it — not a business
  rule about it.** Business rules belong in the function's logic or docs,
  not smuggled into a parameter description.
- **`required` should reflect what the operation actually needs.** For
  `updateStoryBible` / `updateLearningProgress`, that's every field the
  upsert can't run without (`category`/`name`/`details`,
  `name`/`understanding`/`notes`) — nothing left optional "by default."
- **Don't let the model quietly guess safety-critical numbers.** (Carried
  over as a principle; less load-bearing for the current tools since
  neither writes numbers a hallucination could corrupt silently, but still
  the right default posture.)
- **New lesson from this pivot — descriptions can carry *behavioral*
  triggers, not just field semantics.** `getLearningProgress`'s description
  explicitly tells the model *when* to call it ("at the start of a
  structure-teaching conversation... to decide whether to remind the user
  of a concept they seem to have forgotten") rather than just describing
  what data it returns. Verified this actually works: a fresh-process test
  run opened with "Nothing tracked yet, so we're starting fresh" — the model
  proactively checked progress before teaching, unprompted.
- **New lesson — upsert-by-key beats append-only for state that should
  reflect current truth.** Both `story-bible.json` and
  `learning-progress.json` overwrite `details`/`notes`/`understanding` on a
  matching key rather than appending a history log. This keeps "what do we
  currently know" a single read, at the cost of not keeping a change
  history — acceptable for a personal tool; would need reconsideration if
  audit history ever mattered.

## TypeScript/tooling gotchas hit along the way

- **`import Anthropic from '@anthropic-ai/sdk'` (default import), not
  `import * as Anthropic`** — the latter has no construct signature, breaks
  `new Anthropic(...)`.
- **`"type": "module"` in `package.json`, plus `"module": "NodeNext"` /
  `"moduleResolution": "NodeNext"` in `tsconfig.json`** — required together
  under `verbatimModuleSyntax`, or ESM `import` syntax errors as
  incompatible with a CommonJS file.
- **Local imports need a `.js` extension even though the source file is
  `.ts`** — Node's ESM resolution under `NodeNext` requires the *emitted*
  extension in import specifiers, not the source one.
- **`dotenv/config` must be imported (for its side effect) before anything
  reads `process.env`** — installing the package alone does nothing; the
  import is what actually loads `.env` into the environment.
- **Interfaces are erased at compile time** — importing one without `import
  type { X }` (or `{ type X, ... }` inline) fails under
  `verbatimModuleSyntax`, since there's no real runtime value to import.
- **`unknown` vs `any`** — `ToolDefinition.execute` returns `unknown`
  deliberately; TypeScript refuses to let you access properties (e.g.
  `'error' in result`) until the value is narrowed (e.g. checked as a
  non-null object first). This is `unknown` doing its job, not a bug to
  suppress.
- **`exactOptionalPropertyTypes: true` + array index access
  (`noUncheckedIndexedAccess: true`)** — upsert-by-index code (finding an
  existing entry via `findIndex` then indexing back into the array) has to
  go through an explicit `existing === undefined` check before spreading
  `{ ...existing, ... }`; TypeScript won't let you treat `arr[idx]` as
  definitely-defined just because `idx !== -1`.

## `storyBible` — current spec

Two tools, `getStoryBible` and `updateStoryBible`, both `ToolDefinition`s
backed by `data/story-bible.json`.

**Entry shape:** `{ category: "character"|"place"|"fact"|"event"|"other",
name, details, createdAt, updatedAt }`.

**`getStoryBible`** — optional `category` filter, optional `search`
(case-insensitive substring over name/details). Returns `{ entries: [...] }`.

**`updateStoryBible`** — required `category`, `name`, `details`. Upserts by
`(category, name.toLowerCase())`; `details` replaces rather than appends.
Returns `{ status: "created"|"updated", entry }`.

Verified: a single run both wrote a new character entry and, in a separate
process with no shared memory, correctly read it back — confirming the file
is the actual persistence mechanism, not conversational context.

## `learningProgress` — current spec

Two tools, `getLearningProgress` and `updateLearningProgress`, backed by
`data/learning-progress.json`.

**Concept shape:** `{ name, understanding: "introduced"|"developing"|"solid",
notes, lastDiscussed, timesDiscussed }`.

**`getLearningProgress`** — optional `name` substring filter, optional
`understanding` level filter.

**`updateLearningProgress`** — required `name`, `understanding`, `notes`.
Upserts by `name.toLowerCase()`; increments `timesDiscussed`; `notes` and
`understanding` replace rather than accumulate.

Verified end-to-end: asked the agent to Socratically quiz the user on
three-act structure; on a complete exchange (user's reasoning included in
the prompt), the agent logged `understanding: "solid"` with detailed,
specific notes about *why* — not a generic "user understands this."

## `writerProfile` — current spec

`getWriterProfile` (no args) / `updateWriterProfile` (all fields optional,
merges rather than replaces), backed by `data/writer-profile.json`.

Shape: `{ genre, subgenres[], touchstoneAuthors[{name, strongAt}], goals[],
updatedAt }`.

The `strongAt` field is the important one. Touchstones are recorded with *what
they are specifically good at*, not as blanket role models — see the exemplar
rule below, which this exists to support.

## `practiceLog` — current spec

`getPracticeLog` (optional `technique` filter, optional `limit`, newest first)
/ `logPracticeSession` (append), backed by `data/practice-log.json`.

Session shape: `{ technique, mode: "outline"|"prose", exercise, attempt,
critique, exemplar?, assessment: "landed"|"improving"|"struggling", createdAt }`.

**Append-only, unlike every other store here.** The story bible and learning
tracker answer "what is currently true", so they upsert. This one answers "how
has this changed over time", which requires keeping the history. The full
attempt text is stored verbatim rather than summarized — comparing attempt one
to attempt three is the entire point.

Verified: a fresh process with no conversation memory recalled the specific
prior attempt, the specific fix, the exemplar used, and the harder variant that
had been proposed but never attempted.

## Practice modes — why outline is the default

- **`outline`** — beats, not prose. The default for macro-structure work,
  because it iterates roughly ten times faster and macro structure is the
  stated weakness. Practicing act-level shape by writing full scenes spends
  most of the effort on sentences instead.
- **`prose`** — the actual passage. For technique that only exists at the
  sentence level: dread pacing, reveal timing, the rhythm of a scare.

## Exemplar selection — the rule that matters most

**Choose the exemplar for the specific technique, never the author's overall
reputation.** This came directly from the user: a writer strong at one thing
may be weak at another, so holding one author up as a general model teaches
the wrong lesson.

Verified working. Asked who to study for *ending structure*, the agent named
Jackson (earned ambiguity) and Levin (pre-planted mechanical payoff), and
volunteered "worth naming who NOT to model for this: Stephen King — excellent
investment and voice but a widely acknowledged weak ending percentage." Asked
who to study for *building investment in ordinary people before the horror*,
it named King "without much competition" and attached the reverse caveat. Same
author, opposite verdicts, correctly split by technique.

Across practice runs the exemplars also shifted per technique rather than
defaulting to one favourite: *Paranormal Activity* for camera-as-withholding-
device, *The Turn of the Screw* for sustained ambiguity, *Hill House* for
trace evidence over depiction.

**Confidence calibration:** the agent is instructed that its knowledge of a
writer's technique tracks how much the work has been *analysed*, not how famous
the author is — and to say so when working from thin knowledge rather than
producing confident-sounding invention. This replaced an earlier blanket
avoidance of contemporary authors; the real risk was always accuracy, not
copyright. Discussing technique is ordinary criticism and requires reproducing
nothing.

## Story-structure teaching — design constraints (why it's built this way)

Two modes, both conversational — **no new tool needed for the teaching
content itself**, only for tracking progress across sessions:

- **Socratic tutor** — the agent asks questions about structure concepts
  rather than lecturing. Verified: a request to "teach three-act structure"
  produced questions about a story the *user* already knows, not a
  definition dump.
- **Case-study discussion** — drawn from the model's own general knowledge
  of well-known published/produced works, discussed conversationally.

**Deliberate constraint: never use `web_search` for case studies, and never
have the user paste in third-party text.** This was an explicit ask — the
user isn't comfortable sharing other authors' work with the tool at this
stage. Fetching and reproducing copyrighted text via search has the same
problem as pasting it in directly, so the system prompt explicitly
instructs the model to discuss known works "from what you already know,"
not by retrieving them. This is enforced by prompt instruction, not by code
— worth remembering that it's a soft guarantee, not a hard one, if it ever
matters more.

The learning-progress tracker exists specifically so the tutor can say
"last time we talked about this, X was still fuzzy" instead of starting
cold — this was an explicit requirement, not an assumption.

## Division of labor observed: tool vs. model

Verified directly in the Mira Voss / marine-biology test run: `web_search`
returned real, current facts about marine biology work; `updateStoryBible`
returned the exact stored entry. The model's final answer synthesized both
into concrete, usable fiction-writing suggestions (which real tasks would
transfer into a smuggling backstory, a "believable fall" angle, etc.) —
none of which the tools themselves produced or could produce. Same split as
observed with the old affordability tool: **the tools own exact, narrow
data (facts, stored state); the model owns synthesis and creative framing
around it.**

## Where things stand (pinned 2026-07-19)

**Code:** nothing is half-finished. Typecheck is clean, all eight verification
steps passed, and every capability described above works end to end. PR #1
(the pivot) is merged; PR #2 (conversation layer, REPL, practice loop) is open
and awaiting review.

**Local `data/` has real state now**, so a future session starts warm rather
than cold:
- `story-bible.json` — one character, Mira Voss
- `writer-profile.json` — horror / psychological
- `learning-progress.json` — three-act structure at `"developing"`
- `practice-log.json` — one "withholding a reveal" session, assessed `landed`
- `learning-progress.fabricated-backup.json` — the discarded false-pass entry,
  kept only as evidence of the verification bug described above. Safe to
  delete; it is not read by anything.

**The most useful next action is a writing one, not a coding one.** The tutor
ended the last teaching session with a question that never got answered: what
does planting the Grady story fifteen minutes into *The Shining* let the film
do later that it couldn't otherwise? It flagged that as the possible real gap —
comfortable with "the door locks" irreversibility mechanics, untested on
"information planted early changes how later information lands," which is the
stated weak spot. Answering that is worth more than the next feature.

## Open items / not yet built

- [ ] Zod (or similar) validation at the tool-execution boundary — still
      not done, still a conscious tradeoff for a single-user tool
- [ ] Multi-project support for story bible / learning progress (currently
      one flat file each; would need a `project` param mapping to
      `data/<project>-story-bible.json` etc. if the user ever works on more
      than one story concurrently)
- [ ] Evaluation harness (golden set of prompts, consistency checks across
      runs) — carried over from the pre-pivot todo, still open
- [ ] `pause_turn` handling is code-reviewed but not force-tested (forcing
      10+ sequential `web_search` calls in one turn isn't practical to
      trigger by hand for a personal tool)

## What we plan to add next

Roadmap items discussed but not yet built, in likely order:

- **A full UI.** Wanted, not scheduled. The groundwork is already in place:
  `createConversation()` is transport-agnostic, so a web backend creates one
  per session and only `src/index.ts` (the REPL) gets replaced. Two things
  that are deferrable on a CLI stop being deferrable here — **streaming**
  (a spinner in a terminal is tolerable; a frozen page is not) and
  **cross-process conversation persistence** (a browser refresh must not
  destroy the thread). Both were consciously skipped for the REPL and should
  be reconsidered as part of this, not bolted on after.
- **Structural feedback on the user's own drafts.** Distinct from
  case-study discussion of *others'* work: feed in an actual chapter/scene
  and get feedback tied to structural principles — "why this section works
  or doesn't," not "here's the theory." Now much closer than it was, since
  the practice loop already does exactly this shape for exercise attempts;
  the difference is the artifact is pre-existing work rather than a response
  to a set exercise. Should probably log to `practiceLog` with a distinct
  mode rather than inventing a third store.
- **Structured exercises/quizzes** as a more active variant of Socratic
  dialogue — deliberate drills targeting a concept sitting at
  `"developing"`. `getLearningProgress` and `getPracticeLog` already expose
  everything needed to pick the target; this is prompt work, not new tooling.
- **A lightweight review/dashboard view** over the JSON stores — even a
  script that prints "concepts still developing, sorted by times discussed"
  and "techniques with the most practice attempts" — so progress is visible
  without asking the agent conversationally every time. Would fold naturally
  into the UI above.
- **Zod validation** (see Open Items) if the untyped `execute` boundary ever
  causes a real bug, rather than proactively.
- **Evaluation harness** (see Open Items). The case for this got stronger:
  every significant bug so far (`disable_parallel_tool_use`, the readline EOF
  crash, per-line message fragmentation, both CWD path bugs) was caught by
  running the thing, and the worst defect of all — the tutor that couldn't
  hold a conversation — was caught only *after* being declared done, because
  the test impersonated the missing half. A golden set worth having: does it
  read `getLearningProgress` before teaching, does it avoid `web_search`
  during case studies, does it refuse to log `"solid"` for an unanswered
  question, does a two-turn exchange retain context.

Deliberately **not** planned: reviving the house-hunting listings/commute/
SQLite/cron work from the pre-pivot version of this doc — that direction
was abandoned, not deferred.

## Résumé mapping so far

- `agent/loop.ts` + the `ToolDefinition` pattern → "Designed the agentic
  loop and tool-registration architecture from scratch — schema and
  execution logic bundled per tool to eliminate drift between what Claude
  is told exists and what actually runs, no agent framework. Extended to
  correctly interleave a native server-side tool (Anthropic's hosted web
  search) alongside custom client-dispatched tools in the same loop."
- The `disable_parallel_tool_use` incident → "Diagnosed and fixed a real API
  contract conflict surfaced only through end-to-end testing: a
  previously-safe request parameter became invalid once a server tool with
  built-in code execution was added, which in turn required correctly
  handling multiple parallel tool calls per turn instead of an
  earlier single-call assumption — including the requirement that all
  tool_results for a turn be batched into a single message."
- `storyBible` / `learningProgress` design → "Designed two independent,
  file-backed persistence tools sharing a common storage helper, including
  upsert-by-key semantics and descriptions that encode *when* to call a
  tool, not just what it returns — verified this actually shapes model
  behavior (proactive progress-checking before teaching) rather than just
  hoping it would."
