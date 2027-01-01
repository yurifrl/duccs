import { z } from "zod"

/**
 * The picture formats a message can carry, by file extension. This is the one list of them: an id
 * ends in its extension, so the type is read from the id and stored nowhere else.
 */
export const PICTURE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
} as const
export type PictureExtension = keyof typeof PICTURE_TYPES

export const PictureTypeSchema = z.enum(Object.values(PICTURE_TYPES))
export type PictureType = z.infer<typeof PictureTypeSchema>

/** `pic_<uuid>.<ext>`, made by the server. It names a file, so nothing outside this shape passes. */
export const PictureIdSchema = z.string().regex(
  new RegExp(`^pic_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(?:${Object.keys(PICTURE_TYPES).join("|")})$`),
)

export function pictureType(id: string): PictureType {
  const extension = PictureIdSchema.parse(id).split(".")[1] as PictureExtension
  return PICTURE_TYPES[extension]
}

/** The label a person's file had. It is shown and never becomes part of a path. */
export const PictureNameSchema = z.string().trim().min(1).max(255).regex(/^[^\p{Cc}/\\]+$/u)

/** What adding a picture answers. The name stays with the client until the message is posted. */
export const PictureSchema = z.object({ id: PictureIdSchema, mediaType: PictureTypeSchema })
export type Picture = z.infer<typeof PictureSchema>

/** One picture as a duck's turn receives it. */
export interface TurnPicture {
  readonly id: string
  readonly name: string
  readonly mediaType: PictureType
  readonly bytes: Uint8Array
}

/** Added to the turn's text for an agent that takes no pictures. */
export const PICTURES_NOT_SHOWN =
  "You cannot be shown the pictures attached to this message. If the answer depends on them, say so."
