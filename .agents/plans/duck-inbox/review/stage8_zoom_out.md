# Stage 8 — Zoom Out Review: DESIGN.md

Reviewer persona: Skeptical Architect. Scope: the full design after the Stage 5, 6 and 7
resolutions. Binding and not argued against: the two renderers (plus HTML and markdown), the absence
of sandbox/permission machinery, the thin plugin-first core, the full feature set, Bun with no Node
fallback, React with Tamagui, and everything PLAN.md records as decided.

What I checked, in order: complexity and any concept, package or mechanism the goals do not need;
whether a fix for one finding contradicts another section; whether anything is stated twice with
different numbers or names; and whether the new sections (NFR table, Open Questions, CUJs, Decisions)
agree with the Technical Plan and the Detailed Implementation Plan.

Six Major, four Nit, no Blocker. Four of the six Major findings are damage from the fixes: a claim
that survives in one row after being corrected in another, a dependency the design now both adds and
refuses, and a lock file that gives away the token §11 says protects the socket.

---

## 1. Major — installed plugins get a client-bundle pipeline that no goal asks for and no stage checks

**Where:** §2 "A plugin's view half" (lines 285–289); §6 (lines 726–737); the dependency rule
(line 1185); `apps/web/src/views/registry.ts` (line 1479); `src/plugins/discover.ts` (line 1262);
stage checks: Stage 4 (line 1559), Stage 7 (line 1583).

**What is wrong.** The design builds a whole install-time front-end pipeline: an installed plugin
names a client entry in its manifest, the installer bundles it to an ES module against `react` and
`packages/ui` kept external, writes it into the plugin's folder, the page server serves it, and the
client `import()`s it the first time that tab type is used. That is four sections, three packages and
a dependency-rule sentence.

Nothing in the goals requires it. The one goal that names a duck with its own UI — unseel showing a
website's pages in a frame — is served by the bundled `html` renderer. The marketplace goal names
"code plugins", not plugins that ship new UI. And no stage verifies it: Stage 4's check covers the
bundled renderers only, and Stage 7's check installs "a skill, a duck and a plugin" but never asserts
that an installed plugin's view half ever rendered. So the design carries a mechanism that is
unasked for and, by its own build order, unverified.

**Fix.** Cut it for this release. An installed plugin registers tools, capabilities, triggers,
renderers that use the bundled tab types, and prompt sections; it does not ship client code. Bundled
plugins keep compiling their view halves into the web app, as they already do. Delete: the `view`
field from an installed manifest's contract, the installer's bundling step, the page server's module
route, the registry's dynamic-import path, and the dependency-rule sentence about installed halves.
If you want it kept, it needs two things this document does not have: a goal line that says an
installed plugin can ship new UI, and a stage check that renders one in a browser.

## 2. Major — patching is settled four different ways, two of them inside one table

**Where:** §5 line 616; §5 line 623; §11 line 950; §13 line 1029; `plugins/render-json-render`
line 1360 (and `src/patch.test.ts`, line 1363).

**What is wrong.** Four statements that cannot all be true:

- line 616: json-render ships `applySpecPatch`, "the renderer's core half maps our parts to and from
  it **instead of adding a patcher**";
- line 1029: "so **no RFC 6902 library is added**";
- line 623: "No built-in covers a unified diff, **RFC 6902** or HTML sanitizing, so those three are
  pinned dependencies";
- line 950: "applying an RFC 6902 patch to a published surface runs in the same pool";
- line 1360: `src/patch.ts` — "`fast-json-patch` apply, mapped to and from our part model", with its
  own test file.

The design both adds and refuses the same dependency, and it puts the patcher in the one package the
spike proved does not need one: line 730 already has `core.ts` apply a canvas patch through
`applySpecPatch`, and `patch.test.ts`'s stated cases ("add, replace and remove an element; a bad path
is refused") are exactly `applySpecPatch`'s behaviour. An implementer cannot tell whether to add
`fast-json-patch`, and the answer differs by section.

**Fix.** One patcher, named once: canvas bodies go through `applySpecPatch` in `core.ts`. Delete
`src/patch.ts` and `src/patch.test.ts`; fold the bad-path case into `core.test.ts`. Drop the
"applying an RFC 6902 patch to a published surface" clause from line 950 — a published page is
written whole and never patched, which is also what the storage table says. Then line 623's list is
two dependencies, `diff` and `sanitize-html`, and 616/1029/623 finally agree.

