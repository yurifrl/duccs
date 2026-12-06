# Stage 7 — Design critique: Duck Legion

Lens: architecture, scalability, infrastructure economics, unmitigated risk.
Checked against the installed `@earendil-works/pi-durable` 1.8.0 and `@earendil-works/chord`
in `/private/tmp/duckresearch/node_modules/`, plus the design's own numbers in §4.

---

## 1. Blocker — the storage contract names an API that cannot do what the section promises

**Where:** §12 lines 761–779, and §1 line 119 ("the engine shares that connection under a table prefix").

**What is wrong.** §12 rests on "The core opens the file once and hands it to the engine as
`openNodeSqliteStorage(path, { prefix: "pi_" })`". That function does not take a connection. Its own
implementation (`dist/storage/sqlite/node.js`) calls `openNodeSqliteDatabase(path, options)` internally
and closes the file it opened. `NodeSqliteStorageOptions` is `NodeSqliteDatabaseOptions &
SqliteStorageOptions` — there is no field that accepts an existing database. So the literal design
yields **two connections to `duck.db`**, which is the one thing §12 says must never happen, and every
consequence in that section collapses:

- The host tables named at lines 781–787 (`bodies`, `change_records`, the schema-version row, the
  document-kind table) are written outside the engine's write queue. pi-durable's README is explicit:
  "To share the database with host tables, create an adapter and use it for both Pi and all host
  queries; direct storage calls bypass the queue **and may be rolled back with a Pi transaction**".
- The atomicity claim at lines 762–763 — "a tool result, its room message and its surface version
  commit together" — is unobtainable: a body insert on connection A cannot be committed by a
  transaction on connection B. A crash between them leaves a message pointing at a body hash that does
  not exist, and §12 lines 789–790 already shows the author accepts "unreferenced" leftovers, so this
  will look like normal behaviour rather than corruption.
- Startup order (line 778) has the core run its migration through a connection the engine also holds;
  two `BEGIN IMMEDIATE` writers under `busyTimeoutMs` will produce `SQLITE_BUSY` on a loaded machine,
  and `VACUUM INTO` (the backup) will collide with an in-flight engine commit.

**Fix.** Write the contract as the package's own recipe, and keep it there:

```ts
const db = await openNodeSqliteDatabase(dbPath)          // the one facade, the one queue
const storage = await SqliteStorage.open(db, { prefix: "pi_" })
// every host query takes `db`, never a fresh connection
```

Then: (a) delete `openNodeSqliteStorage` from the design text and from §14's Stage 1 check; (b) state
that the core's migration and every host write run inside `db.transaction(...)`; (c) add a test that
opens the file, asserts exactly one connection and one `sqlite_master` schema, and asserts a rollback
of an engine commit also discards the host rows written beside it. Also note in §12 that a body must
be written in the same `db.transaction` as the engine commit that references it — with
`SqliteStorage.open(db)` this becomes possible, which is why the fix is worth making rather than
softening the promise.

## 2. Blocker — a duck's own shell can open, move or delete `duck.db`

**Where:** §12 lines 771–774; §5 non-goals lines 95–98; §7 lines 620–629.

**What is wrong.** §12 asserts "a second opener is a corruption risk … A second launch is refused
before it opens the file, on the same launch token, and **no read-only opener exists for the client, a
script or a duck's tool**." The first clause is a policy about the app; the second is false and
nothing enforces it, because:

- pi-durable ships `openNodeSqliteDatabase(path, { mode: "read-only" })`, documented as "another
  process may write it". Any script can also just run `sqlite3 duck.db`.
- Ducks have `bash` (§7 line 620) and no sandbox (§5 lines 95–98 is a whole non-goal). The real
  filesystem is visible: `/work` resolves to `.rubber-duck/rooms/<room>/work/<duck>/` (line 627), so
  `cd ../../../..` from a duck's own working directory reaches `.rubber-duck/duck.db`. A model that
  runs `sqlite3` out of curiosity, or a stray `rm -rf` in a build script, takes every room, every
  conversation and every published page with it.
- "Ducks cannot read each other's folders" (line 628) is a core-side path rule for the `read` tool;
  it is not a boundary for `bash`.

