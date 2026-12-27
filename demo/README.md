# Demo

Small exercises for trying ducks on, and the tests that check how the ducks behave.

| Folder | What it is |
|---|---|
| `cpp/two-number-sum` | The exercise in C++: `make test` |
| `rust/two-number-sum` | The same in Rust: `cargo test` |
| `python/two-number-sum` | The same in Python: `python3 -m unittest` |
| `tests/` | Duck tests, run with [promptfoo](https://www.promptfoo.dev) |

Each exercise starts from a solution that works and is deliberately naive (it compares every
pair), so there is something for a student to improve and for a test to change.

## Running the duck tests

The tests talk to the app that is running, through its own command line, and use real models.

```sh
bun run dev                      # in the repository root: the app must be running
cd demo/tests && bun install     # once
bun run test -- -c cpp-tutor.yaml
bun run view                     # the results, in a browser
```

A test opens a channel of its own, named `test-…`, and works on a copy of the exercise folder
that is deleted when the run ends. The channel stays, so a failed test can be read in the app.
The judge is a model promptfoo calls itself. `cpp-tutor.yaml` names it (`google:gemini-flash-latest`),
and it needs that provider's key in the environment as `GOOGLE_API_KEY`.

| File | What it is |
|---|---|
| `tests/*.yaml` | One test file each: the ducks in the channel, and the steps |
| `tests/provider.ts` | How promptfoo talks to ducks: channel, copy of the folder, send or change, wait |
| `tests/answered.ts` | The check for which ducks answered a step |
| `tests/ducc.ts` | One call to the running app's command line |
