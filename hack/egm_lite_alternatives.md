> **BLUF:** Reserve the path and file identity together for each save. This lets unrelated edits proceed and avoids holding an open file while a save waits. The trade-off is a second identity check before writing.

---

## Alternatives Considered

The [first drift finding](2026-12-25_DRIFT_REPORT.md#L3-L7) reproduced two successful updates from the same base in all ten trials. The [Files writer](packages/core/src/files.ts#L42-L67) compares the old text and then opens the path again for writing. The [existing test](packages/core/src/files.test.ts#L24-L40) changes the file between sequential saves.

### Reserve all known keys together — recommended

Use the [room log’s write ordering](packages/core/src/rooms/log.ts#L146-L160) as the basis for a core-owned queue. Share only the ordering mechanism. File authorization stays with [workspace operations](packages/core/src/operations/workspace.ts#L10-L14) and disk checks stay with the [file writer](packages/core/src/files.ts#L12-L67).

Reserve the normalized path and, when available, device and inode together in stable order. For a new path, use the [nearest real ancestor](packages/contracts/src/watch-paths.ts#L311-L334) and remaining components. When the request reaches the front, verify the opened target. If its identity has changed, release the old reservation and repeat validation. Clean up on success or failure.

This approach opens files only when the save is ready. It costs an identity lookup before admission and requires retrying if the target changes.

### Acquire the path first, then the opened file’s identity

Order requests by path, open the authorized target without truncating it, then wait for that handle’s device and inode. Always acquire in that order. Recheck the path against the handle after waiting. A new file still needs exclusive creation.

This avoids estimating an existing file’s identity before admission. A burst of saves through several names for one file can keep multiple handles open while they wait. Replacement, cancellation and errors each need to release the handle and both reservations.

## What both approaches must preserve

The [save contract](docs/designs/agent-coding.md#L1074-L1092) requires the original room link or legacy rule to remain valid. A link removed while a request waits cannot regain authority through another rule. A [folder can retain its ID across unlink](packages/core/src/workspaces.ts#L160-L169), so comparing the final ID alone misses a rapid unlink and relink. Use the [existing document notifications](packages/core/src/storage/documents.ts#L50-L61) to observe loss of authorization while work is pending.

Compare bounded contents and write through the same checked handle. Preserve [exclusive creates and older callers](packages/core/src/files.ts#L55-L66) and the [editor’s unsaved draft](apps/web/src/files/use-files.ts#L125-L149). The ordering guarantee covers Files requests sharing a core. External programs can still change the file.

For the [two-writer test](docs/designs/agent-coding.md#L1134-L1136), require one successful edit, the existing disk-change conflict for the other, and exact winning bytes on disk. Exercise separate rooms, path aliases, exclusive creates, revocation while waiting, recovery after a failed save and independent progress on another file. On this Mac, simultaneous real-path lookups sometimes returned the other hard-link name. A [path refusal](packages/contracts/src/watch-paths.ts#L385-L390) cannot count as proof that the stale edit was detected.