**Fix.** Either make the claim true or stop making it. Cheapest honest version: (a) move the database
outside the tree a duck can walk up into (e.g. `~/Library/Application Support/duck-legion/duck.db`,
with `.rubber-duck/` holding only rooms, home, pub and cache), which also survives a user deleting the
project folder; (b) hold a real OS lock (an exclusive-create lock file or `flock`) instead of relying
on a launch token, since a token file left by a `kill -9` cannot distinguish a live owner from a dead
one; (c) on start, run `PRAGMA quick_check` and report instead of silently opening a damaged file; (d)
keep a rolling `VACUUM INTO` backup and say so in §12's risk list. Then rewrite lines 771–774 to say
what is actually true: the core holds the only *writer*; the file is not protected from a process the
user started, and the design accepts that.

## 3. Major — the diff has no baseline, so step 4 of the done criterion cannot be implemented

**Where:** §4 line 330 ("The file is read and diffed"), §4 lines 377–381 (reopen/catch-up), §12 line 787
("Change records | Rows with a room, a path, a diff and a time").

**What is wrong.** A diff needs two texts. The design stores the *diff* and the path, never the text it
was diffed against and never a content hash of the last seen state. The watch list is
`(path, depth, mode)` (§3), so nothing remembers what the file looked like. Consequences the document
does not resolve: the first save of a file has no baseline; a save after a week away has no baseline,
yet line 377 promises "one grouped change per file, marked as having happened while you were away";
a save whose content is unchanged still yields a diff against *something*; a file that moved or was
deleted has no rule; and §8's replay (line 656) replays "the last 50 change records per room: path,
diff, watch state, room digest" — a prompt iteration that can never be re-run against the real file.

**Fix.** Make the baseline explicit and stored: per watched path, keep `{ lastHash, lastBodyRef }`
(`lastBodyRef` into `bodies`, so the text is stored once and shared with the edit card). Define the
rules in §4: unchanged content (same hash) posts nothing; a first sighting posts a whole-file add; a
deleted file posts a deletion record; a file over 1 MB posts a card with a hash and no diff. Say
whether catch-up diffs against the last recorded body or shows a whole-file change, and pick one.

## 4. Major — every append rewrites a 200-message segment, inline bodies included, and no byte bound exists

**Where:** §6 lines 517–521 (bodies, `bodies(hash, bytes)`), §12 lines 792–795 (segments of 200).

**What is wrong.** Segmentation bounds the *document count* but not its *size*. A `MessagePart` may
carry a full `data-<name>` body (§6 lines 485–492) from json-render or OpenUI, and §6 line 517 says a
body is stored once and pointed at — but the part itself, and the block body the renderer needs, are
still inside the segment value on every write. So the 200th append to a busy room re-serializes,
re-validates and re-commits up to 200 messages including their block payloads, and the client patch
for one new message carries that whole segment. §1 line 119 and §11 line 747 promise the loop is "for
routing, not for bytes" and that "no commit does more than a few milliseconds" — neither holds without
a size cap. This is also a write-amplification problem on the same WAL file that is doing the backup.

**Fix.** Cap by bytes as well as by count: a segment closes at 200 messages **or** N KB of serialized
value, whichever comes first; a part over the cap must reference a `bodies` hash instead of inlining
(one rule for blocks, images, decks and published pages). Add the measured number to §13 as an
unverified claim with its settling test: append 200 messages of a realistic block size, measure commit
time, and make the segment's byte limit a stated setting. Otherwise the latency promise in §4 is a
wish.

## 5. Major — intermediate surface versions contradict the "folded into the turn" rule

**Where:** §5 lines 415–418 vs §6 lines 520–521.

