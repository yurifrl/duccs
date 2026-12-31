import { createHash } from "node:crypto"
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose"
import { z } from "zod"

const verifiedEmail = z.string().toLowerCase().max(254).pipe(z.email())
const googleConfiguration = z.strictObject({
  clientId: z.string().trim().max(512).regex(/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/),
  clientSecret: z.string().trim().min(1).max(1024).regex(/^[!-~]+$/),
  allowedEmails: z.array(z.string().trim().pipe(verifiedEmail)).min(1).max(100),
})

export type GoogleConfiguration = z.infer<typeof googleConfiguration>

export function parseGoogle(value: unknown): GoogleConfiguration {
  const result = googleConfiguration.safeParse(value)
  if (!result.success) throw new Error("Invalid Google OAuth client or email allowlist.")
  return result.data
}

export function signInOptions(env: Readonly<Record<string, string | undefined>>) {
  const mode = env.DUCC_AUTH_MODE
  if (mode !== undefined && mode !== "token" && mode !== "auto") {
    throw new Error("DUCC_AUTH_MODE must be auto or token.")
  }
  const enabled = env.DUCC_GOOGLE_ENABLED
  if (enabled !== undefined && enabled !== "true" && enabled !== "false") {
    throw new Error("DUCC_GOOGLE_ENABLED must be true or false.")
  }
  const tokenOnly = mode === "token"
  if (tokenOnly && enabled === "true") {
    throw new Error("Remove DUCC_AUTH_MODE=token before enabling Google login.")
  }
  const google = enabled === "true" ? parseGoogle({
    clientId: env.DUCC_GOOGLE_CLIENT_ID,
    clientSecret: env.DUCC_GOOGLE_CLIENT_SECRET,
    allowedEmails: env.DUCC_ALLOWED_EMAILS?.split(","),
  }) : undefined
  // Only an explicit environment opt-in or completed Settings setup can enable SSO.
  return { tokenOnly, google, allowGoogleSetup: !tokenOnly && enabled === undefined }
}

export interface GoogleChallenge {
  client: GoogleConfiguration
  redirect: string
  state: string
  nonce: string
  verifier: string
}

export function googleLogin({ client, redirect, state, nonce, verifier }: GoogleChallenge) {
  const login = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  login.search = new URLSearchParams({
    response_type: "code", scope: "openid email", client_id: client.clientId,
    redirect_uri: redirect, state, nonce, prompt: "select_account",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString()
  return login.href
}

export type Identify = (challenge: GoogleChallenge, code: string) => Promise<string>

/** Trust only Google's signed ID token. An access or refresh token is never retained. */
export function googleIdentity(
  keys: JWTVerifyGetKey = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
  exchange: (request: Request) => Promise<Response> = request => fetch(request),
): Identify {
  return async ({ client, redirect, nonce, verifier }, code) => {
    const response = await exchange(new Request("https://oauth2.googleapis.com/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: client.clientId, client_secret: client.clientSecret,
        code, code_verifier: verifier, redirect_uri: redirect,
      }),
    }))
    if (!response.ok) throw new Error("Google authorization failed.")
    const { id_token } = z.object({ id_token: z.string() }).parse(await response.json())
    const { payload } = await jwtVerify(id_token, keys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"], audience: client.clientId,
      algorithms: ["RS256"], requiredClaims: ["sub", "iat", "exp", "nonce"], maxTokenAge: "10m",
    })
    const email = verifiedEmail.safeParse(payload.email)
    if (payload.nonce !== nonce || payload.email_verified !== true || !email.success ||
      typeof payload.sub !== "string" || !payload.sub.trim() || (payload.azp !== undefined && payload.azp !== client.clientId) ||
      (Array.isArray(payload.aud) && payload.aud.length > 1 && !payload.azp)) {
      throw new Error("Unverified Google identity.")
    }
    return email.data
  }
}