## 3. Major — §13's first row claims a check its own cited evidence says was not run

**Where:** §13 line 1025 (row "pi-durable runs on Bun"), evidence cited at
`poc/spike-pi-durable-bun/RESULT.md`.

**What is wrong.** The row ends "…partial output through `watch`, **a real provider**, and a compiled
single binary all passed", citing the pi-durable spike. That spike's own limits say: "Real provider
over the network: not exercised; faux only." The real-provider run is the *next* row, citing the other
spike. So the evidence table states, in its most authoritative row, a check that was skipped, and it
duplicates the row below it. The same row also reports "one tool round settled in 1.2–1.5 s" where
the cited runs are 1209, 1457, 1534 and 1847 ms — 1.2–1.8 s.

**Fix.** Remove "a real provider" from line 1025 and let line 1026 own it, or cite both RESULT files
and say the provider run used the second spike against the same package. Change the range to
1.2–1.8 s. Keep row 1025's honest limit visible: that spike used a faux provider.

## 4. Major — the lock file publishes the launch token, which §11 says is what keeps a second process out

**Where:** §11 line 945; §12 lines 981–982.

**What is wrong.** §11: "The token is minted at launch, so a second process cannot attach." §12: a
second core is refused by a lock file "beside it (`duck.lock`, created exclusively, holding the pid
and the launch token)". The lock sits in the user's application-support folder, readable by any local
process, and the token in it is the same launch token the clients authenticate with. So the lock hands
out the credential that its sibling paragraph relies on for isolation, and the two mechanisms are
described as if independent. The lock only needs to answer "is a core running?".

**Fix.** The lock holds the pid and an instance id, and nothing secret. Say so, and add one line to
§11 that the token never touches disk — it exists in the core's memory and is passed to a client once,
by the handshake.

## 5. Major — the Node-shim caveat is wrong against its own spike, in the direction that hides a hazard

**Where:** §7 lines 836–840; §13 line 1033; Decisions item 2 (lines 1044–1045);
`poc/spike-node-shim/RESULT.md` lines 5–6, 116–121, and the shim's own comment at 72–73.

**What is wrong.** Two separate inaccuracies, both in the paragraph that is meant to tell a reader
what can go wrong:

1. §7 says the toolchain built identically "except where a build stringifies **a path**". The spike
   says "except where a build stringifies **a function**" — `Function.prototype.toString()` returns
   Bun's transpiled source. §13 gets this right; §7 does not.
2. §7 then reassures: "A build that depends on either reports its own failure." The spike says the
   opposite for the flag case: "Bun ignores unknown leading flags rather than erroring, a flag we do
   not translate is silently dropped: **a validator becomes a runner**." That is a build that
   succeeds wrongly, not one that fails loudly.

§13 counts "Two diverge" and Decisions item 2 repeats "whose two divergences", both omitting that
`--version` is also translated and that the silent drop is the dangerous part. Three sections give
three versions of one fact.

**Fix.** Make the shim refuse an unknown leading flag instead of dropping it — the shim already
whitelists, so this is a one-line `case *) echo "node shim: unsupported flag $1" >&2; exit 2`. Then
§7 can say honestly: an unsupported flag fails loudly, and only `Function.prototype.toString()`
diverges silently. Correct "path" to "function" in §7, and let §13 and Decisions item 2 say "one
divergence, and one refusal".

## 6. Major — eight of the twelve registration kinds have no type and no second provider; a tab type has three roads

**Where:** §2 `Plugin.registers`, lines 259–270; §6's tab-type table, lines 712–717; §6 lines 726–737;
`contracts/src/plugin.ts` at line 1212.

**What is wrong.** The manifest's registration block declares twelve kinds. Eight of the types appear
exactly once in the whole document — at their use site: `EngineAdapter`, `DuckDriver`, `Renderer`,
`TabType`, `PromptSection`, `TaskDefinition`, `HookSubscription` (and `MarketSource`). The detail plan
says `contracts/src/plugin.ts` is "the registration kinds from §2", so `Plugin` cannot be typed from
this document, and the design has already had to grow two of them (`engineAdapters`, `drivers`) to
keep `packages/core` from importing `packages/engine-pi`.

