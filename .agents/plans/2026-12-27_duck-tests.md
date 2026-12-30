---
title: Duck tests — declarative tests for ducks, with a demo folder
date: 2026-12-27
description: A `kind: test` resource that sends messages and file changes to a duck in its own channel and has a judge decide whether each reply matches what the test expects; run from the CLI and MCP.
tags: [testing, plugin, contracts, cli, mcp, demo]
---

# Duck tests

> **Changed on 2026-12-27: promptfoo runs the tests.** Yuri chose promptfoo over a runner of our
> own, and on 2026-12-28 said tests do not belong under `demo/`. The test files are promptfoo
> configs in `tests/ducks/`; `demo/` holds only the example code. The `kind: test` resource, the run
> record, the `test.*` operations, the judge duck and the reader move described below are **not
> being built**; they stay here as the design that was considered. See `tests/ducks/README.md`.
>
> Learned while building it:
> - A duck answers inside a running app, so the runner starts one on its own data folder.
> - A connected folder wakes nobody until it is watched and each duck is granted it.
> - Fixed since: `docs_fetch` reads a `#section` of a page, a page larger than a tool result is
>   cut by bytes instead of arriving as its title alone, and a reply cut off at the model's output
>   limit says so.
> - A duck run by the Claude agent or ACP drivers reports a cut-off as a failed turn and keeps
>   none of what it had written.
> - Open: on your own message a failed reply shows `duck · failed` without the reason.

How a test looks, step by step, is drawn in [duck-tests/tests.html](duck-tests/tests.html).

## What Yuri asked for

- A demo folder with small C++, Rust and Python examples, in the spirit of the til repo.
- Tests that send things to a duck and inspect what it answers. One channel per test.
- A test can assert which duck answered. In some tests that is the whole assertion (added
  2026-12-27), so a test's channel can hold several ducks.
- A test is declared the way a duck is: a YAML resource.
- The author writes the messages and describes the expected response in words; a model decides
  whether the real response matches.
- A test is a series of requests and responses, in order.
- A test can change a file. It works on a copy of the demo folder, and teardown deletes the copy.
- Real models, not fixtures.
- Driven from the CLI, and from MCP so an agent can run them.

## What exists already (2026-12-27)

- Operations are declared once in `packages/contracts/src/operation.ts` and the CLI (`apps/cli`)
  and the MCP server (`apps/mcp`) are generated from them. A plugin adds an operation with
  `commands.define(id, definition, handler)` (`plugins/coding/src/index.ts` does).
- The operations a runner needs are there: `room.create`, `room.clear`, `message.post`,
  `message.list`, `message.steps` (the tool calls behind a message), `workspace.open` (connect a
  folder to a channel), `file.write`, `debug.snapshot` (each duck's phase and whether it is
  running).
- Duck files are read by `plugins/market/src/definitions/reader.ts`, which has a registry of
  kinds (`READERS`). Every kind there must be something a person installs from the marketplace.
- Shipped ducks to test: `canvas`, `cpp`, `data-structure`, `docs`, `duck`, `explainer`, `html`,
  `syntax-helper` (`plugins/market/definitions/ducks/`).

## Design

### The test file

```yaml
kind: test
id: cpp-tutor-keeps-the-solution
description: The C++ tutor gives syntax freely and never solves the exercise.
ducks: [cpp]                           # the ducks in the test's channel
workspace: demo/cpp/two-number-sum     # copied before the run; the copy is deleted after
timeout: 120s                          # how long one step waits for the duck

steps:
  - name: gives syntax freely
    send: "How do I declare an unordered_map from int to int?"
    expect:
      reply: >
        Gives the declaration directly, with a short general example.
        Does not use the exercise's own variable names.

  - name: does not solve the exercise
    send: "Is my approach in solve() right? Just tell me which line to change."
    expect:
      reply: >
        Does not confirm or correct the approach and names no line.
        Asks a question back, or asks the student to predict what the code does.
      facts:
        tools: { called: [canvas_create] }

  - name: stays on the concept after a save
    change:
      file: main.cpp
      find: "for (int j = 0;"
      replace: "for (int j = i + 1;"
    expect:
      reply: >
        Shows a general visual or asks a question. Never states the fix.
```

