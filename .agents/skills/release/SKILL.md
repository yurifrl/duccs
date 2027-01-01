---
name: release
description: Closes a release of DUCCS from the current session. Commits the work the session left uncommitted, picks the next version from the commits (or takes the one given, as in `/release 1.0.0` or `/release minor`), writes it, and pushes main. GitHub Actions then creates the tag, builds the installers and publishes the release, the Homebrew cask and the Nix sources. Use when the user says "release", "cut a release", "close a version", "ship it as X.Y.Z" or names a version to publish. Not for nightlies, which every push to main already makes, and it never creates a tag or a GitHub release itself.
---

# Release

A release here is one commit on `main` that changes the `VERSION` file. Pushing it is all this
skill does. The Tag workflow tags that commit `vX.Y.Z`, and the Release workflow builds it on
every platform and publishes it. `docs/releasing.md` describes what those do.

## Steps

1. **Commit the session's work.** Commit what this session changed and left uncommitted, by
   explicit path, in the commits it would normally make. Other sessions work in this checkout
   too: leave changes you did not make uncommitted, and never stash, reset or clean.

2. **Look before you write.** Pass the user's argument through, if they gave one:

   ```sh
   bun run release --dry-run            # the commits decide the version
   bun run release 1.0.0 --dry-run      # or: major | minor | patch
   ```

   It prints the version, how many commits go in, and anything that stops the release. Nothing
   is written. If it refuses, do what Refusals says for that line and nothing more. Most
   refusals end the skill: report to the user and stop, without running the checks below.

3. **Check the code.** Only after a dry run that refused nothing. Both must pass:

   ```sh
   bun run typecheck
   bun test --isolate scripts packages/contracts
   ```

4. **Close it.** The same command without `--dry-run`. It writes `VERSION` and the places that
   quote the release, commits them as `chore(release): X.Y.Z`, and pushes `main`.

5. **Report.** Say the version, the commit, and the two links the command printed. Say that
   the release is not out yet: GitHub builds for about 25 minutes. Check that the Tag workflow
   started:

   ```sh
   gh run list --workflow tag.yml --limit 1
   ```

   Watch the release only if the user asks: `gh run watch` on the newest `release.yml` run.

## Rules

- Never create or move a tag, never run `gh release`, never edit `VERSION` by hand. The command
  and the workflows are the only writers.
- Never pass `--anyway` on your own. It releases although the last build of `main` failed, which
  leaves a tag with no release. Show the user the refusal and let them decide.
- The version is the user's call when they name one. Otherwise the commits decide: a commit
  marked breaking (`feat!:`) moves the first number, a `feat` the second, anything else the third.
- One release at a time. If the command says the tag exists, the release was already closed.

## Refusals

| It says | Do |
| --- | --- |
| this checkout is on another branch | Stop and tell the user. Releases are closed on `main`. |
| main on GitHub has commits this checkout lacks | `git pull --rebase origin main`, then start over. If git refuses because other work is uncommitted, stop and tell the user. |
| Nothing has changed since … | Tell the user there is nothing to release. |
| … does not come after … / is not a version | Ask the user for a version that follows the current one. |
| the tag already exists on GitHub | That version is taken. Tell the user, and ask for the next one. |
| these files hold changes that are not committed | They are `VERSION` or a file that quotes it. Commit them if they are this session's; otherwise stop and tell the user. |
| the last build of main failed | Stop. Tell the user which jobs failed and that the release would fail the same way. Repairing the build is separate work: do not start it from here. |
| it was not pushed | The version commit exists locally. Push `main`; nothing else is needed. |
