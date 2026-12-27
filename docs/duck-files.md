# Duck files and the marketplace

## Add a duck

Open **Duck library** in either mode. Choose **Create duck** for a blank editor,
**Import** for one YAML or JSON file up to 1 MiB, or open a built-in and choose
**Customize a copy**. Review its instructions and grants before saving. The editor
creates a separate duck. Open it from **My ducks** to edit it later. To add a duck
directly to a channel, start in **Channel ducks**.

Try [reviewer.yaml](../examples/ducks/reviewer.yaml) for a small, editable example
that asks about one edge case at a time. The panel and CLI both infer `reviewer`
from `reviewer.yaml` or `reviewer.duck.yaml` when the file omits `id`. Include an
explicit ID for stdin.

## Manage a library with the CLI

Use `ducc` when installed, or `bun run cli` in the checkout. The CLI starts in
local mode by default. For production, set `DUCC_URL` to the workspace origin,
such as `https://ducc.example.org` or `http://127.0.0.1:3000`. Inject the
deployment’s `DUCC_TOKEN` into the operator’s environment separately. Keep it
out of URLs, duck files and shell history. People who use
[Google sign-in](deployment.md#configure-google) in the browser need only
their allowed Google account. Keep the operator token private.

The CLI needs neither database access nor the server’s encryption key. A failed
explicit connection stops the command. Unset the override or use `--local` to
select local storage.

```sh
ducc get ducks
ducc describe duck cpp
ducc apply -f examples/ducks/reviewer.yaml
ducc get duck reviewer > reviewer.json
# Edit reviewer.json, preserving its version, then apply it again.
ducc apply -f reviewer.json
# An alternative using the latest version on stdin
ducc get duck reviewer | ducc apply -f -
```

The CLI reads the file on the client. A plain definition creates or updates the
named ID. Reapplying the current definition leaves its version unchanged. A file
from `get duck` pins the version you read. If another writer saved first, fetch
the current version and merge your changes. Use `--format json` for an automation
result. The panel also accepts both forms of `get duck` output as a new draft.

Keep credentials out of duck files. Configure them in
[Providers and API keys](storage.md#provider-api-keys). Production receives shared
file content through explicit chat mentions. Autosaving never triggers a duck.

## Local folders

| What | Where |
|---|---|
| Your settings | `~/.config/ducc/settings.json` |
| Your duck files | `~/.config/ducc/ducks/` |
| The ducks the app ships | `plugins/market/definitions/ducks/` in this repository |
| App data (database, caches) | the platform's data folder, unchanged |

`XDG_CONFIG_HOME` moves the config folder. `DUCK_CONFIG_DIR` names it outright.

## Adding a duck to the marketplace

Put a YAML file in a duck files folder. It is listed in the marketplace the next time the
marketplace is opened; no restart. Press **+ add** there and it is a duck in your library, edited
from then on like any other.

The smallest file:

```yaml
name: Rubber Critic
instructions: Ask one question about the change. Never answer it.
```

Everything else has a default. The fields are the duck's own, under the same names the duck page
shows:

```yaml
kind: duck                # optional; a file is a duck unless it says otherwise
addOnFirstStart: false    # optional for a local marketplace file
id: rubber-critic         # optional; the file's name when left out
name: Rubber Critic
title: review
description: Asks the one question a reviewer would.
color: "#2f5d7c"
blind: false
instructions: |
  Ask one question about the change. Never answer it.
replyStyle: One question, nothing else.
capabilities:
  - blocks                # an id alone
  - id: canvas            # or an id with its settings
    config:
      renderer: json-render
      titles:
        json-render: walkthrough
caresAbout:
  - "**/*"                # reacts to file changes
market:                   # optional; what its marketplace card shows
  tagline: One question per change.
  author: you
  tags: [review]
```

A field the file may not have, or a `kind` nothing reads, is refused with the file's path and the
field's name on the core's log; the file is left out of the marketplace until it is fixed.

## Naming pages and granting access

The module that creates a page owns its title setting. Supply it in that capability’s
`config` on the duck. Canvas uses `titles` with a key for each renderer, such as
`json-render` or `openui`. Markdown, HTML and Website use `pageTitle`. Website also
needs its `site`. An explicit title supplied when creating a page takes precedence.

Changing a default affects future grants. Edit an existing duck to change its own settings.
Saving updates automatic names for pages with a known producer. A pinned name or a page
whose producer is unknown keeps its title. If another window saves first, reopen the
duck to see the current version before applying your edit.

Older files can still contain `tabs.names`. Duccs reads them without rewriting the file.
It copies a legacy name into an empty setting only when exactly one available producer
owns that page type and all grants are known. Saving drops an old name only when it matches
the new setting. Conflicting, ambiguous and unavailable entries survive the migration.

See [coding permissions](coding.md#sharing-a-selection) for how to let a duck answer a
question about a specific selection without giving it access to browse the folder.

## Adding a marketplace

A marketplace is a folder of these files. Add a folder under **settings → duck files**, or list it
in `settings.json`:

```json
{ "definitionFolders": ["~/team-ducks"] }
```

When two local folders define the same ID, your folder takes precedence over an
added folder in the marketplace. Give personal ducks distinct IDs to avoid conflicts
with built-ins.

## Ship a built-in duck

The installation includes eight built-ins. To add another, put its YAML definition
under `plugins/market/definitions/ducks/`, set a stable unique `id` and
`addOnFirstStart: true`, then rebuild the distribution. Production embeds the
definitions at build time. Desktop uses the definitions shipped with the app.
User folders and personal data are excluded from the production build.

On startup, DUCC adds missing built-ins, recognizes unchanged older installs and
refreshes definitions that shipped with a previous version. When an edited or
personal duck already owns the ID, it keeps its history and room links. The built-in
gets a separate stable ID. Use **Customize a copy** to edit a built-in's behavior.
Membership is controlled independently in each channel.

In a personal local marketplace folder, `addOnFirstStart: true` only requests
one initial install. Future changes to those files are applied through **Update**.
A local file cannot make a duck a protected built-in.

## Adding a new kind of file

`plugins/market/src/definitions/reader.ts` holds one reader per `kind`. A new kind — a skill, a
channel template — is one reader added to that table. The folder source, the marketplace and the
settings page do not change.

A plugin can also bring its own marketplace: it registers a `marketSources` entry, and the core
lists it beside the others.
