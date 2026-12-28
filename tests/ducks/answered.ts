/**
 * Passes when exactly the named ducks answered in this step: a duck that answered and is not
 * named fails it, and so does a named duck that stayed quiet. `ducks: []` means nobody answers.
 *
 *   assert:
 *     - type: javascript
 *       value: file://answered.ts
 *       config: { ducks: [duck] }
 */
export default function answered(
  _output: string,
  context: { config?: { ducks?: string[] }; providerResponse?: { metadata?: { answered?: string[] } } },
) {
  const expected = [...(context.config?.ducks ?? [])].sort()
  const actual = context.providerResponse?.metadata?.answered ?? []
  const unexpected = actual.filter((duck) => !expected.includes(duck))
  const missing = expected.filter((duck) => !actual.includes(duck))
  const pass = unexpected.length === 0 && missing.length === 0
  const said = actual.length === 0 ? "nobody answered" : `${actual.join(", ")} answered`
  return {
    pass,
    score: pass ? 1 : 0,
    reason: pass
      ? said
      : [
          said,
          ...(unexpected.length ? [`not expected: ${unexpected.join(", ")}`] : []),
          ...(missing.length ? [`stayed quiet: ${missing.join(", ")}`] : []),
        ].join("; "),
  }
}
