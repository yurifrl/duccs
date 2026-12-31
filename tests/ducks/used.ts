/**
 * Passes when the ducks called every named tool while answering the step.
 *
 *   assert:
 *     - type: javascript
 *       value: file://used.ts
 *       config: { tools: [canvas_create] }
 */
export default function used(
  _output: string,
  context: { config?: { tools?: string[] }; providerResponse?: { metadata?: { tools?: string[] } } },
) {
  const called = context.providerResponse?.metadata?.tools ?? []
  const missing = (context.config?.tools ?? []).filter((tool) => !called.includes(tool))
  const said = called.length === 0 ? "no tool was called" : `called ${called.join(", ")}`
  return {
    pass: missing.length === 0,
    score: missing.length === 0 ? 1 : 0,
    reason: missing.length === 0 ? said : `${said}; not called: ${missing.join(", ")}`,
  }
}
