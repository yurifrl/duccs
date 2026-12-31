import { beforeAll, describe, expect, test } from "bun:test"
import { generateKeyPair, SignJWT } from "jose"
import { googleIdentity, googleLogin, parseGoogle, signInOptions, type GoogleChallenge } from "./google-identity"

const client = {
  clientId: "fixture.apps.googleusercontent.com",
  clientSecret: "fixture-only",
  allowedEmails: ["reader@example.test", "admin@example.test"],
}

const challenge: GoogleChallenge = {
  client,
  redirect: "https://workspace.example.test/auth/callback",
  state: "opaque-state+/=",
  nonce: "fixture-nonce",
  // The S256 verifier and expected challenge in RFC 7636, Appendix B.
  verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
}

describe("production authentication configuration", () => {
  const env = {
    DUCC_GOOGLE_CLIENT_ID: client.clientId,
    DUCC_GOOGLE_CLIENT_SECRET: client.clientSecret,
    DUCC_ALLOWED_EMAILS: " Reader@Example.test, ADMIN@example.test ",
  }

  test("Google is off by default, including when a client is staged in the environment", () => {
    const defaults = { google: undefined, tokenOnly: false, allowGoogleSetup: true }
    expect(signInOptions({})).toEqual(defaults)
    expect(signInOptions({ DUCC_AUTH_MODE: "auto" })).toEqual(defaults)
    expect(signInOptions(env)).toEqual(defaults)
    expect(signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "false" })).toEqual({ ...defaults, allowGoogleSetup: false })
    expect(signInOptions({ DUCC_AUTH_MODE: "token" })).toEqual({ ...defaults, tokenOnly: true, allowGoogleSetup: false })
    expect(signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "true" })).toEqual({
      google: client, tokenOnly: false, allowGoogleSetup: false,
    })
  })

  test("rejects ambiguous flags and conflicting sign-in policies", () => {
    for (const mode of ["", "google", "AUTO", "token ", "auto,token"]) {
      expect(() => signInOptions({ DUCC_AUTH_MODE: mode })).toThrow("DUCC_AUTH_MODE must be auto or token.")
    }
    for (const value of ["", "0", "TRUE", "on"]) {
      expect(() => signInOptions({ DUCC_GOOGLE_ENABLED: value })).toThrow("DUCC_GOOGLE_ENABLED")
    }
    expect(() => signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "true", DUCC_AUTH_MODE: "token" }))
      .toThrow("Remove DUCC_AUTH_MODE=token")
  })

  test("explicit Google opt-in requires a complete client and allowlist", () => {
    for (const [key, value] of Object.entries(env)) {
      expect(() => signInOptions({ DUCC_GOOGLE_ENABLED: "true", [key]: value })).toThrow()
      expect(() => signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "true", [key]: undefined })).toThrow()
      expect(() => signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "true", [key]: "  " })).toThrow()
    }
  })

  test("rejects malformed clients, non-address allowlists, empty entries and unexpected setup fields", () => {
    for (const change of [
      { clientId: "fixture.apps.googleusercontent.com.invalid" },
      { clientSecret: "private value" },
      { clientSecret: "s".repeat(1025) },
      { allowedEmails: [] },
      { allowedEmails: ["*@example.test"] },
      { allowedEmails: ["@example.test"] },
      { allowedEmails: Array.from({ length: 101 }, (_, i) => `member${i}@example.test`) },
      { unexpected: true },
    ]) {
      expect(() => parseGoogle({ ...client, ...change })).toThrow("Invalid Google OAuth client or email allowlist.")
    }
    expect(() => signInOptions({ ...env, DUCC_GOOGLE_ENABLED: "true", DUCC_ALLOWED_EMAILS: "reader@example.test," })).toThrow()
  })
})

