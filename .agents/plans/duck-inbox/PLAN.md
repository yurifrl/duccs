---
title: duck legion — pair-programming with a legion of rubber ducks
description: A slack like chat with a bunch of rubber ducks (agents) that will help you and provide guidence without giving you the answers but giving rich visualizations interacting with you in messages and writing canvas and examples to help you grasp complex concepts and break down problems always nudging you never giving the answers allowing space for you to think and arrive in your on conclusions.
---

# Duck Legion

Duck Legion gives you a interface with a bunch of helpfull ducks that will talk to you and help you think, ducks are very smart but theynever give you the answers directly. They create visualizations, diagrams, and interactive examples to help you understand concepts on your own terms, by definition they can read your code but they never write.

# Mock

Mock describes general guidence, ui styling not to be followed

# Stack

tauri, react, tamagui, bun

System design is in `ARCH.md`.

# Requirements

- **The interface comes first.** The product lives or dies on the interface and its rendered elements:
  how visual it is and what it can show.
- **Read-only is the concept, not a hard rule.** It is what the product says and sells, and it is held
  by the ducks' prompts. No guardrails or sandboxes. The interface itself can open files and edit them.
- **Saving for later.** The explainer's goal is to consolidate ideas, and that output can be saved for
  future reference. An Obsidian integration, like OpenBot's, is one way to do it.