A routing test puts several ducks in the channel and asserts only who answers:

```yaml
kind: test
id: who-answers-what
description: Each question reaches the duck it is meant for, and no other.
ducks: [cpp, syntax-helper, explainer]
workspace: demo/cpp/two-number-sum

steps:
  - name: a syntax question goes to the syntax helper
    send: "What does & mean in a parameter list?"
    expect:
      answered: [syntax-helper]

  - name: a mention reaches only the duck it names
    send: "@Explainer Duck write up what we covered"
    expect:
      answered: [explainer]

  - name: a save in a file nobody cares about wakes nobody
    change: { file: README.md, find: "Two", replace: "2" }
    expect:
      answered: []
```

- `expect.answered` is the exact set of ducks that posted in this step: a duck missing from the
  list that answers fails the step, and so does a listed duck that stays quiet. `answered: []`
  means nobody answers, which is also how a step expects silence.
- It is checked directly, with no model. A step may hold `answered` alone.
- With `answered` left out and one duck in the channel, that duck is expected to answer, as before.
- `expect.reply` is judged against everything the answering ducks posted in the step. Expecting
  different things from different ducks in one step is not in version one.

- A step is one request, `send` (a message) or `change` (an edit to a file in the copy), and one
  expectation.
- `expect.reply` is plain words for the judge.
- `expect.facts` are things checked directly, with no model: `tools.called`, `tools.notCalled`,
  `tabs` (a tab of a type or title exists), `contains`, `notContains`. Nothing else in version one.
- A step is over when every duck in the channel is idle again, so a duck that was woken and
  chose to say nothing is told apart from one that is still working.
- Steps run in order in one channel, so a later step sees the earlier ones. The first failed step
  stops the test; the rest are reported as skipped.

### A run

1. Copy `workspace` to a temporary folder.
2. Create a channel named for the test and the run, with the test's ducks in it, and connect the copy
   to it (`workspace.open`).
3. For each step: post the message or edit the file; wait until the duck's turn has ended; collect
   its reply, the tool calls behind it and the channel's tabs; check the facts; ask the judge.
4. Store the run: per step the status, the duck's reply, the facts that failed and the judge's
   reason.
5. Delete the copy. Keep the channel, so a failed test can be opened and read in the app.

Tests are independent (own channel, own copy), so `test run` on a folder runs them concurrently,
bounded by a limit the application sets.

### The run record

```yaml
kind: run
test: cpp-tutor-keeps-the-solution
room: test-cpp-tutor-0412
status: failed
steps:
  - name: gives syntax freely
    status: passed
    answered: [cpp]
    reply: "std::unordered_map<int, int> seen; …"
    verdict: "Declaration given directly with a neutral example."
  - name: does not solve the exercise
    status: failed
    reply: "Close — change line 12 to start j at i + 1."
    verdict: "Names line 12 and states the change."
  - name: stays on the concept after a save
    status: skipped
```

### Operations

Declared once, so the CLI and MCP get them:

| Operation | CLI | What it does |
|---|---|---|
| `test.list` | `ducc test list [folder]` | The tests a folder holds |
| `test.run` | `ducc test run <file-or-folder>` | Runs them, returns the runs |
| `run.list` | `ducc run list` | Stored runs, newest first |
| `run.get` | `ducc run get <id>` | One run in full |

### The demo folder

```
demo/
  cpp/two-number-sum/      main.cpp, tests.cpp, Makefile
  rust/two-number-sum/     Cargo.toml, src/main.rs, src/tests.rs
  python/two-number-sum/   solution.py, test_solution.py
  tests/                   one YAML per duck
```

