import { createHash, createPublicKey, verify } from "node:crypto"
import { createReadStream } from "node:fs"

/**
 * Checks a file against the signature Tauri's signer wrote for it, the same way the desktop
 * app's updater does, so one key signs every update whatever installs it.
 *
 * The format is minisign's, wrapped in one more layer of base64. A key file is a comment line
 * and a line holding the algorithm, the key's id and the key. A signature file is a comment
 * line, a line holding the algorithm, the key's id and the signature of the file's BLAKE2b
 * digest, a trusted comment, and a second signature over the first one and that comment.
 */
const TRUSTED = "trusted comment: "
/** The signature is over the file's digest, not the file: the only kind this signer writes. */
const PREHASHED = "ED"
/** What precedes a raw Ed25519 key in the encoding a public key is imported from. */
const ED25519 = Buffer.from("302a300506032b6570032100", "hex")

function lines(wrapped: string): string[] {
  return Buffer.from(wrapped, "base64").toString("utf8").split("\n")
}

async function digest(file: string): Promise<Buffer> {
  const hash = createHash("blake2b512")
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest()
}

/** True when `signature` is `publicKey`'s signature of the file at `path`. Anything malformed is a no. */
export async function signedBy(publicKey: string, signature: string, path: string): Promise<boolean> {
  const [, keyLine] = lines(publicKey)
  const [, signedLine, trusted, sealLine] = lines(signature)
  if (!keyLine || !signedLine || !trusted?.startsWith(TRUSTED) || !sealLine) return false
  const key = Buffer.from(keyLine, "base64")
  const signed = Buffer.from(signedLine, "base64")
  const seal = Buffer.from(sealLine, "base64")
  if (key.length !== 42 || signed.length !== 74 || seal.length !== 64) return false
  if (signed.subarray(0, 2).toString("latin1") !== PREHASHED) return false
  if (!key.subarray(2, 10).equals(signed.subarray(2, 10))) return false
  const trustedKey = createPublicKey({ key: Buffer.concat([ED25519, key.subarray(10)]), format: "der", type: "spki" })
  const ofFile = signed.subarray(10)
  const comment = Buffer.from(trusted.slice(TRUSTED.length), "utf8")
  return verify(null, await digest(path), trustedKey, ofFile) &&
    verify(null, Buffer.concat([ofFile, comment]), trustedKey, seal)
}
