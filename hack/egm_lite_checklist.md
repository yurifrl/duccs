# Files · concurrent saves

> **BLUF:** Give overlapping saves a single order within each core. Check the original permission and compare the bytes again before writing. Keep other files independent.

**Diff review complete [✅ LGTM]** · The independent reviewer checked the full patch, including the two new files and the case-sensitive regression test. All findings were resolved.

---

## Baseline and scope

Main checkout at `d3a3ad05e8bb046dbc60e84b435ea9f6d5ed1915`. No tracked changes before implementation.
The untracked [drift report](2026-12-25_DRIFT_REPORT.md#L3-L7) and [alternatives](egm_lite_alternatives.md#L1-L29)
predate this checklist. Exclude those files, this checklist and local evidence from the code review.
The [disk save contract](docs/designs/agent-coding.md#L1074-L1092) and
[race checks](docs/designs/agent-coding.md#L1134-L1136) bound this fix.

## Implementation

- [x] [Write ordering](packages/core/src/storage/write-order.ts) — extract the [room log queue](packages/core/src/rooms/log.ts#L147-L151). Reserve all distinct keys together in a stable order. Release on success or failure and never block disjoint keys.
- [x] [Room log](packages/core/src/rooms/log.ts#L147-L152) — keep a separate instance for log writes, keyed by room.
- [x] [Path checks](packages/contracts/src/watch-paths.ts#L203-L228) — identify the precise legacy rule and reuse [real ancestor resolution](packages/contracts/src/watch-paths.ts#L317-L364). Use the observed volume spelling for absent names. Preserve separate siblings on a case-sensitive volume, containment, private data and symlink protections.
- [x] [File I/O](packages/core/src/files.ts#L20-L276) — reserve the canonical path and available device and inode across rooms. Revalidate after waiting. Release and retry on changed identity with a finite limit. Check bounded UTF-8 and expected bytes on the same descriptor used for the update. Preserve exclusive creation, size limits and legacy callers. Before success verify that the path still names the handle and its contents still match the requested bytes. Close handles on every exit.
- [x] [Workspace operations](packages/core/src/operations/workspace.ts#L17-L119) — own one writer per core. Use the current room scope and pending document notifications to refuse loss of the original link or active rule, including removal and reinstatement. Release listeners on all paths.
- [x] [Ordering tests](packages/core/src/storage/write-order.test.ts) — hold one turn, prove independent progress, overlap across keys, reversed keys and release after failure.
- [x] [Path tests](packages/contracts/test/watch-paths.test.ts) — cover exact rule selection for overlapping rules and aliases under an existing ancestor.
- [x] [Files tests](packages/core/src/files.test.ts#L29-L417) — race different texts with one base, aliases and two creates. Verify winner bytes and conflict, identity changes, shorter updates, truncation and failure cleanup. Exercise in-place edits and replacement before completion. Block a real update at the write boundary, admit another and release in cleanup with bounded test waits. Reuse controlled turns to interrupt both permission types.
- [x] [Command tests](packages/core/src/core.test.ts#L1641-L1713) — exercise separate rooms, revoked and reinstated permissions, and legacy saves through the actual command wiring.

## Verification

- [x] Run `TMPDIR=/private/tmp bun test ./packages/contracts/test/watch-paths.test.ts ./packages/core/src/storage/write-order.test.ts ./packages/core/src/rooms/log.test.ts ./packages/core/src/files.test.ts ./packages/core/src/core.test.ts ./apps/web/src/files/use-files.test.ts` and repeat race cases.
- [x] Run the wider affected Bun suites, `bun run typecheck`, `bun run check:operations`, `git diff --check` and the repository graph checks. Compare any unrelated failures to baseline.
- [x] Build with `bun run build:web`. Run ten races on two local web connections. Read disk after both responses. In two dev Chrome tabs, inspect the [existing draft recovery](apps/web/src/files/use-files.ts#L125-L177) and send before and after screenshots to the Inbox.
- [x] Review the resulting diff against these targets and resolve material findings.

## Diff review follow-up

- [x] [P1 · Authorization](packages/core/src/operations/workspace.ts#L64-L105) — observe removal through the base read. In the [writer](packages/core/src/files.ts#L185-L276), check for revocation immediately before directory creation, exclusive creation and the first byte write. Keep completing a write that has already started. Exercise unlink and relink during a paused read.
- [x] [P2 · Volume root](packages/core/src/files.ts#L76-L124) — decide case behavior from the target volume, including at a mount boundary. Run the same missing-name test on opposite sides of that boundary.
- [x] [P2 · Cleanup](packages/core/src/files.test.ts#L337-L407) — force write and truncate errors and repeated identity changes. Verify closed handles, bounded retries and a later successful save on each affected key.
- [x] Run the race, access and filesystem suites, repeat type checks and web-client verification and review the revised diff.

## Review of the revised diff

- [x] [P1 · New-file aliases](packages/core/src/files.ts#L133-L276) — make a new path visible only with complete bytes. Ensure an alias that becomes valid on creation cannot update a transient empty base. Check the target identity after publication.
- [x] [P1 · First lookup](packages/core/src/operations/workspace.ts#L64-L107) — observe access changes from before the initial scope read. Replay relevant changes against the original permission. Cover restoration during both scope reads.
- [x] [P2 · Refused creates](packages/core/src/files.test.ts#L96-L225) — leave no destination or temporary files on refusal before publication. Verify that a fresh exclusive create succeeds and that an outside winner stays untouched.
- [x] [Publication and cleanup](packages/core/src/files.ts#L126-L276) — verify the staged bytes and the entry's identity before linking it. Remove only the writer's own temporary entry. Simulate replacement and modification before publication.
- [x] Verify the three fixes with real files, both web connections and regression tests.

## Filesystem compatibility

- [x] [Creation and verification](packages/core/src/files.ts#L107-L276) — compare the current handle and path after writing. A file identifier can change when exFAT allocates or releases its first cluster. If links are unsupported use exclusive copy and check the published file. Resolve the leaf of a permitted symlink when ordering aliases.
- [x] [Race tests](packages/core/src/files.test.ts) — test actual aliases and empty-file transitions. Verify exclusive creation, external collisions, both empty-file transitions and readback on an isolated exFAT volume.
- [x] [Conflict reporting](packages/contracts/src/watch-paths.ts#L321-L342) — retry an existing regular entry once if its name appeared or a second hard link disappeared during lookup. A dangling link stays refused. Remove the temporary entry before handing the path to the next queued save. A file removed while waiting must produce a conflict.
- [x] Rerun focused, repository and app checks after correcting the volume behavior.

## Independent files on a case-sensitive volume

- [x] [P2 · Case lookup](packages/core/src/files.ts#L76-L105) — a sibling symlink can return the same real path for an alternate spelling. Reject a symlink as evidence of case folding. Hold one save while an independent case variant completes, with that neighboring link present.
- [x] Verify both case behaviors on temporary APFS volumes. Recheck the existing Files tests, two-client results and full suite.

## Empirical checks from review

- [x] Demonstrate how an absent case variant behaves with both case-sensitive and case-insensitive lookup. Test an alias with a missing suffix. Check exclusive creation on the local volume.
- [x] Replace the target or change its bytes at completion. Both must prevent success. Verify the winning bytes and retained draft on conflict.
- [x] Control queue contention and revoke the original access while waiting. Prove neither a fallback rule nor a quick relink restores the save.

## Verification record

- The [two-room test](packages/core/src/core.test.ts#L1641-L1663) failed with two successes against the original writer. The corrected suite passed 136 focused tests. Twenty repetitions of 25 race and recovery cases passed (500 total).
- `TMPDIR=/private/tmp bun test` passed 1,086 tests. The real keychain and live agent tests skipped. The operations check passed 83 tests. Type checking, the web build and whitespace checks passed.
- Two temporary APFS volumes each passed 53 Files and path tests. At their roots the same two case variants produced two independent saves on the sensitive volume and one successful create on the insensitive volume. Both were detached. The regular Mac volume passed 800 further races across eight combinations of names and access rules. Each required one success, a conflict and the winning bytes.
- The two-client app check passed 60 more races across newly created case-sensitive APFS, case-insensitive APFS and exFAT volumes. Each volume passed ten creates and ten updates, then was detached. The exFAT test also wrote, filled and cleared empty files, rejected a second create and left no temporary files.
- The first APFS check showed the correct conflict in only 7 of 10 creates. A regular file created during lookup was wrongly refused in 400 of 400 trials. After correcting resolution and releasing the temporary name within the turn, 400 of 400 were recognized. A dangling link still failed. The two name and handoff tests passed 100 repetitions each.
- With `A` linked to `a` on case-sensitive APFS, an independent `a/x.ts` save originally timed out waiting for the paused `a/X.ts`. After the [case lookup fix](packages/core/src/files.ts#L78-L91) a direct read showed the second file already saved while the first was still absent. [The regression test](packages/core/src/files.test.ts#L226-L266) waits for the second save inside the first turn.
- Two real WebSocket clients alternated who submitted first. Ten of ten updates and ten of ten exclusive creates yielded one success, one conflict and exact winning bytes. The JavaScript served by the isolated app matched the built file byte for byte. Chrome showed Compare with both versions, then Keep draft and a deliberate save propagated the other edit.
- Two WebSocket clients interrupted a real base read with an unlink and relink, then with a watch removal and reinstatement. Both pending saves were refused with the original bytes intact. Both fresh saves succeeded.
- Gortex found no configured guard violations. It flagged the shared path and ordering code for behavioral review. Both the contract and room log suites passed.

## Risks and boundaries

- Existing updates open the file in their turn. For creation, open a unique hidden sibling before joining the queue so its inode can be reserved with the destination name. Publish the complete file by exclusive hard link. Where links are unsupported, publish with exclusive copy and check the resulting file. Both operations must leave an existing destination intact. A crash can leave a hidden sibling.
- Before the fix both clients reported success in ten of ten same-base trials.
- A separate process can change the target between comparison and writing. The guarantee covers Files saves in one core. Missing targets, inaccessible files and repeated replacement must fail safely. Never release a queued turn early on a timer.
- The Files client supplies its base or an explicit create. Preserve older callers that omit an expectation. No protocol, UI or storage format changes.
- The empirical checks above passed. No pre-review exclusions or contested findings.
- Browser checks used a separate local app instance with a temporary project, database and in-memory credentials. They did not touch a running user workspace.

---

### 🔍 Assumption Lifecycle Legend:

- `[⚠️ UNVERIFIED]` — An isolated external contract requires direct evidence.
- `[⏳ ACK]` — An accepted assumption with a scheduled empirical check pending evidence.