test("the Google login URL binds state, nonce, callback and S256 without disclosing the verifier or secret", () => {
  const url = new URL(googleLogin(challenge))
  expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: client.clientId,
    response_type: "code",
    scope: "openid email",
    redirect_uri: challenge.redirect,
    state: challenge.state,
    nonce: challenge.nonce,
    prompt: "select_account",
    code_challenge_method: "S256",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  })
  expect(url.href).not.toContain(challenge.verifier)
  expect(url.href).not.toContain(client.clientSecret)
})

describe("Google ID tokens with local signing keys and a fake exchange", () => {
  type Keys = Awaited<ReturnType<typeof generateKeyPair>>
  let trusted: Keys
  let other: Keys
  beforeAll(async () => {
    ;[trusted, other] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")])
  })

  const now = () => Math.floor(Date.now() / 1000)
  const sign = (override: Record<string, unknown> = {}, keys = trusted) => new SignJWT({
    iss: "https://accounts.google.com",
    sub: "fixture-subject",
    aud: client.clientId,
    iat: now(),
    exp: now() + 300,
    nonce: challenge.nonce,
    email_verified: true,
    email: "Reader@Example.test",
    ...override,
  }).setProtectedHeader({ alg: "RS256" }).sign(keys.privateKey)

  const identify = (body: object, status = 200) =>
    googleIdentity(async () => trusted.publicKey, async () => Response.json(body, { status }))(challenge, "test-code")

  test("the code exchange posts the original verifier and returns only the verified normalized email", async () => {
    const idToken = await sign()
    const run = googleIdentity(async () => trusted.publicKey, async request => {
      expect(request.url).toBe("https://oauth2.googleapis.com/token")
      expect(request.redirect).toBe("error")
      expect(request.method).toBe("POST")
      expect(request.headers.get("content-type")).toContain("application/x-www-form-urlencoded")
      expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
        grant_type: "authorization_code",
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code: "test-code",
        code_verifier: challenge.verifier,
        redirect_uri: challenge.redirect,
      })
      return Response.json({ id_token: idToken, access_token: "unused", refresh_token: "unused" })
    })
    expect(await run(challenge, "test-code")).toBe("reader@example.test")
  })

  test("the alternate Google issuer and multiple audiences need a matching authorized party", async () => {
    const token = await sign({ iss: "accounts.google.com", aud: ["other", client.clientId], azp: client.clientId })
    expect(await identify({ id_token: token })).toBe("reader@example.test")
  })

  test("an untrusted signature, a missing ID token or a failed exchange cannot authenticate", async () => {
    await expect(identify({ id_token: await sign({}, other) })).rejects.toThrow()
    await expect(identify({ access_token: "unused" })).rejects.toThrow()
    await expect(identify({ id_token: "malformed" })).rejects.toThrow()
    await expect(identify({ id_token: await sign() }, 400)).rejects.toThrow("Google authorization failed.")
  })

  const invalidClaims = {
    "wrong issuer": { iss: "https://accounts.google.com.invalid" },
    "wrong audience": { aud: "another-client" },
    "wrong authorized party": { azp: "another-client" },
    "multiple audiences without an authorized party": { aud: [client.clientId, "other"] },
    "multiple audiences with a different authorized party": { aud: [client.clientId, "other"], azp: "other" },
    "missing expiration": { exp: undefined },
    "expired token": { exp: now() - 1 },
    "missing issue time": { iat: undefined },
    "issue time beyond the ten minute limit": { iat: now() - 660 },
    "future issue time": { iat: now() + 300 },
    "missing nonce": { nonce: undefined },
    "wrong nonce": { nonce: "other-nonce" },
    "missing subject": { sub: undefined },
    "numeric subject": { sub: 42 },
    "blank subject": { sub: "  " },
    "missing email": { email: undefined },
    "empty email": { email: "" },
    "invalid email": { email: "invalid address" },
    "unverified email": { email_verified: false },
    "missing verification": { email_verified: undefined },
    "string verification flag": { email_verified: "true" },
  }
  for (const [reason, claims] of Object.entries(invalidClaims)) {
    test(`rejects a correctly signed token with ${reason}`, async () => {
      await expect(identify({ id_token: await sign(claims) })).rejects.toThrow()
    })
  }
})
