# Duccs drift follow-up · 26 December 2026

The concurrent Files save fix is on local `main` in `f1c9fc4`. The browser coding workspace,
shared contracts and related fixes are in `e16049d`. The updated guides and design are in
`6c876b0`. The Files warning and late-read fixes are in `45ad57f`. Nothing was pushed or deployed.

**Desktop handoff.** The development window open during verification still served the old flat
`assets/index-CsTrDgZY.js`. Its core predates versioned releases. Save any drafts, let active
turns finish and quit the clients sharing its data folder before relaunching. Reload alone
will reconnect to the old core. The [desktop guide](apps/desktop/README.md) covers this
one-time upgrade. The packaged app was tested on a disposable data folder.

## Two windows saving the same file

The original race let both writers succeed in ten of ten trials. The [Files checks](egm_lite_checklist.md)
then passed 60 create and update races on case-sensitive APFS, case-insensitive APFS and exFAT.
An earlier browser run started with Coding loaded, removed the plugin from the running test core
and linked both a folder and a loose file. There were zero watches. Two independent Chrome
windows submitted different drafts against the same version of `record.hpp`.

[The first accepted save](.agents/tmp/duccs-race-20261225/race-off-saved.png) wrote `unsigned long`.
The other window retained `unsigned short` and offered a comparison. **Keep draft** left the
saved file intact. These results apply to clients sharing the same Duccs core and supplying
the original contents. An independent editor can write between a comparison and a write.
A legacy caller omitting its base cannot detect a stale version.

![Files compares the saved header with the intact draft](.agents/tmp/duccs-race-20261225/race-off-preserved.png)

### Save conflicts in the packaged app

On the rebuilt app, I clicked Save in two independent Chrome windows at once.
[One saved `length`](.agents/tmp/duccs-race-20261225/final-keep/saved.png).
The other kept `archived` in its editor and showed the saved file above it.

![The disk version and the draft remain available together](.agents/tmp/duccs-race-20261225/final-keep/preserved.png)

[Keep draft](.agents/tmp/duccs-race-20261225/final-keep/kept.png) cleared the comparison,
enabled Save and left the disk untouched. I combined the fields manually, saved, verified
[the other window](.agents/tmp/duccs-race-20261225/final-keep/refreshed.png) and restarted
the isolated app. A fresh profile opened the saved result.

![Both fields saved and reopened after the test app restarted](.agents/tmp/duccs-race-20261225/final-keep/reopened.png)

In a separate run, [canceling Reload disk](.agents/tmp/duccs-race-20261225/final-reload/canceled.png)
retained the draft. [Confirming it](.agents/tmp/duccs-race-20261225/final-reload/reloaded.png)
loaded the saved version. The older build left a warning behind after
[Keep draft](.agents/tmp/duccs-race-20261225/packaged-files/kept.png) and
[Undo](.agents/tmp/duccs-race-20261225/undo-before/undo.png). The fix keeps save errors
on the affected file. A [refused write](.agents/tmp/duccs-race-20261225/final-undo/refused.png)
survived a routine refresh and [Undo](.agents/tmp/duccs-race-20261225/final-undo/undo.png)
cleared it. The next [save](.agents/tmp/duccs-race-20261225/final-undo/writable.png)
succeeded after restoring write permission. The [regression tests](apps/web/src/files/use-files.test.ts)
also cover a late failure after Undo and a late read after a replacement with identical text.

I replaced `record.hpp` with a separate file containing the same bytes while two windows
held edits. Files [identified the replacement](.agents/tmp/duccs-race-20261225/final-replacement/replaced-0.png).
One window [kept its draft](.agents/tmp/duccs-race-20261225/final-replacement/kept.png).
The other [reloaded from disk](.agents/tmp/duccs-race-20261225/final-replacement/reloaded.png).
Both choices held after the next poll. Saving the retained draft then updated the other window.

## Findings and changes

All 64 items in the [original report](2026-12-25_DRIFT_REPORT.md) are indexed below.
The numbers link to its original lines. The six design corrections concern grant removal,
silent folder snapshots, watched-context limits, legacy saves, last unlink and protected
roots. The desktop packer now rejects broken entries despite the earlier proposal to accept
that gap. Native providers remain scheduled for phase 2.

