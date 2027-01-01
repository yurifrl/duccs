# Duck tests

Tests of how ducks behave, run with [promptfoo](https://www.promptfoo.dev) against real models.
Each `cases/*.yaml` puts some ducks in a channel of their own, or opens a direct message with one, and
walks through steps: send a message or change a file, then check who answered, which tools ran, and
whether a judge model agrees that the reply matches the description.

```sh
task test:ai                                  # every test
task test:ai -- cpp-tutor syntax-helper       # the files named
bun run --cwd tests/ducks view                # the results, in a browser
```

Nothing has to be running: the tests start an app of their own on a data folder of their own
(`tests/ducks/.ducc`), so your channels are never touched. Each run empties it first, so the ducks
tested are the ones in the repository now. To read the last run's channels, open that folder from
the repository root: `DUCK_DATA_DIR=$PWD/tests/ducks/.ducc bun run dev`.

A step fails with the provider's reason when a duck's turn fails, so an unreachable model never
reads as a duck that chose to stay quiet.

The judge is `google:gemini-flash-latest` (set `DUCC_JUDGE` to use another); it takes its key from
`GOOGLE_API_KEY` or `GEMINI_API_KEY`. The tests do not read your settings, so the ducks run on the
[default model](../../README.md#provider-keys), with the key from the environment or the system key store.

## Writing one

```yaml
providers:
  - id: file://../provider.ts
    config:
      name: my-test                       # the channel is named test-<name>-<time>
      ducks: [duck, syntax]               # who is in it
      kind: channel                       # optional: direct talks to the one duck in its direct message
      workspace: demo/python/two-number-sum  # optional: copied, then watched and shared
      wake: [duck]                        # optional: who a save wakes; all of them by default

prompts: ["{{send}}"]

evaluateOptions:
  maxConcurrency: 1                       # the steps share the channel, so they run in order

tests:
  - description: a plain question
    vars: { send: "What does & mean here?" }
    assert:
      - type: javascript
        value: file://../answered.ts      # exactly these ducks answered; [] means nobody
        config: { ducks: [duck] }
      - type: llm-rubric
        value: Explains references in one or two sentences.

  - description: a save
    vars:
      change: { file: solution.py, find: "enumerate(numbers):", replace: "enumerate(numbers[1:]):" }
    assert:
      - type: javascript
        value: file://../used.ts          # these tools were called
        config: { tools: [post_block] }
```

| File | What it is |
|---|---|
| `cases/` | The tests, one file per duck, one for who answers and one for direct messages |
| `run.ts` | Starts the tests' app, runs the files, prints each step |
| `provider.ts` | How promptfoo talks to ducks: channel, copy of the folder, send or change, wait |
| `answered.ts`, `used.ts` | The checks for who answered and which tools ran |
| `ducc.ts` | One call to the app's command line |
