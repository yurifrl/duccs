import { readDuckDefinition, type DuckSpec } from "@duck/contracts"

type ImportResult = { ok: true; spec: DuckSpec } | { ok: false; message: string }

const MAX_DEFINITION_BYTES = 1024 * 1024

/** Never send a local path to the host. Only the draft the person saves leaves the browser. */
export async function readDuckFile(file: File): Promise<ImportResult> {
  const extension = /\.(json|ya?ml)$/i.exec(file.name)
  if (!extension) return { ok: false, message: "Choose a JSON or YAML duck definition." }
  if (file.size > MAX_DEFINITION_BYTES) return { ok: false, message: "Choose a duck definition up to 1 MiB." }

  let document: unknown
  try {
    const text = await file.text()
    if (extension[1].toLowerCase() === "json") {
      document = JSON.parse(text)
    } else {
      const { parse } = await import("yaml")
      // A definition is plain data. Aliases could expand a small file or form cycles.
      document = parse(text, { maxAliasCount: 0, logLevel: "error" })
    }
  } catch {
    return { ok: false, message: "Couldn’t read the file. Check the JSON or YAML and remove any YAML aliases." }
  }
  try {
    const { spec } = readDuckDefinition(document, file.name.slice(0, extension.index))
    return { ok: true, spec }
  } catch {
    return { ok: false, message: "Check the duck definition. It needs a name, instructions and a valid ID or filename." }
  }
}