**What is wrong.** §5 says "A tool that builds a surface **writes intermediate versions as it goes**.
The part exists, so the view renders them while the call is still running." §6 says "A patch inside one
turn is folded into that turn's version, so `v1, v2, v3` still means three things that happened, not
one per model step." Both cannot be true. If intermediate writes are versions, `v1..vN` explode for a
single canvas build and version history stops meaning anything to a person; if they are folded, then
"the view renders them while the call is still running" requires a transport that is not a committed
version — which breaks the law stated at §1 line 145 ("Everything a person sees is read back from
storage").

**Fix.** Choose one and write the other half too. Recommended: intermediate builds are a
*non-durable progress event* on the client connection, tagged with the call id, shown only while the
turn runs and dropped on reconnect; the durable surface gets exactly one version, committed with the
tool result (which is what §5 step 4 already does). Then say in §6 that a crash mid-build leaves the
surface at its previous version and the room shows the interrupted part — and add the progress event to
`src/client.ts` in the file sketch so the implementer does not rediscover this.

## 6. Major — no ownership table: which conversation owns the room segments, entries and watcher task is unspecified

**Where:** §6 lines 472–492, §12 lines 792–797; §4 line 322 ("The watcher is a plugin with a durable
task. It holds a watch list per room").

**What is wrong.** The design mixes two authorities without saying which wins. Line 794: "The
transcript entry carries the message's authority for order and content; the segment is the read model
… startup can rebuild a segment from the entries." But entries live in *conversations*, in per-
conversation `seq` order; a room has a person, up to four ducks, and possibly an orchestrator, each in
its own conversation. There is no cross-conversation ordering to rebuild from. So either (a) a room has
its own conversation that owns the entries, and each duck's message is appended into it from the duck's
commit — which the design never states and which changes what `Engine.commit(unit)` targets — or (b) the
segment document *is* the order authority and line 794 is wrong. The same hole appears twice more: the
watcher's "durable task" must belong to some conversation (one per room? one global? both are wrong for
different reasons — one global task serializes all rooms, one per room needs a room conversation to
exist), and §12's "the schema version row and a table of document kinds" (line 801) never says which
scopes exist (`conversation`, `session`, `task` are the three pi offers).

**Fix.** Add one short table to §6 or §12: *kind → pi scope → owner → who may write it*. It should
answer: rooms are conversations; the room log segment is a `session`-scoped document (or a document
family keyed by room) written in the same commit as the message's entry; a duck's entry stays in the
duck's conversation; the segment's document version, not a cross-conversation `seq`, is the room's
order. Then line 794 becomes "the entry is the content of record; the segment is the order of record and
is rebuilt from committed values, not from entries", and §12 line 801 becomes implementable.

## 7. Major — no ceiling on model spend, and the design's own rules allow sustained burn

**Where:** §4 lines 360–362 (fan-out four, a setting), 363–367 (32 wakes, depth four), 371–375 (parked
duck holds its slot), 377–381 (catch-up burst), §8 lines 660–667 (replay), §3 `limits` line 247.

**What is wrong.** Nothing in the design bounds money. Everything bounds *rate* relative to events, and
the event rate is the user's own saving. Grouping coalesces to one group per 2 s at the ceiling, so a
single room can produce ~120 grouped changes a minute; each may start four ducks; each duck turn runs
`maxTurns` model calls; each may call another duck at depth three; and `room.message.posted` /
`duck.turn.settled` re-enter the router, bounded only by 32 wakes per causality — a *causality*, not a
time window, and a new save starts a new causality. Reopening after a week is advertised as "dozens of
files across four ducks competing with your first look" (line 380) — an unprompted spend spike at the
exact moment the user is not watching. Replay (§8) runs full turns in a scratch conversation on every
iteration. There is no per-room budget, no per-app budget, no "stop everything" control, and no place
where spend is visible except the per-change reaction record (line 658).

**Fix.** Make the economics first-class and small: a `budget` document per room and one for the app
(tokens per hour and per day, currency or tokens, either is fine), a check in the router before a turn
is submitted with a readable room line on refusal, a visible meter on the room header, and a global
pause switch. Change the fan-out default from four to one for new rooms, keep four as an opt-in. Cap
reopen catch-up explicitly ("at most K files per room per reopen, most-changed first, the rest
summarised in the digest") instead of "dozens". Replay should spend against the same budget with a
per-run cap shown before it starts.

## 8. Major — a duck's context grows without a policy, so cost per turn drifts upward for weeks

**Where:** §13 decision 4, lines 829–830 ("one conversation per duck per room, kept by the durable
engine. A blind duck remembers its earlier turns"); §3 `limits` line 247 (no compaction, no retention).

**What is wrong.** "Kept" plus "remembers" is the whole policy. pi-durable has a per-conversation
compaction policy (`DEFAULT_COMPACTION_POLICY`, configurable per conversation via `configure`), and the
design never sets one, never says what happens when a long-lived room pushes a duck's conversation past
the model's context, and never says when a duck's memory is reset. Every tool result a duck produces —
file reads, builds, canvas bodies — lands in its transcript. Over a week of one room this is both an
unbounded token cost per turn and a correctness cliff: the turn where compaction first fires is the
turn where the duck suddenly forgets the thread it was following, with no record in the room of why.

**Fix.** State the policy: compaction threshold per duck conversation, what survives compaction (the
duck's spec, the room digest, its notes in `/home`), and a retention rule ("a room's duck conversation
resets after N tokens or M days idle, announced in the room as a fresh start"). Add it to §3's `limits`
next to `maxTurns` so it is a per-duck setting rather than a global guess. This also makes the cost in
finding 7 predictable rather than asymptotic.

## 9. Major — installed code plugins run in-process with the storage handle; the "no sandbox" non-goal silently covers the marketplace

**Where:** §9 lines 700–702, §2 lines 146–213, §5 non-goals lines 95–98.

**What is wrong.** "An installed plugin is loaded by the plugin host and runs inside the core process."
The non-goal says "no sandbox, guardrails, permission or approval machinery" and frames it as a
decision about ducks; it applies, without ever saying so, to code fetched from a catalog entry that
"points at where code lives" (line 672) and is installed by any user who clicks a preview. One installed
plugin can therefore reopen the database on a second connection (killing finding 1's contract from the
inside), block the event loop, or throw across the client socket. "The install dialog shows a trust
label, a source and a pinned commit" is disclosure, not a boundary, and the design's own §11 promise
("one loop … for routing, not for bytes") is enforced by convention.

**Fix.** Two cheap structural decisions, both consistent with "no sandbox": (a) the plugin host hands
each plugin a `CoreServices` port that has no database and no connection — only the operations in
`contracts/src/host.ts` — so a plugin literally cannot open a second connection without reaching past
its own interface; (b) the load report (already promised in §11 line 755) includes each plugin's
registered hooks and tools, and a plugin that throws in a hook is reported and skipped rather than
taking the room down. Then extend the non-goal's sentence to say it covers installed plugins too, so
the risk is stated where a reader will look for it.

## 10. Nit — the launch token is the only mutual exclusion, and its lifetime is undefined

**Where:** §11 lines 744–745, §12 lines 771–776.

**What is wrong.** The token does double duty (client attach, second-core refusal) and the design never
names the primitive or the order it is taken in. If it is a file, a `kill -9` leaves a stale token and
the next launch either refuses to start or must guess; if it is a bound socket, the token is a *result*
of binding and cannot be checked "before it opens the file" as line 772 requires. Atomicity of check
and open is the whole point.

**Fix.** Name it: an exclusive-create lock file (`.lock`, with the pid and a start time) or an
`flock`, held for process lifetime, taken *before* the database is opened; a stale lock whose pid is
gone is reclaimed with a line in the log. Say that the client token is a separate secret, minted after
the lock, and that a reconnect after a core restart uses a fresh one.

## 11. Nit — the backup and the migration run counter to the document's own latency rule

**Where:** §12 lines 775–779, §11 line 747 ("no commit does more than a few milliseconds"), §12
backup paragraph.

**What is wrong.** `VACUUM INTO` is a full copy of the database. If it runs on the loop while rooms are
live it stalls every client for as long as the copy takes, which is exactly what §11 forbids; if it
runs at startup it inverts the "marks appear about one second after the first save" promise on the
first launch after an upgrade, when both the migration and the copy happen. The design says "startup
order is fixed" but not where the backup sits in that order, nor that a failed backup is non-fatal.

**Fix.** One sentence in §12: the backup and the migration run before the client connection accepts its
first snapshot, a failure reports and continues without a backup, and the room shows nothing until both
are done. That keeps the latency promise honest and gives the first-launch slowness a home.

---

## Summary

| Severity | Count |
|---|---|
| Blocker | 2 |
| Major | 7 |
| Nit | 2 |

The two blockers are the same wound from two sides: §12's one-connection contract is written against an
API that opens its own connection, and the file that contract protects is reachable by the very tools
the product gives its ducks. Fix those two before Stage 1, because both the "commit together" promise
(§12, §5) and the done criterion's edit card (§4) are built on them. The majors are economics
(findings 7 and 8), write shape (4, 5), and missing ownership rules (6); each one is a paragraph of
specification, not a redesign.
