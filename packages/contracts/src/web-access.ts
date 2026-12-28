import { z } from "zod"

const source = z.enum(["unset", "saved", "environment", "disabled"])
export type LoginSource = z.infer<typeof source>

const methods = { mode: z.literal("token"), password: z.boolean(), google: z.boolean() }
const settings = z.strictObject({ password: source, username: z.string().optional(), google: source })

/** Only the token operator sees deployment settings. A signed-in browser receives
 * an ephemeral socket credential bound to its HttpOnly cookie. */
export const webSessionReply = z.discriminatedUnion("authenticated", [
  z.strictObject({ ...methods, authenticated: z.literal(false) }),
  z.strictObject({
    ...methods, authenticated: z.literal(true), token: z.string().min(1),
    method: z.enum(["token", "password", "google"]), identity: z.string().optional(),
    settings: settings.optional(),
  }),
])
export type WebSessionReply = z.infer<typeof webSessionReply>

export function loginName(value: string | undefined) {
  if (typeof value !== "string" || !value.isWellFormed() || /\p{Cc}/u.test(value)) return
  const name = value.trim()
  if (/^.{1,80}$/su.test(name)) return name
}

export function validPassword(value: string | undefined): value is string {
  return typeof value === "string" && value.isWellFormed() && /^.{15,256}$/su.test(value) && /\S/u.test(value)
}