Separately, a tab type can arrive by three different roads: `registers.tabTypes`, as "optional tab
type" on a `Capability` (line 263's comment), and by the §6 table's own "Registered by" column, which
attributes the rows to "renderers/json-render" and "capability markdown". An implementer writing
`plugins/capabilities` cannot tell whether `markdown` is a capability, a tab type, or both.

**Fix.** Keep the kinds that have a producer and delete the rest — every kind must name the package
that registers it and the one place that consumes it, in one table. Then: one road for a tab type
(`registers.tabTypes` only), delete the comment on `Capability`, and make §6's "Registered by" column
name the plugin package. Define the surviving types in `contracts` in a sentence each. If
`engineAdapters` survives, give it the singleton rule the design already uses elsewhere: exactly one
discovered, a second refused at start.

## 7. Nit — "Decisions" claims to be the record while covering six of PLAN's twenty-five

**Where:** Decisions, lines 1041–1045; PLAN.md "Decided".

**What is wrong.** "Each decision below is recorded here once, and the section that implements it is
named" reads as the complete decision record. It lists six; PLAN's Decided list has twenty-five. The
other nineteen are not lost — they are implemented throughout — but a reader takes this section as the
index and since PLAN says "Open points: None", the mismatch reads as unrecorded decisions.

**Fix.** One sentence: "These are the six choices this document made where PLAN left a choice; PLAN's
Decided list is the full record, and this section names the section that implements each of these."

## 8. Nit — three NFR "Where" cells point at places that do not measure or implement the row

**Where:** NFR table, lines 128, 130–131, 135–137.

**What is wrong.** "Fan-out per save | §4, §11" — §4 line 495 owns `fanOutPerSave`; §11 never mentions
it. "Mark latency | measured by the save-pipeline stage's check" — no stage is called that; the check
is Stage 3's ("within about a second"). "Compatibility | Bun 1.4.4 or newer | §13, Stage 0" — §13 is a
claims table, and no stage checks a version floor.

**Fix.** Point each row at the thing that actually holds it: §4 line 495; Stage 3's check; and for
compatibility, say "the build's `engines.bun`, and Stage 0 runs on 1.4.4".

## 9. Nit — the same evidence is recorded twice, with no rule for which record wins

**Where:** §13 (lines 1021–1037) and `docs/unverified-claims.md` (line 1205, "Stage 0 results, with the
date and the evidence of each row").

**What is wrong.** After Stage 0 runs, the same claims and evidence live in the design and in a repo
document, and the design does not say which is authoritative. Two records of one fact drift, and this
one drifts exactly where the design is already wrong today (finding 3).

**Fix.** Choose one owner. Either §13 stays the record and the doc holds only the raw Stage 0 output,
or the doc is the record and §13 becomes a link plus a one-line status.

## 10. Nit — a plugin is handed its own registrations

**Where:** §2 "What a plugin is handed", line 280 and the `CoreServices` fields listed there.

**What is wrong.** `CoreServices` gives a plugin "its registrations", which the plugin's own module
just returned. Nothing in the design resolves them into anything else, so the field is circular and
tells an implementer nothing.

**Fix.** Drop it, or say what the host resolves it into — the plugin's resolved ids and its unload
handle — and name the hook that uses it.

---

## Notes on what holds up

- **Reuse over invention** is consistent: `tapable`'s waterfall hook for the hook bus, `diff` for the
  unified diff, `sanitize-html`, `Bun.cron`, `Bun.markdown`, `Bun.Archive`, `Bun.serve`,
  `Bun.Worker`, pi-durable's own `node:sqlite` adapter, json-render's `applySpecPatch` and OpenUI's
  renderer. The spikes ground each one, except where finding 2 leaves the patcher doubled.
- **Dependency rule** (line 1185) is a real rule with a stated direction, and `packages/core` importing
  contracts only is what makes the engine port earn its place.
- **The one-loop / off-loop split** is justified by the one product promise (the one-second mark) and
  measured by Stage 3's check, not asserted in passing.
- **No architectural dead ends** beyond finding 1. The package graph, the seven core parts and the
  contracts leave room for the terminal client, a second tab type and a second save target without
  a rewrite.