| Report lines | Current behavior | Implementation or check |
| --- | --- | --- |
| [3](2026-12-25_DRIFT_REPORT.md#L3), [192](2026-12-25_DRIFT_REPORT.md#L192) | Files orders overlapping saves by canonical path and file identity. A second update against stale bytes returns a conflict. The panel keeps both versions. Older clients can still omit the precondition. | [src/files.test.ts](packages/core/src/files.test.ts) |
| [9](2026-12-25_DRIFT_REPORT.md#L9), [15](2026-12-25_DRIFT_REPORT.md#L15), [21](2026-12-25_DRIFT_REPORT.md#L21), [165](2026-12-25_DRIFT_REPORT.md#L165), [171](2026-12-25_DRIFT_REPORT.md#L171), [178](2026-12-25_DRIFT_REPORT.md#L178), [185](2026-12-25_DRIFT_REPORT.md#L185), [199](2026-12-25_DRIFT_REPORT.md#L199), [368](2026-12-25_DRIFT_REPORT.md#L368), [374](2026-12-25_DRIFT_REPORT.md#L374) | Grant edits and roster changes recheck versions. Legacy watches, exclusions, quiet changes, last unlink and permissions follow the corrected workspace rules. | [src/core.test.ts](packages/core/src/core.test.ts) |
| [27](2026-12-25_DRIFT_REPORT.md#L27), [33](2026-12-25_DRIFT_REPORT.md#L33), [39](2026-12-25_DRIFT_REPORT.md#L39), [45](2026-12-25_DRIFT_REPORT.md#L45), [51](2026-12-25_DRIFT_REPORT.md#L51), [63](2026-12-25_DRIFT_REPORT.md#L63), [205](2026-12-25_DRIFT_REPORT.md#L205), [223](2026-12-25_DRIFT_REPORT.md#L223) | Manual questions retain order, the composer waits for acceptance, and posts carry receipts and log epochs. Wakes and retries reuse the authorized instruction and thread. Replies and cancellation can progress independently. | [ducks/router.test.ts](packages/core/src/ducks/router.test.ts) |
| [57](2026-12-25_DRIFT_REPORT.md#L57), [229](2026-12-25_DRIFT_REPORT.md#L229), [235](2026-12-25_DRIFT_REPORT.md#L235), [241](2026-12-25_DRIFT_REPORT.md#L241), [247](2026-12-25_DRIFT_REPORT.md#L247), [253](2026-12-25_DRIFT_REPORT.md#L253), [259](2026-12-25_DRIFT_REPORT.md#L259), [344](2026-12-25_DRIFT_REPORT.md#L344), [350](2026-12-25_DRIFT_REPORT.md#L350) | Registrations update open clients. Settings and defaults use the same module schema. The four page producers own their names. Migration preserves unknown origins and covers unpinned pages. Discovery includes browser operations. | [rooms/surfaces.test.ts](packages/core/src/rooms/surfaces.test.ts) |
| [69](2026-12-25_DRIFT_REPORT.md#L69), [159](2026-12-25_DRIFT_REPORT.md#L159), [325](2026-12-25_DRIFT_REPORT.md#L325), [331](2026-12-25_DRIFT_REPORT.md#L331), [337](2026-12-25_DRIFT_REPORT.md#L337) | Web and core releases stage and verify before publication. The old packer exception is closed. A missing entry, notice or import rejects the candidate. Development can reuse cached tools. | [scripts/check-release.ts](scripts/check-release.ts) |
| [75](2026-12-25_DRIFT_REPORT.md#L75), [81](2026-12-25_DRIFT_REPORT.md#L81), [87](2026-12-25_DRIFT_REPORT.md#L87), [93](2026-12-25_DRIFT_REPORT.md#L93), [123](2026-12-25_DRIFT_REPORT.md#L123), [283](2026-12-25_DRIFT_REPORT.md#L283), [289](2026-12-25_DRIFT_REPORT.md#L289), [295](2026-12-25_DRIFT_REPORT.md#L295) | The coding plugin attaches one linked item per window, captures selected sources including inactive drafts, and targets exact occurrences. Anchored reviews and opt-in failure suggestions check authority and freshness. | [src/review.test.ts](plugins/coding/src/review.test.ts) |
| [99](2026-12-25_DRIFT_REPORT.md#L99), [105](2026-12-25_DRIFT_REPORT.md#L105), [111](2026-12-25_DRIFT_REPORT.md#L111), [117](2026-12-25_DRIFT_REPORT.md#L117), [135](2026-12-25_DRIFT_REPORT.md#L135), [211](2026-12-25_DRIFT_REPORT.md#L211), [217](2026-12-25_DRIFT_REPORT.md#L217), [356](2026-12-25_DRIFT_REPORT.md#L356) | Private calls have an owning window, input, turn and expiry. The host limits outstanding work, disposes sessions and restricts tool output. A selection from one window cannot authorize reads against another. | [src/coding.test.ts](packages/app/src/coding.test.ts) |
| [129](2026-12-25_DRIFT_REPORT.md#L129), [141](2026-12-25_DRIFT_REPORT.md#L141), [147](2026-12-25_DRIFT_REPORT.md#L147), [153](2026-12-25_DRIFT_REPORT.md#L153), [301](2026-12-25_DRIFT_REPORT.md#L301), [307](2026-12-25_DRIFT_REPORT.md#L307), [313](2026-12-25_DRIFT_REPORT.md#L313), [319](2026-12-25_DRIFT_REPORT.md#L319), [362](2026-12-25_DRIFT_REPORT.md#L362) | The browser loads digest-checked tools on demand, compiles captured inputs and supports source stops, memory and heap inspection. Coverage and measurement limits are listed below. | [coding/README.md](plugins/coding/README.md) |
| [265](2026-12-25_DRIFT_REPORT.md#L265), [271](2026-12-25_DRIFT_REPORT.md#L271), [277](2026-12-25_DRIFT_REPORT.md#L277) | Room layouts preserve live panels when regrouped or collapsed. The first editor receives its final width before paint so the toolbar stays under the pointer. | [src/ChatDock.test.tsx](apps/web/src/ChatDock.test.tsx) |
| [381](2026-12-25_DRIFT_REPORT.md#L381) | Setup, grant migration, capability registration and rollout are covered in the public guides. | [docs/coding.md](docs/coding.md) |
| [387](2026-12-25_DRIFT_REPORT.md#L387) | Native platform providers remain phase 2 under the approved scope. | [GO.md](GO.md) |

## What ran

- Bun 1.4.4 installed the frozen lockfile. The web build, workspace typechecks, 393 capability
  checks and 59 operations checks passed. The full test run passed 1,261 tests with 4,988
  assertions in 157 files. The two skipped integrations require the real Keychain and a
  live Oh My Pi agent.
- The source and packaged two-window tests used independent Chrome profiles. The two drafts
  produced distinct input digests, `c0f1d368` and `0f030dbd`.
  Separate review threads targeted the same occurrence. The second window could not read
  the first window’s stack. Revoking memory access denied the next read. Restart restored
  public history. The reviewer was a deterministic test driver using the real tool protocol.
- A first-click test exposed a 160-pixel toolbar jump in two of ten windows. The dock now
  sizes itself before paint when the sidebar folds. All 20 fresh windows reached
  [the project picker](.agents/tmp/duccs-race-20261225/immediate-74113/passed.png) on the first click. The
  [settings sheet](.agents/tmp/duccs-race-20261225/rail-validation-720.png) also kept the draft and showed a
  validation error at 390, 720 and 1440 pixels.
- C++, C, Rust and Zig each printed `43`. At the verified stop, the local variable was 42
  and the [four bytes in memory](.agents/tmp/duccs-race-20261225/late-profiles/cpp/memory-half.png) were
  `44 55 43 43`. The [Massif report](.agents/tmp/duccs-race-20261225/late-profiles/heap/answer.png) showed a
  192-byte peak and 160 bytes in the last sample. The unavailable allocation total was refused.
- The running test host and both compiled sidecars verified all 198 files, 165,786,113 bytes,
  on web `7960e10c`. The [Mac app](.agents/tmp/duccs-race-20261225/mac-live-late.png) contained the same
  core files as `f3efff57`. The offline Linux ARM64 core was `b67f0123`. Restart and
  rejected publications for a broken plugin, absent shared import and duplicate import
  map preserved the selected releases.

## Verification limits

The [toolchain results](plugins/coding/README.md) identify the builds used for timings.
On the M4 Pro Mac with 24 GiB, the measured 95th percentile for edit-to-paint during a
build was 32.0–33.7 ms across languages. Earlier Zig first-stop timing exceeded 12 seconds.
Zig debugging remains experimental. The 1 GiB per-worker resident memory budget, separate
compiler and linker intervals, 16 GiB Apple and Linux x86-64 reference-machine trials remain
open. Linux testing covered the ARM64 sidecar. Chrome for Testing was the browser under test.
Linux desktop, Firefox and Safari have no pass here.

Rust is limited to one dependency-free file with compiler checks. Semantic navigation and
expression watches are unavailable. C++ completion with `<vector>` is disabled. The allocation
profiler rejects unsupported `posix_memalign` tracking. See [how to try the workspace](docs/coding.md),
[duck configuration](docs/duck-files.md) and [plugin lifecycle](docs/plugin-authoring.md).
