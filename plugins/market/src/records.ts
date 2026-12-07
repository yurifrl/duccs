import { MarketEntryKindSchema, MarketEntrySourceSchema, type StatePort } from "@duck/contracts"
import { z } from "zod"

/**
 * What one install left behind (§9): the entry it came from, the commit it
 * pinned, and the name the host knows the installed thing by. The host writes
 * the `skill` and `plugin` documents itself, so this is only the map from a
 * catalog row back to what it put in place — durable, because an uninstall a
 * restart later still has to find it.
 */
export const InstallRecordSchema = z.object({
  entryId: z.string().min(1),
  kind: MarketEntryKindSchema,
  /** The name the host lists it under: a skill's folder, a plugin's id, a duck's id. */
  name: z.string().min(1),
  source: MarketEntrySourceSchema,
  /** The pinned commit the installed tree came from. */
  commit: z.string().min(1),
  installedAt: z.number().int().nonnegative(),
  /** The address a person pasted, when the install came from one (§9). */
  link: z.string().min(1).optional(),
  /** The skill folder it wrote, for a skill entry. */
  skill: z.string().min(1).optional(),
  /** The plugin id it wrote, for a plugin entry. */
  plugin: z.string().min(1).optional(),
  /** The duck id it created, for a duck entry. */
  duck: z.string().min(1).optional(),
})
export type InstallRecord = z.infer<typeof InstallRecordSchema>

/** The one key family a plugin keeps its install bookkeeping under (§2, §5). */
const PREFIX = "install/"

/** Where each install's record lives (§9): the host's state port, keyed by entry id. */
export interface Records {
  get(entryId: string): Promise<InstallRecord | undefined>
  save(record: InstallRecord): Promise<void>
  remove(entryId: string): Promise<void>
  all(): Promise<InstallRecord[]>
}

/**
 * The install records, over the host's own durable store (§2, §5, §9). Nothing
 * is kept in a file of the plugin's: the host owns durability, and a record
 * that cannot be parsed is a refusal rather than a silent fresh start.
 */
export function createRecords(state: StatePort): Records {
  return {
    async get(entryId) {
      const value = await state.get<unknown>(`${PREFIX}${entryId}`)
      if (value === undefined) return undefined
      const record = InstallRecordSchema.safeParse(value)
      if (!record.success) throw new Error(`the install record for ${entryId} is unreadable`)
      return record.data
    },

    async save(record) {
      await state.set(`${PREFIX}${record.entryId}`, record)
    },

    async remove(entryId) {
      await state.delete(`${PREFIX}${entryId}`)
    },

    async all() {
      const rows = await state.list<unknown>(PREFIX)
      const records: InstallRecord[] = []
      for (const row of rows) {
        const record = InstallRecordSchema.safeParse(row.value)
        if (!record.success) throw new Error(`the install record under ${row.key} is unreadable`)
        records.push(record.data)
      }
      return records
    },
  }
}

