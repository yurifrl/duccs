---
title: OpenBot — concepts worth taking for Duck Legion
date: 2026-12-06
description: What OpenBot (openbot.run, 0.84.0) actually does, field by field, and which of its ideas fit our duck design — mapped against our 7 open points, plus how it saves output (Obsidian, memory, files), how it opens files, and how it decides which agent acts.
tags: [research, openbot, agents, skills, routines, channels, routing, marketplace, notifications, rich-output, obsidian, memory, files]
---

# OpenBot — concept teardown for Duck Legion

## 0. Verdict and how to read this

OpenBot is a local-first desktop workspace for persistent AI teammates. Agents run on your computer
(or a managed server), each with a job, a folder, skills, routines and a model account you already
pay for. Humans and agents share channels. There is a marketplace with 29 agents, 41 skills and 259
apps. Source: https://openbot.run/, https://github.com/nightly-labs/openbot.

It is not a chat wrapper and not an agent framework. It is an **operating surface**: where you hire,
configure, schedule, supervise and approve a small team of agents. That is the same problem we have.

Three source tiers. Every claim below names one.

| Tier | What it is | Trust |
|---|---|---|
| **Site** | openbot.run pages: home, teams, pricing, marketplace, guides, news, changelog, compare | Marketing plus changelog. Changelog entries are close to release notes and usually accurate. |
| **Repo** | `nightly-labs/openbot`: README and `docs/` (the README calls `docs/` its documentation) | Design documents. Written by the authors, detailed, occasionally aspirational — several say "status: partly built". |
| **Bundle** | `/Applications/OpenBot.app`, static inspection only, already covered by `STACK-openbot.md` | Name-level evidence. Treat as inference. |

`STACK-openbot.md` (repo root) already covers the stack: Electron 45 + SolidJS, `cua-driver`,
Squirrel + GitHub updater, `localhost`-only CORS exception. This file does not repeat it.

Nothing here was run. No app was launched, nothing was signed into.

---

## 1. Agent

### What an agent is

One record plus one folder. The record holds identity, prompt, model, permissions and scheduling.
The folder is the workspace the agent actually works in. Source: `docs/architecture/agents.md`.

An agent is **data, not code**. The interface edits it; the tools are the host's. That split is the
single most useful structural decision OpenBot makes, and our `ARCH.md` already copies it
("a duck is data, a capability is code").

### Every field

| Group | Field | Meaning | Source |
|---|---|---|---|
| Identity | name, avatar, colour | Who it is in a room. Two separate colour settings exist: exact agent colour, and chat colour. | `docs/architecture/agents.md` §Exact agent colours, §Agent chat colours |
| Identity | title, description | Short summary shown to teammates and over the Team API. 2,000-character limit. | §Agent instruction file |
| Identity | sidebar folder, hidden, archived | Placement and visibility in the sidebar. `hidden` has a variant for apps that keep "hidden works". | §Hidden agents, §Instance transfer |
| Mind | instructions | **A file in the workspace**: `AGENTS.md`, or `CLAUDE.md` if only that exists. Not a DB column. Editable from a page that shows the Markdown with Show in Finder / Edit. | §Agent instruction file |
| Mind | profile | A prompt-driven description of the specialist. A specialist teammate "differs only by its profile, skills and memories". | §Prompt-driven agent profiles |
| Mind | reply style / voice | Present in marketplace agents as a `Voice:` line. | https://openbot.run/marketplace |
| Model | provider + account | ChatGPT, Claude, Gemini, Grok, Copilot, Muse Code, Pi, or a custom provider. The account is the paid plan, not a key. | https://openbot.run/ |
| Model | model id, reasoning effort, fast mode | Per-agent. | §Instance transfer (preferences) |
| Model | backup models | Ordered fallbacks used on a limit or failure, with a note in chat saying which one answered. | https://openbot.run/ FAQ |
| Memory | memories | Facts the agent keeps, each marked **essential** (always in context) or **searchable** (looked up). | §Instance transfer; `docs/architecture/channels-and-messaging.md` |
| Skills | skill folders | Attached per agent. See §2. | `docs/architecture/skills-and-plugins.md` |
| Schedule | routines, webhook routines | See §3. | `docs/architecture/agents.md` |
| Permissions | access: **Ask first** or **Full access** | Ask first puts each built-in tool call behind a card. Full access answers automatically. | §Agent communication policy |
| Permissions | Workspace-only | A narrower limit, not a third access mode. Blocks paths outside the workspace and Computer Use. | §Agent communication policy |
| Permissions | Computer Use on/off | MCP-backed control of the desktop. | §Agent communication policy |
| Permissions | Local scripts on/off | Loopback HTTP API a script can use to message the agent, answer its questions, change its model, start a chat. | `docs/automation.md` |
| Runtime | browser profile | The agent gets its own browser profile, so its tabs are not yours. | §Browser profile |
| Runtime | threads, chat queue, notifications | Side threads, a queue when busy, per-kind notification settings. | §Agent threads |
| Workspace | folder on disk | Its own folder, its own files. | README |

### How one is created

Four paths, and they are deliberately different:

1. **One prompt in chat.** "Create an agent with one prompt." Source: https://openbot.run/ FAQ.
2. **Ask an agent to make one.** `openbot.create_agent` creates a persistent agent from a
   conversation. Source: `docs/architecture/agents.md` §Prompt-driven agent profiles.
3. **Install from the marketplace.** 29 agents, each a prompt plus skill references. Source:
   https://openbot.run/marketplace.
4. **Import.** An export/import file, or a template link. Source: §Agent import, §Instance transfer,
   §Agent templates.

### How one is edited

By talking to it. There is no dedicated prompt editor. `docs/architecture/agents.md` says profiles
are "created and edited by asking an agent in the normal desktop or mobile conversation". The one
structured editor is the Instructions page, which edits `AGENTS.md`.

### Instructions as a file, with change tracking

This is worth stealing outright.

- The agent's standing rules live in `AGENTS.md` at the workspace root.
- An edit carries the text it started from. If the agent changed the file since, the save is
  refused and the editor keeps your text; a second Save overwrites the agent's version.
- The file is read at the first turn and again at the end. If it changed, the turn ends with a
  system line **"Updated its instructions"**, with Undo.
- A save in the editor moves the baseline, so your own edit does not show up as the agent's.
- The text is redacted, and a `</agent_instructions>` tag inside it is escaped.

Source: `docs/architecture/agents.md` §Agent instruction file.

Reason it matters: it makes the prompt a versioned artifact the user can diff, undo, and see the
agent mutate. Our `ARCH.md` stores ducks as versioned documents but leaves the prompt surface as an
open point.