- **Duck tools render into the interface** (messages, canvas), not into the user's project files.
- **Prompts carry the behavior**, so there must be a way to write duck prompts and iterate on them.
- **Ducks are a complete agent harness**, skills included, with their own file system to build in.
- **Canvases**: json-render and OpenUI, both, plus HTML.
- **Marketplace**: a ducks marketplace, featured skills, and installing any skill from its source.
- **Examples, not deliverables**: unseel (https://unseel.com/) and anatomy
  (https://github.com/wheresryan22/anatomy) show what the system must make possible. Nothing about
  them is hardcoded or built for them. The product is the duck creation system and the marketplace
  system; Yuri will use those to create the unseel duck himself.
- **Two ways to run**: as the Tauri desktop app, and as a web app served by the same core process.
- **Model keys** work as in omp: read from the system environment, or entered on a config page.
- **Full feature.** No reduced first version.

# Done means

I change a file, and within a few seconds I get a notification that ducks reacted to the change, with
rendered elements, and I can chat with them there.

# Decided

- **The agent (duck) is the smallest unit, and the system is plugin-first.**
  - An agent does not need to be an AI agent. An agent can be programmatic, imperative code: one that
    watches files, one that watches a whole folder.
  - The core is thin, and everything is extendable. The system revolves around plugins and extensions,
    in the way pi handles extensions.
  - The core's internal interfaces are hooks. The core offers a hook (for example file search), and
    agents plug into it.

- **The core is detached from any interface.** The React interface is one client of it. A terminal
  interface (TUI) may be added later as another client, without changing the core.
- **Everything is a duck.** Some ducks are not AI. The file watcher is a system duck made of code: it
  has the file-watching logic and writes the edit card when a watched file is saved.
- **One kind of duck.** "Blind" (one instruction in, one message out) is a setting in the duck sheet.
- **Window closed:** nothing runs. Ducks catch up on changes when the app is reopened.
- **Canvas renderer:** one per duck, picked in the duck sheet (json-render or OpenUI).
- **Prompt iteration offers all four:** see the full prompt a duck receives; try a prompt against a
  recorded file change before saving; version history with rollback; a record of why a duck did or
  did not react to a change.
- **unseel is a duck, not a skill.** It is an example of a different type of duck: it knows what is on
  a website (unseel.com) and, when the opportunity arises, shows a page from it in an HTML tab or in
  an HTML message, inside a frame. anatomy is a featured skill. Checked on 2026-12-06: unseel.com sends no
  header that forbids showing it in a frame (no `X-Frame-Options`, no `frame-ancestors`). Not yet
  tested in the running app.
- **Messages and tabs.** A duck expresses itself in two places: a rich message in the chat, or a tab.
  - Tabs have types (canvas with json-render, canvas with OpenUI, HTML, and so on). The type says what
    the tab can show.
  - Some ducks manage tabs. The default is one duck, one tab; a duck can be given more.
  - A message can also be json-render, OpenUI or HTML. A message stays within the message design; a
    canvas tab is where a duck expresses itself freely.
  - The same content can go in either place. Example: `https://unseel.com/embed/cs/red-black-vs-avl`
    shown in a frame, in a message or in an HTML tab.
- **A "website duck" is not a special kind of duck.** It is a duck that knows a site and shows its
  embed pages through the HTML type.
- **Who reacts to a save: both ways, no compromise.** A duck can declare what it cares about and
  react by itself. There can also be orchestrator ducks. Every duck describes what it can do, the way
  a skill does, so an orchestrator knows when to call one or another.
- **A skill is a skill.** One skill definition. It is installed in the system and becomes available
  to agents. Ducks have skills.
- **Ducks install once for the whole app**, and are then added to the rooms you want.
- **Routines:** a saved instruction plus any trigger (a schedule, a file change, a comment).
- **Publishing:** decided later. Install from a link is built now.
- **Code plugins:** yes, the marketplace carries plugins that contain code, alongside ducks and skills.
- **Saving for later:** markdown files written into a folder the user chooses. Pointing it at an
  Obsidian vault makes it the Obsidian integration.
- **Notification:** a mark inside the app only (unread dot on the room and tab). No system notification.
- **Web app reach:** not a design topic. Just start the app.
- **File editing:** a simple markdown view in the interface; saving writes the file. Nothing more.
- **Blind ducks remember.** One conversation per duck per room, kept by the durable engine.
- **Canvas history:** whole canvas only (v1, v2, v3).
- **Skill scripts** run with Bun acting as Node.
- **Runtime and interface:** Bun core, no Node fallback; React with Tamagui; Tauri app and served web
  app; OpenUI through its official React renderer.
- **No guardrails:** no sandbox, no permission or approval machinery.

## Interface decisions (Yuri, 2026-12-07)

- **Channels, not chats.** The list is called channels.
- **A channel's ducks are managed in the channel**, in a column on its right: who is there, add, remove.
  The library never adds a duck to a channel.
- **A new channel starts with the ducks that are enabled.** A duck is switched on or off in the library.
- **A duck's config never names a file.** Which files are watched is set in the channel. A duck only
  says whether it reacts to file changes, and optionally which file types.
- **Editing a duck from the library takes the whole page.** The side sheet is for opening a duck from a
  channel. The prompt is the most important input: a proper markdown editor, not a plain text box.
- **Tab names are set in the duck's config.** A tab is not named after its type.
- **A tab appears only once its duck has something to show there** (2026-12-07): the duck's tool call
  creates it. Adding a duck to a channel creates no tab.
- **System ducks are a different kind from normal ducks** (2026-12-07). A system duck is part of the
  app, shipped by a plugin; the file watcher is one. It is in every channel and cannot be removed, it
  cannot be switched off, and its tabs are there from the moment the channel exists. The interface
  lists system ducks apart from yours.
- **Adding a file or folder to a channel posts one message saying so** (2026-12-08), and nothing for
  what is already in it. Only a later save is a change.
- **No horizontal scrolling.** Words fit the screen; a long path is shortened or wrapped.
- **A channel's name and tabs stay at the top while the log scrolls**, and the ducks column beside it
  is opaque.
- **Settings live in `~/.config/ducc`** (2026-12-08). By default nobody needs to open it: everything
  in it can be done in the interface.
- **A duck can be defined as a YAML file.** The ducks the app starts with are YAML files in the
  repository. A person adds their own in a folder inside the config folder, and can add more
  folders on the settings page. A folder of these files is a marketplace.
- **Whether a duck is added on first start is a setting in its own definition** (2026-12-08), not a
  property of where the file lives.
- **A duck can have as many capabilities as it wants**, including more than one canvas renderer. This
  replaces the earlier "one canvas renderer per duck".
- **Debug controls live in one small round floating button** that is clearly not part of the layout,
  with its options shown on hover. Nothing for debugging sits in the layout.
- **Copy, do not invent.** Screens are ported from `mock.html` and from products worth copying, and
  each is looked at in the browser before it is called done.

# Open points

None.

# Spikes

**Done 2026-12-06 — pi-durable on Bun: works.** pi-durable 1.8.0 runs unmodified on Bun 1.4.4 with its
shipped SQLite adapter (Bun provides `node:sqlite`); no adapter of ours is needed. Passed: a tool turn,
`kill -9` and resume, park and signal across a restart, partial output through watch, and a compiled
single binary. Not covered: a real model provider over the network. Evidence and commands:
`poc/spike-pi-durable-bun/RESULT.md`. Spikes 1 and 2 in the table below are covered by it.

Each has a pass/fail check.

| # | Spike | Pass when |
|---|---|---|
| 1 | pi-durable on Bun with a `bun:sqlite` adapter | A turn with a tool call survives `kill -9` and resumes. |
| 2 | Park and resume | `ask_user` parks, the process restarts, an answer from the interface resumes the same call. |
| 3 | OpenUI in the React app | One catalog component renders from OpenUI Lang with the official React renderer, and an edit merges by name. |
| 4 | One catalog, two renderers | One Zod component definition produces a working json-render catalog and OpenUI library. |
| 5 | Published page in Tauri on macOS | A multi-file page with WebGL, served by the page server, runs in the frame, posts a comment through the bridge, and cannot call Tauri or the network. |
| 8 | Featured skill from the marketplace | From a fresh install, adding featured anatomy with its starter duck shows the live preview, installs at the pinned commit, and the duck is usable in a room. |
| 7 | A real skill end to end | A duck with anatomy attached builds a figure in `/work` using `bash`, publishes it, and it renders. |
| 6 | Two ducks, one room | `@mention` wakes one duck; `ask_duck` from the owner wakes another; both answers land in the room log in order. |
