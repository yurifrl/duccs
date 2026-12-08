# Duck files and the marketplace

A duck can be made in the interface. It can also be a file. Files are optional: nothing here is
needed to use the app.

## Where things live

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
addOnFirstStart: false    # optional; true adds it to the library by itself, once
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
caresAbout:
  - "**/*"                # reacts to file changes
tabs:
  names:
    canvas.json-render: walkthrough
market:                   # optional; what its marketplace card shows
  tagline: One question per change.
  author: you
  tags: [review]
```

A field the file may not have, or a `kind` nothing reads, is refused with the file's path and the
field's name on the core's log; the file is left out of the marketplace until it is fixed.

## Adding a marketplace

A marketplace is a folder of these files. Add a folder under **settings → duck files**, or list it
in `settings.json`:

```json
{ "definitionFolders": ["~/team-ducks"] }
```

When two folders define the same id, yours wins over an added folder, and both win over a duck the
app ships.

## The ducks the app starts with

A file that says `addOnFirstStart: true` is added to the library by itself, once, the first time
the app sees it. That is the only thing that decides it: the seven files in
`plugins/market/definitions/ducks/` say so, and a file of yours can say so too. A file that says
nothing waits in the marketplace until you add it.

A later change to a file does not overwrite your duck; **update** on its marketplace row does.

## Adding a new kind of file

`plugins/market/src/definitions/reader.ts` holds one reader per `kind`. A new kind — a skill, a
channel template — is one reader added to that table. The folder source, the marketplace and the
settings page do not change.

A plugin can also bring its own marketplace: it registers a `marketSources` entry, and the core
lists it beside the others.