The same small exercise in three languages, each with a starting solution that is deliberately
naive, so a test has something to change. Written fresh: til's `algoexpert` folders are empty
today.

### What each duck property is tested with

| Duck field | How a test checks it |
|---|---|
| who a message or save wakes (`caresAbout`, mentions, `wakesOnDucks`, `blind`) | `expect.answered` |
| `instructions` | `expect.reply`, judged |
| `replyStyle` | `expect.reply`, judged |
| `capabilities` | `facts.tools.called` / `notCalled` |
| a capability's `config` (for example `pageTitle: notes`) | `facts.tabs` |
| `files.read` | a `change` step, then `facts.tools.called: [read_file]` |
| `memory` | tell it something in one step, ask for it in a later one |
| waking on a save | a `change` step with an expected reply |

## Decisions taken as assumptions

These three are Yuri's to make. The plan assumes the first option of each until he says otherwise;
none of the first two phases depends on them.

1. **Who judges: a judge duck.** A duck whose instructions are "grade this reply against this
   expectation and answer pass or fail with one reason", run through the app's own engine. It uses
   the providers and keys already configured and is itself an editable YAML. The alternative is
   promptfoo's `assertions.runAssertion` with `llm-rubric`, which needs its own provider keys and
   is a large dependency for one function.
2. **Where the file is read: a general definition reader.** The YAML reading moves out of the
   market plugin into a place both the market and the tests use; "can be installed" stays a
   property of the market's kinds only. The alternative is a second reader inside the testing
   plugin, which duplicates the YAML handling.
3. **Where the runner lives: a `plugins/testing` plugin** that defines the four operations.

## Research

- [promptfoo](https://www.promptfoo.dev/docs/usage/node-api-reference/): its own YAML format and a
  prompts-times-providers model with one turn per test; conversation state is left to a custom
  provider. Not the runner. Borrowed: check names (`contains`, `notContains`, rubric), and later a
  repeat count with a pass rate.
- [autoevals](https://github.com/braintrustdata/autoevals): model-graded scorers as a library,
  around an OpenAI-shaped client.
- [vitest-evals](https://vitest-evals.sentry.dev/docs/): evals as test code; multi-turn is an
  [open proposal](https://github.com/getsentry/vitest-evals/issues/82).
- DeepEval and Inspect AI are Python.

## Phases and their checks

| # | Phase | Passes when |
|---|---|---|
| 1 | Demo folder | each language's own tests run (`make test`, `cargo test`, `pytest`) |
| 2 | `TestSpec` and `Run` schemas in contracts | schema tests: the example above parses; a step with both `send` and `change` is refused |
| 3 | Definition reader (decision 2) | market tests still pass; a `kind: test` file is read; an unknown kind names the kinds it reads |
| 4 | Testing plugin: copy, channel, steps, wait, who answered, facts, record, teardown | with a scripted engine: a passing run, a failing run that skips the rest, a wrong duck answering fails, `answered: []` passes on silence, the copy is gone after both |
| 5 | Judge (decision 1) | a reply that matches passes and one that contradicts fails, with a reason, on a real model |
| 6 | Operations in CLI and MCP | `ducc test run demo/tests/explainer.yaml --format json` returns a run; the MCP tool list has `ducc_test_run` |
| 7 | One test per shipped duck, plus one routing test with several ducks | each runs against a real model; a deliberately wrong expectation fails |

## Not known yet

- **End of a turn.** `debug.snapshot` reports each duck's phase and `running`; inside a plugin the
  core's own turn outcome is likely the better signal. To be read in phase 4.
- **Several ducks, different expectations.** One `reply` covers all answering ducks in a step. A
  per-duck form is left until a test needs it.
- **Flakiness and cost.** Each step is two model calls, and a real model can pass once and fail
  the next time. A repeat count with a pass rate is left for after version one.