### Roles

There are no per-agent roles. A "specialist" is the same object with a different profile, skills and
memories. Role lives in the **channel** (lead) and in the **prompt** (`You are X. Your one job: …`).
Source: `docs/architecture/agents.md`, https://openbot.run/marketplace.

### Agent templates and publishing

A published agent is a **link-only copy**, not a marketplace listing:

- Carries name, title, instructions, avatar, routines, marketplace skills as references to approved
  versions, and local skills as their `SKILL.md` text.
- **No workspace files and no memories.**
- Publish refuses when a text field looks like a secret.
- One row per account + agent, so re-publishing updates the same link. Unpublish clears the content
  but keeps the row, so the link comes back.
- Max 5 published agents per account.
- "There is no review and no marketplace listing."

Source: `docs/architecture/agents.md` §Agent templates.

---

## 2. Skills

### What a skill is

A folder with a `SKILL.md`, following the [Agent Skills specification](https://agentskills.io/specification).
Frontmatter has `name` (must equal the folder name) and `description`. The folder may hold reference
notes, scripts, kits and assets. Source: `docs/architecture/skills-and-plugins.md`.

So a skill is **both** things our open point #3 asks about: a one-line description for the catalog,
and a real folder with executable material. The catalog shows the description; the agent reads the
folder.

### How a skill is attached and used

- Attached **per agent** (a skill folder inside the agent's workspace).
- Using a skill means reading its files, writing a build script, running it, and getting output back.
  That is why the agent needs a real shell, not just a tool list.
- Skills sit next to MCP server configuration; both are part of "what this agent can reach".
- There is no creation step for skills in the UI. Source: §Agent communication policy.

### How skills are installed and shared

- **Marketplace Skills tab**: 41 curated skills, each "by OpenBot", with a version and an Add button.
  Source: https://openbot.run/marketplace/skills.
- Install pins a **commit**. An update is a new pinned commit; the app shows it as available and
  **never applies it silently**. If the new version needs more than the old one (say, network), it
  says so before you accept. Source: `docs/architecture/skills-and-plugins.md`.
- Deep links: `openbot://plugins/<slug>` and `openbot.run/plugins/<slug>` open the listing and
  **install nothing**. The browser client "never joins or installs without a press". Source:
  `docs/plugin-distribution.md`.
- Publishing a skill to the catalog requires admin credentials and explicit flags. Source: README
  (`marketplace:publish:production`), `docs/plugin-distribution.md`.

### Apps are a third, separate thing

259 apps in the Apps tab, with versions and categories. They are MCP servers and connectors (Figma,
Notion, Linear, Atlassian, Trello, memory providers such as Mem0, Honcho, Hindsight). An app is
**host-wide**, not per agent: "a new `http` app shows on every host". Source:
`docs/architecture/skills-and-plugins.md`, https://openbot.run/marketplace/apps.

That gives a clean three-tier vocabulary we can borrow:

| Tier | Unit | Scope | Who authors it |
|---|---|---|---|
| Agent | a prompt + references | install per app, usable anywhere | user or catalog |
| Skill | a folder with `SKILL.md` | attached per agent | user or catalog |
| App | an MCP server / connector | whole host | catalog |

---

## 3. Routines, schedules, triggers

Three separate mechanisms. They are not one "automation" feature.

### 3.1 Routines

A routine is a saved instruction plus a trigger, owned by an agent or a channel.

| Part | Options | Source |
|---|---|---|
| Interval | minutes / hours / days, **minimum 3 minutes** | `packages/contracts/src/ipc-routines.ts` |
| Day selection | every day, days of week, days of month | same |
| Limits | per-routine run limit, missed-run handling | `docs/architecture/agents.md` |
| Quiet mode | a run whose answer is only `[[no-update]]` (or `[SILENT]`) sends no notification | §Quiet routine runs |
| Failure | a failed run is recorded and surfaces as needing attention | §Failed routine runs |
| Thread | a run gets its own thread, or falls back to the agent's own chat when the agent has too many open threads (host default 4) | §Routine sessions |
| Session | a routine run does **not** resume a provider session | §Routine sessions |
| Calendar | routines are served as an iCalendar feed on a loopback URL, for the Routines settings page | §Routine calendar feed |
| Flows | a routine can be a sequence of steps rather than one instruction | §Routine flows |

### 3.2 Webhook routines

- Trigger: an external service POSTs a **signed** request to the routine's URL. Signature is
  verified **before** the body is decoded.
- Optional event type and JSON Pointer filters on the body.
- Deduplicated by delivery ID. Receipts kept 7 days, max 1,000 per routine, 512 KiB body.
- Max 64 webhook routines per host.
- Only host administrators can create them. Secrets live in OS secret storage, never in logs.
- The relay that fronts the URL does not hold the secret.

Source: `docs/webhooks.md`.

### 3.3 Workflows

A **second** orchestration model: a graph drawn on a canvas on the Workflows page. Nodes name agents,
models, conditions, approvals and outputs. The host walks the graph one pass at a time; a node reruns
when a node before it has a newer step. It is not part of any one agent. Source:
`docs/architecture/agents.md` §Workflows.

### What starts an agent's work — the complete list

| Trigger | Detail |
|---|---|
| A person writes in the agent's chat | always available |
| A person `@mention`s the agent in a channel | channel membership decides who can receive work |
| Another agent delegates | `channel_assign` |
| A routine fires | schedule or webhook |
| A local script calls the automation API | loopback HTTP, opt-in per agent, `docs/automation.md` |
| A joined server / mobile client sends a message | Team API |

**There is no file-change trigger.** Nothing in the docs, the site, or the changelog starts an agent
because a file on disk changed. That is our core trigger and OpenBot has no model for it.

---

## 4. Teams and channels

### The model

A channel is: **one host, a purpose, participating agents, one selected lead, and linked agent
conversations**. Source: `docs/architecture/channels-and-messaging.md` §Shared channel chats.

Two separations that matter:

- **Membership selects who can receive work. It does not restrict human access.** Every
  authenticated person on the host can read the channel. Agent membership is a work-routing list.
- **The lead is a person or agent role in the channel**, not a hierarchy. Removing the lead clears
  the lead.

### How one agent calls another

Tools, with an explicit refusal protocol:

| Tool | Purpose |
|---|---|
| `channel_assign` | hand a task to a member |
| `channel_reply` | answer a task's question |
| `channel_result` | close a task with a result |
| `channel_transfer` | move a task to another member |
| `channel_cancel` | cancel |
| channel memory tools | read/write channel-scoped memory |

Semantics worth copying:

- Every call returns `accepted: true|false` **with a reason**. Refusals include: reply after the
  caller already posted a result, reply in a run that ended, reply to a person's message, reply to a
  streaming message, reply to a member that takes no work, over the limit.
- A **failed reply task lets the caller continue** (`settled`) — "a short question must not hold the
  request until a person acts". Escalation is not a deadlock.
- One message to two members **shares one limit**.
- A refusal is a failed tool call, so the caller sees it as an error it can react to.

Source: `docs/architecture/channels-and-messaging.md`.

### How a channel keeps context

The most interesting machinery in the product. A turn's model packet is assembled from:

| Block | Content | Rule |
|---|---|---|
| Recent messages | the last messages, oldest still streaming | a summary waits while the oldest recent message still streams |
| Summary | a rolling summary of older messages | **reference only** |
| Task facts | the task's metadata | no instruction, no expected result — the assignment block gives those |
| Assignment | the actual ask | the request messages are always in "Referenced" |
| Omitted notice | a line saying older messages were left out and how to read them | the transcript never silently drops history |

Source: `docs/architecture/channels-and-messaging.md` §How a channel keeps context.

### Memory scopes

- Agent memories: essential or searchable.
- Channel memories: separate, shared by the channel's members.
- Agent memories are **not** copied into a published template.

Source: `docs/architecture/agents.md`, `docs/architecture/channels-and-messaging.md`.

### Threads

- Every task can get a **side thread**, so a long job does not flood the channel.
- Routine runs get their own thread, subject to the agent's open-thread limit (host default 4).
- Thread notifications are a separate switch.
- A channel message shows plan cards and `ask_ui` questions the same way an agent chat does, but has
  no reactions.

Source: §Agent threads, §Routine sessions, §Side thread notifications.

### Permission inheritance across delegation

A new agent gets **the access and Computer Use limits of the agent that creates it**, so a
Workspace-only agent cannot escape its sandbox by spawning a teammate. Agents can **narrow** their
own and their children's permissions, never widen. Only a person moves an agent between Ask first and
Full access. Source: `docs/architecture/agents.md` §Agent communication policy.

### Multiplayer and remote

- Several humans can be in one channel; each authenticated person sees it.
- A host can be joined by desktops and the web client; capabilities are negotiated per protocol
  version (`channel-attention-v1`, `workflows-v1`, `ui-blocks-v1`), so an older client degrades
  instead of breaking.
- Mobile: iPhone Live Activity and Android Live Updates show a running turn; a question can be
  answered from the Dynamic Island.

Source: `docs/architecture/channels-and-messaging.md`, `docs/architecture/servers.md` (referenced).

---

## 5. Who decides which agent acts

Both, in a fixed order, and the order is the part worth copying.

OpenBot never broadcasts a request to every agent, and it never leaves the choice entirely to each
agent. It runs a ladder: a deterministic rule when the message already names its owner, one model
call when it does not, and declared graphs for standing multi-agent sequences.

Repo evidence only in this section: `docs/architecture/channels-and-messaging.md` (routing, channel
tools), `docs/architecture/agents.md` (delegation, routine flows, workflows), and changelog entries
where named.

### 5.1 The ladder

| Step | Rule | Model |
|---|---|---|
| 0 | A direct chat or an agent thread goes to that agent. Nothing else is considered. | none |
| 1 | A channel message that opens with `@A @B`, with typed `@Name`s, or with `@everyone` goes to exactly those members. | none |
| 2 | A recipient field, a reply attached to a task, a reply to a member message that has no task, a clear follow-up to the sole open task, or a channel with exactly one available member. | none |
| 3 | Everything else: the **lead** takes a routing turn in a separate session with **no work tools**, given the channel summary and the result schema instead of the transcript. | lead's provider, model, reasoning |
| 4 | A request that needs step 3 in a channel with no lead stops with `channelLeadRequired`. | none |
| 5 | An agent routine never routes. Its run belongs to its agent and lands in that agent's chat, or in its routine thread. | none |

`ChannelService` selects the owners, and the code reads as that list. The routing model returns
member ids, an existing task, or idle. It cannot return a question: an early build let it ask the
person, and that outcome was removed (#4401). A model that still returns one routes to the lead.

A channel routine's run is work in its channel, and its text is read for a leading mention the same
way a person's message is.

### 5.2 What the router chooses

| Situation | Selection |
|---|---|
| The request touches one member's role or area | that member |
| It touches several | each of them whose area it touches, and only those |
| It tells one member to collect parts from others and combine them | that member only; it hands out the parts |
| A greeting, a question about the channel, or an unclear request | the lead only; the lead may ask the person in its reply |
| A request in no member's area | the lead only |
| A request for opinions on shared work | each member whose area gives a different view |
| A request to the whole group | every member that can take work |

A message that names a member that can take work is never idle: routing that returns idle gives it
to the named member. Invalid or stale routing cannot broadcast a request.

Each selected owner, or an existing task that was selected, adds one channel message from the lead,
so the person sees the selection and can correct it. A deterministic selection adds no message, and
a lead that selects only itself adds none, because its own reply shows who answers. A routing answer
that does not decode goes to the lead, as an unclear request does.

### 5.3 How pile-ons are prevented

| Mechanism | Effect |
|---|---|
| The address must lead (`leadingAddress`) | A name that appears mid-sentence can keep a message from being idle, but it cannot select members. No accidental fan-out. |
| Each selected member gets its own root task; the packet names the peers but carries none of their replies | No opinion cascade. Peers see each other only after the person follows up, and only after a member wrote its own complete answer. |
| `channel_assign` and `channel_transfer` refuse a member that already answers the same request in its own root task (#11082) | Nobody is asked twice for the same thing. |
| `channel_reply` allows `CHANNEL_REPLY_LIMIT` (2) replies per request, counted from the reply tasks of each root | A two-member argument cannot become a thread of agents. |
| A reply turn cannot delegate or reply; the tool is refused | Replies terminate. |
| Eight automatic assignments per root request, two active assignments per channel (`CHANNEL_PARALLEL_LIMIT`) | Bounded fan-out, twice: per request and per channel. |
| One execution thread per channel-agent pair; a turn per agent at a time, from the per-agent drain scheduler (host task limit, default 4) | One agent cannot answer two channel requests at once. A provider with `concurrentTurns: false` runs strictly one turn. |
| Deliveries that need no answer carry `expectsReply: false`; a turn that ends with no answer fails as `empty_answer` instead of posting filler | No acknowledgement loops. The developer instructions say it plainly: acknowledgements must not become loops. |
| `interrupt_agent` refuses the caller itself, a channel turn, and any turn another delivery started | An agent cannot stop the user's work, a routine's work, or another agent's work. |
| A parent waits for each child it delegated, so a cancel ends the chain | Delegation cannot outlive its root. |

### 5.4 Delegation outside routing

- An agent delegates after its own tools fail, or when the task is outside its profile. It calls
  `openbot.list_agents` and matches the work against each agent's name, title and description.
  Inside a channel task it may delegate only to a channel member.
- A specialist teammate is created only after the user agrees.
- A blocked reply carries `Status`, `Result`, `Evidence` and `Unblock`. The requester does not
  repeat that work and does not send the same request again. It never sends a task back to the
  teammate that gave it.
- A request fanned out to two or more teammates yields one merged answer turn when the last copy
  ends, and the prompt names the copies that ended with no answer.
- `send_to_channel` lets an agent post a complete brief into a channel from its own chat. The
  message is authored `agent:<id>` and the assignment opens with "Request from OpenBot teammate",
  so the member does not read it as the person's words. Results return as a mailbox message with
  `replyToMessageId` and `expectsReply: false`.

### 5.5 Orchestration that is declared, not decided

| Mechanism | Shape |
|---|---|
| **Routine flows** | The answer of one routine is handed to other agents. An agent with several inputs waits for all of them and gets one message. An agent whose inputs all failed is skipped, so a failure never leaves a flow waiting. Sweeps run one at a time and resume at startup. Agents change flows with tools. |
| **Workflows** | A graph the user draws on the Workflows page. It names several agents, models, conditions, approvals and outputs, and it belongs to the host, not to one agent. A pass runs each node whose inputs are in place, and a node runs again when an upstream step is newer. |
| **Slack** | The connect dialog adds one **Slack Orchestrator** agent. It receives each new conversation, asks its teammates, and posts the answer. |

### 5.6 What this suggests for a file change

A file change is not a message. It has no recipient, no text and no mention, so steps 0-2 do not
apply and the transferable part is step 3 plus the caps.

| Our rule | Taken from |
|---|---|
| Deterministic first: a duck's declared area (globs) is the "area match". Exactly one match wakes that duck and no router runs. | step 2 |
| The router handles only the residue: one decider duck per room, given the change summary and the duck list (name, title, description), returning duck ids. No tools, no question, no broadcast on invalid output. | step 3, §5.2 |
| An explicit `@duck` in a note always wins and never idles. | step 1 |
| Each woken duck gets its own copy of the change and sees no other duck's reaction until the person writes again. | §5.3, separate root tasks |
| Caps: one reaction turn per duck per change, a ceiling per change, and a second wave only on a person's message. | §5.3 |
| When the router picked, post one line naming the ducks it woke, so the person can correct it. Post nothing when the match was deterministic. | §5.2 |
| A standing chain (explainer hands to reviewer) is a graph edge, not a router decision. | §5.5 |

Recommendation: neither pure orchestration nor pure choreography. Subscriptions decide the common
case, one decider duck decides the ambiguous case, and declared chains cover the standing cases.
A room with ambiguous changes and no decider duck should refuse to react, the way OpenBot refuses a
request that needs routing in a channel with no lead, rather than wake every duck.

What does not transfer: OpenBot has no subscription model, watches no disk, and has no
cross-agent de-duplication beyond the #11082 refusal. Those three are ours to design.


### 5.7 How turns run: lanes, limits, idle processes

Read 2026-12-15 from `openbot-hub/openbot`: `docs/architecture/channels-and-messaging.md`,
`docs/architecture/agents.md` §Agent threads, `docs/architecture/providers.md` §Idle provider
sessions, `src/backend/channel-service.ts`, `src/backend/agent/drain-scheduler.ts`.

| Topic | How |
|---|---|
| Process model | One host process. An agent is a record and a mailbox, not a process. `MailboxStore` stores each delivery first; `DrainScheduler` starts turns from it. |
| Lanes | Per agent: its own chat, one lane per channel (`channelLane(channelId)`), one per side thread. A lane runs one turn at a time; lanes run beside each other, so an agent answers its own chat while it works in a channel (#4761). |
| Per channel | 2 active assignments at once (`CHANNEL_PARALLEL_LIMIT`); a task over it waits and the channel shows `channel-full` with the agents that hold the places. |
| Per agent | Channel turns in at most `agentTaskLimit` channels at once (default 4, minus its running side threads, at least 1). A provider with `concurrentTurns: false` runs one turn at a time for everything. |
| Per host | `TurnSlots`: no limit on a desktop computer; 2, 8 or 16 on a server by memory. |
| Processes | Only the agent CLIs. Claude closes the `claude` process of an idle thread; Codex releases a session 5 minutes after its last turn; other CLIs stop after 10 minutes (Codex app server after 30). The session identity is kept and resumed on the next turn. |
| Waking a stopped CLI | The message is stored at once (`ProviderRuntime.wakesAfterIdleStop`) and the drain starts the CLI, so the chat shows the agent working during the start. |

We copied the per-channel limit as `MAX_PARALLEL_TURNS_PER_ROOM` (2). Our lane is the conversation
per duck per channel, which the turn queue already ran one turn at a time.

---

## 6. Marketplace and library

| Tab | Count | Unit | Detail |
|---|---|---|---|
| Agents | 29 | prompt + skill references | "by OpenBot", one job each |
| Skills | 41 | folder with `SKILL.md` | versioned, Add button, pinned commit |
| Apps | 259 | MCP server / connector | versioned (v1.0.0, v1.1.0), category, vendor |

Categories on all three tabs: All, Productivity, Documents, Design, Research, Data & Analytics,
Automation, Coding, Other. Source: https://openbot.run/marketplace.

### The agent prompt template

Every catalog agent uses the same six sections. This is a genuine contribution and cheap to copy:

```
You are <Name>. Your one job: <one sentence, with the shape of the output>.
Inputs: <where the facts come from; what to do when they are missing>
How you work: use the <Skill> skill. <the method, step by step, with rules>
Output: <the exact artifact, with its heading and status line>
Never: <the boundary; name the peer agent that owns the adjacent job; say so and stop>
Voice: <three adjectives and a constraint>
```

Source: https://openbot.run/marketplace (all 29 entries follow it).

Two things in it are sharper than a plain prompt: the **`Never:`** block names the sibling agent that
owns the adjacent job (so agents self-route instead of duplicating), and the **`Output:`** block
fixes the artifact's heading and status line (so a human can tell a draft from an approval).

### Trust and verification

- **No verified tier was found.** No badge, filter, or review process is documented on the site or in
  the repo. Agent templates explicitly say "there is no review and no marketplace listing".
- Catalog entries are attributed ("by OpenBot", vendor name for apps).
- Apps are versioned; skills are pinned to a commit.
- The plugin catalog decoder **drops an entry it cannot read** (for example an unknown sign-in kind),
  so a bad entry cannot crash an old client — but a new entry that needs new client code still needs
  a release. Source: `docs/architecture/skills-and-plugins.md`.

### Install from a link

| Link | Opens | Installs |
|---|---|---|
| `openbot.run/plugins/<slug>` | the app's page in the Apps tab | nothing |
| `openbot.run/agents/<id>` | a public card page with an OG image, tinted by the avatar colour | nothing |
| `openbot://plugins/<slug>`, `openbot://agents/<id>` | the same listing inside the app | nothing |
| `/app?agent=<id>`, `/app?plugin=<slug>` | the browser client's preview | nothing |

Every one of them requires a press. The browser client removes the query fields after reading them.
Source: `docs/architecture/agents.md` §Agent templates, `docs/plugin-distribution.md`.

### Publishing

- Agents: Publish button in the chat header → snapshot → one row per account+agent. Refuses
  secret-looking fields. 5 per account. No listing.
- Skills and apps: catalog is built from a source tree, then published with admin credentials and
  explicit flags. Not a user-facing flow.
- Private vs public: templates are link-only (unlisted but public); the catalog is public.

Source: §Agent templates, `docs/plugin-distribution.md`, README.

---

## 7. Notifications, unread, approvals, closed window

### Notification settings

Settings > Notifications is per-kind, not one switch. Kinds include questions, approvals, sign-in
requests, browser takeovers, turn completions and thread completions. 0.84.0 redesigned the page and
**requires every joined server to be updated** before the new settings apply to it — an older server
keeps the old behaviour. Source: https://openbot.run/changelog (0.84.0, Dec 4 2026).

### Unread and attention

- A channel has unread state; a channel summary names the member threads that have unread messages.
- With `channel-attention-v1`, the host puts the channel name in the **title** of a prompt, an
  approval or a notification, so a notification is attributable without opening it.
- A streaming message is not counted as unread in the model packet.
- The instructions file's change line is **excluded from unread counts**.

Source: `docs/architecture/channels-and-messaging.md`, `docs/architecture/agents.md` §Agent
instruction file.

### Approvals

- Ask first: each built-in tool call raises a card in chat with the arguments and an allow/deny.
- Full access: answered automatically.
- Some approvals are **owner-only** even under Full access — for example an agent changing its own
  MCP servers, or a question that only the owner can answer.
- A pending question or approval is a **parked tool call**. It survives a restart, has an expiry, and
  can be skipped.
- A local script can read pending questions and approvals and submit responses — that is how a Slack
  bridge or a build report would answer one.
- An automatic app update **waits for a pending card**, for up to 24 hours, instead of restarting
  under it.

Source: `docs/architecture/agents.md`, `docs/automation.md`, https://openbot.run/changelog.

### Closed window

| State | What happens | Source |
|---|---|---|
| Window closed / minimised | Agents keep running; the app lives in the menu bar / tray and shows replies there | https://openbot.run/ FAQ, changelog |
| App quit | Work stops. Nothing in the docs says agents run without the app or a server. | `docs/architecture/agents.md` (not confirmed as a hard rule) |
| Long background job | A build or watcher an agent started keeps running after the agent's command ends | changelog |
| Terminal pane closed | The shell keeps running | changelog |
| Hosted server | Sleeps when idle; the next message that addresses it wakes it; installs a new release when idle and unused for 5 minutes | changelog, `docs/architecture/servers.md` |
| Phone | Live Activity / Live Updates show the running turn; question cards are answerable there | `docs/architecture/channels-and-messaging.md` |

The product promise is "your work stays on your computer" and "agents run on the machine that stays
on". Source: https://openbot.run/news/your-work-stays-on-your-computer.

---

## 8. Rich output

Everything that is not plain text, and where it comes from.

| Surface | What it is | Source |
|---|---|---|
| Markdown | headings, lists, tables, inline code | chat |
| Code blocks | syntax highlighted; an `html` block **renders as a page** | changelog |
| Mermaid | diagrams render in chat; a tall one fades at the bottom edge and shows a scroll arrow | changelog |
| `html_render` | the agent produces a page; the host stores it as a generated `text/html` attachment and shows it **above** the reply | `docs/architecture/agents.md` |
| `html_preview` | renders the page in a hidden window and returns a PNG, the page height, and console lines — so the agent can check its own work | `docs/architecture/agents.md` |
| `ask_ui` | a declarative question block: fields (text, choice, secret), actions, confirm; answers from owner/admin/member; skip and expiry; a secret form value is **never stored** | `packages/contracts/src/ui-blocks.ts` |
| Plan card (`acknowledge_request`) | the agent states its plan and asks for acknowledgement before working | `docs/architecture/channels-and-messaging.md` |
| Attachments | images, files; thumbnails cached by the same query key as the message so a file is not fetched twice | `docs/architecture/channels-and-messaging.md` |
| Diff / draft editing | a message draft can be edited, files removed or added before sending | same |
| Side panels | Terminal (real shell in the agent's folder), Browser (tabs, one queue per task thread), Remote desktop | changelog, `docs/architecture/agents.md` |
| Workflow canvas | the graph editor on the Workflows page | `docs/architecture/agents.md` |
| Widgets | iPhone Live Activity / Dynamic Island; Android Live Updates | `docs/architecture/channels-and-messaging.md` |

### What is missing from that list

- No canvas object that lives in a message and can be **edited later by id**. `html_render` produces
  an attachment — a new message each time, not a surface with a stable handle and a version.
- No interactive element that calls back into the tool layer. `ask_ui` collects answers; it does not
  dispatch arbitrary actions from a rendered element.
- No generic "render this JSON with a component library" renderer.

That gap is exactly where our `Surface` contract and three-renderer design sit. OpenBot validates the
demand for rich output but does not have the thing we are building.

---

## 9. Settings

| Setting | Detail | Source |
|---|---|---|
| Providers | One account per provider, chosen per agent. Sign in with the plan you already pay for (ChatGPT, Claude, Gemini, Grok, Copilot, Muse, Pi). | https://openbot.run/ |
| API-key providers | Key + model, or a custom **OpenAI-compatible base URL**, with a key if the server needs one | https://openbot.run/providers/local-models |
| Local models | Ollama and LM Studio documented as first-class | https://openbot.run/providers/local-models |
| Other CLIs | An ACP registry: Claude Code, Codex, Cursor, OpenCode, Antigravity, Grok | README, `docs/architecture/agents.md` |
| Fallback | Backup models per agent, used on limit or failure, with a note saying which answered | https://openbot.run/ FAQ |
| Per-agent | access, Computer Use, local scripts, notifications, fast mode, reasoning effort, browser profile | `docs/architecture/agents.md` §Instance transfer |
| Secrets | OS secret storage; secrets redacted from logs, errors and activity | `docs/webhooks.md` |
| Servers | Self-hosted server, joined desktop, web client, multi-tenant hosting; capability negotiation per protocol version | README, `docs/self-hosted-server.md`, `docs/multi-tenant-hosting.md` |
| Updates | Auto-update via GitHub; hosted servers update when idle | changelog |

---

## 10. Obsidian and saving for later

All repo evidence and changelog. No bundle evidence in this section; the single inference is marked.

### 10.1 What the integration is

It is not app code. It is one catalog entry that installs a third-party MCP server. No file in the
tree mentions Obsidian outside that entry.

| Field | Value |
|---|---|
| Listing | Apps › Productivity › **Obsidian v1.1.0**, "Notes in your vault" |
| Server | `stdio` → `npx -y obsidian-mcp-server@3.7.2` |
| Endpoint | `OBSIDIAN_BASE_URL=https://127.0.0.1:27124` |
| Auth | kind `key` → env `OBSIDIAN_API_KEY` |
| Stated capability | "search, read and write the notes in your vault" |
| Bundled skills | none |

Source: `resources/plugin-catalog/obsidian/1.1.0.json` (same content as
`marketplace/plugin-catalog/plugins/obsidian/plugin.json`).

### 10.2 Setup

1. In Obsidian, install the **Local REST API** community plugin. Its default settings now work; only an
   older install may still need "Enable non-encrypted (HTTP) server" turned on.
2. Add Obsidian in Marketplace › Apps.
3. Paste the key from Obsidian's Settings › Local REST API into the connect dialog.
4. Keep Obsidian open while agents use it. The server talks to the running app over loopback.

The key is stored in OpenBot's secret Vault. Rotating it means pressing "Change key" on the app page;
an agent that "fixes" the key itself is ignored and must tell you to press it.
Source: https://openbot.run/changelog.

### 10.3 What gets written, where, in what format

OpenBot passes a base URL and a key. It passes **no folder, filename, template or format**. The agent
chooses them per call, through the MCP server. Notes are the vault's own Markdown files, created or
edited through the Local REST API. [INFERENCE: Markdown is Obsidian's storage format; that server's
tool names and defaults are its own, not OpenBot's.]

The entry ships three suggested prompts, which are the de-facto convention:

| Prompt | Shape |
|---|---|
| "What do my notes say about the decisions on this project?" | recall by search |
| "Save this decision as a new note in my vault." | create a note |
| "Add a summary of today's work to my Work log note." | append to a named note |

They are prompts on the connect card. There is no Save button, no destination picker, no template UI.

### 10.4 Does it read?

Yes. Search and read are the same integration, and the catalog frames the vault as "their memory",
not as a write-only sink.

### 10.5 Who triggers a write

| Trigger | Detail |
|---|---|
| The agent, mid-turn | A normal tool call. No end-of-turn save pass, no "always save" policy. |
| The user, by asking | "save this to my vault"; the suggested prompts exist to teach exactly that. |
| Approval | Follows the agent's access mode: Ask first raises a card, Full access does not. |

Nothing else triggers it: no menu item, no shortcut, no per-channel setting.

### 10.6 Three limits worth knowing

- **A vault note is not a file link.** An early build made an agent's note path a chat file link; it
  opened nothing ("Nothing exists at … in the agent workspace"), and the fix was to stop linking it.
  The vault is reachable only through MCP tools.
- **The vault is outside the workspace**, so workspace path rules and the read-only preview do not
  apply to it. An agent cannot browse it with a shell.
- **It depends on a third-party runtime**: `npx`, a downloaded runtime, and Obsidian left running.

### 10.7 Every other way output is kept

| Store | What it holds | Written by | Notes |
|---|---|---|---|
| Agent memories | short facts: `origin` automatic/manual, source turn, optional `site` | agent tools `remember`, `forget_memory`, `search_memories`, `list_memories`, `set_memory_inclusion` | staged per turn, committed only if the turn completes; cap 128/256/512, default 256 |
| Memory review | the pass that decides what to remember, and may propose a skill | the host, every 0/10/20/40 turns (default 20) | results appear in chat as a system item: saved / updated / forgotten / notChanged |
| Essential vs searchable | user picks inclusion; essential entries injected as `<agent_memories count="N">` JSON | user, or agent until the user touches an entry | hard budget 8192 bytes; after a user edit the agent's write is refused |
| Channel memories | facts shared across a channel | channel tools | same shape, shared scope |
| Skills | a folder on disk | the review pass, via a second step | the durable form of "how we did it last time" |
| Workspace + Shared folder | files the agent made; Shared is host-wide and readable by every member | the agent's shell | a reply that names an output file gets it attached (≤ 25 MB, listed types) |
| Generated attachments | `html_render` pages as `text/html` attachments, screenshots, downloads | the host | one attachment per reply |
| Instance transfer | ZIP: agents with memories, skills and settings; channels with messages, memories and routines; server preferences | the user, from settings or the web client | sent in parts, so > 100 MB works |
| Agent template link | a published snapshot of one agent | the user, Publish in the chat header | refuses secret-looking fields, 5 per account, no review, no listing, carries no memories or files |
| Conversation as Markdown | — | — | not an affordance anywhere in the tree; the transfer ZIP is the export |

### 10.8 Opening and editing files from the interface

| Action | Where | Detail |
|---|---|---|
| Open a file link | side-panel **File tab** | must resolve inside the agent's workspace, the folders added to it, or anywhere under Full access; a relative link resolves from the linking file |
| Preview | same tab | rendered Markdown with a source toggle and wrapped lines; HTML page with scripts gated; image; PDF; audio/video; spreadsheet; Word; syntax-highlighted text with copy |
| To the OS | preview toolbar | Open externally / Show in Finder; Download file |
| Edit | — | preview is **read-only**. No code editor and no diff viewer exist in the tree |
| Editable surfaces that do exist | instructions page, memories editor, message drafts, agent and channel settings | an `AGENTS.md` edit emits a system line ("Updated its instructions"), carries Undo, and refuses a stale save by content hash |
| Files pane | channel and chat panel | the files of the messages in that conversation, not a workspace tree; a per-thread recent-file list feeds it |
| Work log | inside the message | commands with exit codes and output tails, changed paths, searches; diffs stay with the provider |

Sources: `docs/architecture/side-panel.md`, `src/main/file-preview.ts`,
`src/renderer/src/features/conversation/FilePreviewPanel.tsx`,
`docs/architecture/agents.md`, changelog.

### 10.9 What we could borrow

| # | Concept | Why it fits the explainer duck |
|---|---|---|
| 1 | **One `save` capability with swappable sinks**: a page under `/work`, an Obsidian note, a file the user names | The duck consolidates; the destination is a parameter, not a second feature. Keeps integrations out of the prompt. |
| 2 | **An integration is data, not code**: catalog entry = slug, version, command, env, auth fields, prepared prompts | We can add an Obsidian adapter without a release, in the same shape as a skill folder. |
| 3 | **Prepared prompts on the connect card** | Teaches "save this as a note" and "what did we decide about X" with no docs. |
| 4 | **Save receipt in the room**: one system line per write, Undo, stale save refused by hash | Lifted from the instructions-file pattern. Makes a duck's writes reviewable at a glance, which is the whole point of consolidation. |
| 5 | **Graded memory**: essential (in-context, budgeted) vs searchable, periodic reviewer pass, a user pin wins | For us it is the duck's index of pages it already wrote: searchable, not always in context. |
| 6 | **Auto-attach what the reply names** | The duck writes `/work/pages/x.html` and names it; the room shows it rendered, no extra step. |
| 7 | **Read-only preview plus open-external and download** | A cheap way to satisfy "our interface opens files" without owning an editor. Edit only the prompt and instruction surfaces we control. |
| 8 | **Remote-content gate on rendered pages, off by default** | Our pages are agent-generated HTML; that should be the default posture. |

### 10.10 What not to copy

- **`npx` + a third-party server + "keep the other app open."** Three failure modes for one feature.
  If a vault target matters, own a small adapter or write the files yourself.
- **Vault as memory.** It conflates the user's notes with our store, and nobody can tell what the
  agent counts as knowledge.
- **Writes with no receipt.** Memory changes get a system line; vault writes get nothing in the room.

---

## 11. Our 7 open points, mapped

From `.agents/plans/duck-inbox/PLAN.md` §Open points.

| # | Our open point | What OpenBot does | Does it answer it? | What we should do |
|---|---|---|---|---|
| 1 | Where the unseel skill installs from — the linked page is a website, no repo or install path | A skill is a folder with `SKILL.md`. Marketplace installs pin a commit. Skills attach **per agent**, into the agent's workspace. | **Partly.** Answers the shape and the scope, not unseel's specific source. | Adopt folder + `SKILL.md` + pinned commit. Install per duck. For unseel, treat it as a folder we author, not something we can fetch. |
| 2 | How prompt writing and iteration works in the interface | There is no prompt editor. Profiles are created and edited by asking an agent. The one structured editor is the `AGENTS.md` page, with change detection and Undo. `ARCH.md` §6.6 says the same thing: "not designed yet". | **No.** OpenBot dodges it. | Duck sheet with a prompt field, stored as a versioned document, plus a file-backed instructions surface with change lines and Undo. That is the piece OpenBot has and we do not. |
| 3 | What a skill is: one-line instruction, a folder with scripts and kits, or both | **Both.** The catalog shows the description; the agent reads the folder and runs its scripts. | **Yes.** | Both. `SKILL.md` frontmatter is the catalog surface; the folder is the capability. |
| 4 | What a capability is: a tab the duck may create and edit, or a full harness | No user-defined capabilities. Tools are host-owned (`openbot-tools.ts`) with names, descriptions and Zod schemas. What the duck can reach is: access level + MCP apps + skill folders. The "tab" idea exists as browser tabs and `html_render`. | **Partly, by negation.** It shows a capability is not a UI permission. | Keep capability = code package (tool + prompt together, per `ARCH.md` §4). Do not make capabilities user-editable. Do not copy the host-wide tool registry. |
| 5 | Blind ducks (one instruction in, one message out) beside ducks that work over many steps | One agent kind only. A short turn is a **quiet turn** (`[[no-update]]` / `[SILENT]`) with no notification. Long work is the same agent with threads and routines. | **Yes, by showing one kind is enough.** | One duck kind, with a quiet-turn convention and a thread per long task. Drop the blind-duck type; add the convention. |
| 6 | "Routines" on marketplace ducks, and the `all \| verified \| public` filter | Templates **do** carry routines and skill references, but **no memories and no workspace files**. There is no verified tier and no review. Export/import carries routines and memories; publishing does not. | **Yes for routines, no for the filter.** | Ship routines with a duck; never ship memories or workspace. No verified tier until there is a review process — start with "curated" attribution only. |
| 7 | Whether ducks and skills install per room or for the whole app | Skills: **per agent**. Apps (MCP): **whole host**. Agents: install once, usable anywhere. | **Yes, and it gives the split.** | Skills per duck. Ducks app-wide, not per room. Room-scoped installs are a third scope with no support in either product — drop it. |

---

## 12. Concepts worth borrowing

Each with one line of reasoning. Ordered by how much they would change our design.

| # | Concept | Why |
|---|---|---|
| 1 | **Instructions as a workspace file with change tracking** (`AGENTS.md`, "Updated its instructions" line, Undo, stale-save refusal) | Makes the prompt a diffable artifact and makes the agent's own prompt mutation visible. Answers open point #2. |
| 2 | **Three-tier vocabulary: agent / skill / app**, with scope per agent, per agent, per host | Kills the ambiguity in open point #7 with one table instead of a rule. |
| 3 | **`Never:` and `Output:` sections in every prompt**, naming the sibling that owns the adjacent job | Agents self-route instead of duplicating work, and a human can tell a draft from an approval at a glance. |
| 4 | **Explicit refusal protocol on delegation** (`accepted: false` + reason; a failed reply task settles so the caller continues) | Prevents the classic multi-agent deadlock where one agent waits forever on another. |
| 5 | **Channel context packet**: recent messages + reference-only summary + task facts + assignment + an explicit "older messages omitted" line | Bounded context without silent history loss. We have no context assembly design at all. |
| 6 | **Quiet-run tokens** (`[[no-update]]`, `[SILENT]`) | A scheduled duck that has nothing to say should cost nothing — no message, no notification. |
| 7 | **Access as a two-state switch** (Ask first / Full access) with **narrow-only inheritance** for agents that create agents | Simple to explain, and the inheritance rule blocks privilege escalation through delegation. |
| 8 | **Channel lead + membership = who receives work, not who can read** | Separates routing from access control, which is the mistake most chat-with-agents products make. |
| 9 | **Routine model**: interval with a 3-minute floor, day selection, quiet mode, own thread subject to an open-thread cap, iCalendar feed | A complete, small schedule model we can copy almost verbatim. |
| 10 | **`ask_ui` as one declarative block** with fields, actions, expiry, skip, and secrets never stored | One contract covers every question card in the product. Cheaper than bespoke UI per capability. |
| 11 | **HTML as a first-class reply artifact**, plus `html_preview` returning a PNG + height + console lines | Lets a duck check its own visual output without a human in the loop. |
| 12 | **Pinned-commit install with disclosed permission increase** before accepting an update | The only trust mechanism in the product that actually works without a review team. |
| 13 | **Links that open a listing and install nothing** | Removes drive-by installs from shared links, and makes the listing the review surface. |
| 14 | **Publish refuses secret-looking fields** | Cheap, and it catches the most common leak before it leaves the machine. |
| 15 | **Capability negotiation by protocol version** (`ui-blocks-v1`, `channel-attention-v1`) | We will have a web client and a desktop client; a versioned capability flag is the boring answer. |
| 16 | **Saving as a capability with swappable sinks**, plus a write receipt (system line + Undo + stale-save refusal) | Turns "save the explainer somewhere" into one feature with a destination parameter, and makes every write reviewable. See §10.9. |
| 17 | **Integrations as catalog data** (command, env, auth fields, prepared prompts) rather than shipped code | An Obsidian or vault target becomes a JSON entry, not a release. See §10.1, §10.9. |
| 18 | **Read-only file preview + open-external** instead of an in-app editor | Cheap, and it keeps the editable surface limited to prompts and instructions we own. See §10.8. |
| 19 | **Deterministic-first routing with a model router for the residue** (mentions, then fixed rules, then one router with no work tools; 8 assignments per request, 2 per channel) | Gives our file-change question a shape: subscriptions decide the common case, one decider duck decides the rest, and the caps stop a pile-on. See §5. |

---

## 13. Things to deliberately not copy

| # | What OpenBot does | Why we should not |
|---|---|---|
| 1 | Drives three external CLI agent protocols (Codex app-server, Claude SDK, ACP) | Three runtimes means three sets of bugs, sessions, steering semantics and version blocks. **Reversed in part:** one `ProviderSource` contract decides which loop a duck runs and a runtime is a plugin behind it — the Claude SDK is one such plugin today, an ACP driver the next. The sprawl stays out of the core; the extension point is shared. |
| 2 | Host-owned tool registry, no user-defined capabilities | It fights our package architecture and makes a duck's powers opaque. Capabilities as code packages is the better unit. |
| 3 | A second orchestration engine (Workflows canvas) beside routines | Two ways to express the same graph is a permanent tax on the UI, the docs and the model. Rooms + routines cover our cases. |
| 4 | Webhook routines needing an account-registered relay, host admin, 64-per-host cap | Needs a hosted service we do not have. Our trigger is local file change; a local HTTP trigger is enough if we ever need one. |
| 5 | Multi-tenant hosting, joined servers, Team API projections | Large surface, and it makes "where is my data" a question we would have to answer. One local SQLite is a feature. |
| 6 | Mobile apps, Live Activities, voice, remote desktop | Most of the 649 MB and most of the notification complexity. Not our problem yet. |
| 7 | Creating an agent by asking an agent | Makes the prompt invisible and unversionable — precisely the gap we want to close with the duck sheet. |
| 8 | Catalog volume without a trust tier (29 / 41 / 259, no verified badge) | Volume without review is a liability. Ship few, curated, attributed. |
| 9 | Per-agent provider account plumbing for six vendors | Six is a maintenance budget, not a feature. **Reversed in part:** providers are one concept the app lists, reads models from and lets you pick per duck; accounts stay out until one path (the machine's own Claude login) is proven. |
| 10 | Silent-history-loss-free but summary-heavy context | Their packet is good, but the summary-as-reference rule only works if the transcript is the source of truth. Copy the rule, not the pipeline. |

---

## 14. What OpenBot does not answer for us

Five things our design needs that have no counterpart there. Worth stating so we stop looking.

| Need | Status in OpenBot |
|---|---|
| **Reacting to file changes** | No trigger of any kind watches the disk. Schedule and webhook only. Our core loop has nothing to copy. |
| **A prompt editing and iteration surface** | Explicitly "not designed yet" (`docs/architecture/agents.md` §6.6 equivalent). We have to invent it. |
| **Capabilities as user-visible, user-editable units** | Absent. Tools are host-owned; the duck's powers are a function of access level and installed folders. |
| **A rendered surface with a stable id that can be edited later** | `html_render` produces an attachment per reply. No versioned surface, no action dispatch from a rendered element. |
| **Room-scoped installs** | Skills per agent, apps per host. No third scope. |

---

## 15. Sources

Site pages read: `/`, `/teams`, `/pricing`, `/download`, `/marketplace`, `/marketplace/agents`,
`/marketplace/skills`, `/marketplace/apps`, `/plugins/<slug>`, `/compare/*` (11 pages), `/guides/*`,
`/news/*`, `/changelog`, `/privacy-policy`, `/terms`, `/providers/*`.

Repo files read: `README.md`, `docs/architecture/agents.md`,
`docs/architecture/skills-and-plugins.md`, `docs/architecture/channels-and-messaging.md`,
`docs/architecture/side-panel.md`, `docs/plugin-distribution.md`, `docs/automation.md`,
`docs/webhooks.md`, `packages/contracts/src/ui-blocks.ts`, `packages/contracts/src/chat-visual.ts`,
`packages/contracts/src/ipc-routines.ts`, `packages/contracts/src/ipc-agent-memories.ts`,
`packages/contracts/src/agent-memory-context.ts`, `src/backend/agent/memory-review.ts` (via
`memory-review-prompt.ts`), `src/backend/agent/memory-changes-message.ts`, `src/main/file-preview.ts`,
`src/renderer/src/features/conversation/FilePreviewPanel.tsx`,
`marketplace/plugin-catalog/plugins/obsidian/plugin.json`, `resources/plugin-catalog/obsidian/1.1.0.json`.

Bundle: `STACK-openbot.md` (already in repo, not repeated here).

Design docs compared against: `.agents/plans/duck-inbox/ARCH.md`, `.agents/plans/duck-inbox/PLAN.md`.

Anything marked "not confirmed" above was not found in any of those sources.
