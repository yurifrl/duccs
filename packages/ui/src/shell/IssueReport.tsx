import { ISSUE_KINDS, ISSUE_TITLE_LIMIT, newIssueUrl, type IssueKind } from "@duck/contracts/issue"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Dialog } from "./Dialog"
import { Field, FIELD, LABEL, LINE, NOTE, PrimaryButton, Verb } from "./page-parts"
import { PromptEditor } from "./PromptEditor"
import { Segmented } from "./Segmented"

const KINDS = Object.keys(ISSUE_KINDS) as IssueKind[]

type Photo = { file: File; url: string }

/** What is left for the person to do on the issue page, once it is open. */
type Remaining = {
  /** The description a link could not carry, and whether the clipboard took it. */
  description?: { text: string; copied?: boolean }
}

export type IssueReportProps = {
  onClose: () => void
  /** Opens the issue page; how a page is opened is the app's to decide. */
  openPage: (url: string) => void
}

/**
 * A bug report or a feature request, filed on the repository's new-issue page under the person's
 * own name. A link carries the text but never a picture, so photos are held here only to be copied
 * into that page by hand. Nothing is uploaded or stored.
 */
export function IssueReport({ onClose, openPage }: IssueReportProps) {
  const [kind, setKind] = useState<IssueKind>("bug")
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [photos, setPhotos] = useState<Photo[]>([])
  const [remaining, setRemaining] = useState<Remaining>()
  const picker = useRef<HTMLInputElement>(null)
  const held = useRef(photos)
  held.current = photos
  const ready = title.trim() !== ""
  const writing = remaining === undefined

  useEffect(() => () => held.current.forEach((photo) => URL.revokeObjectURL(photo.url)), [])

  const add = (files: Iterable<File>) => {
    const added = [...files]
      .filter((file) => file.type.startsWith("image/"))
      .map((file) => ({ file, url: URL.createObjectURL(file) }))
    if (added.length > 0) setPhotos((now) => [...now, ...added])
  }

  const remove = (photo: Photo) => {
    URL.revokeObjectURL(photo.url)
    setPhotos((now) => now.filter((other) => other !== photo))
  }

  // The window, not the form: a paste with nothing focused still counts, and a file dropped beside
  // the dialog must not replace the app with the picture.
  useEffect(() => {
    if (!writing) return
    const paste = (event: ClipboardEvent) => add(event.clipboardData?.files ?? [])
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault()
    }
    const drop = (event: DragEvent) => {
      const files = event.dataTransfer?.files
      if (files === undefined || files.length === 0) return
      event.preventDefault()
      add(files)
    }
    window.addEventListener("paste", paste)
    window.addEventListener("dragover", over)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("paste", paste)
      window.removeEventListener("dragover", over)
      window.removeEventListener("drop", drop)
    }
  }, [writing])

  const submit = () => {
    if (!ready) return
    const { url, whole } = newIssueUrl({ kind, title: title.trim(), body })
    // Both happen inside the press, the copy first: opening a page takes the focus, and the
    // permission a press gives, away from this one.
    const copy = whole ? undefined : copyText(body)
    openPage(url)
    if (copy === undefined && photos.length === 0) {
      onClose()
      return
    }
    setRemaining(copy === undefined ? {} : { description: { text: body } })
    void copy?.then((copied) => setRemaining({ description: { text: body, copied } }))
  }

  return (
    <Dialog
      label="report a bug or ask for a feature"
      title="Report a bug or ask for a feature"
      width={560}
      onClose={onClose}
      footer={
        writing ? (
          <PrimaryButton label="open issue page" onPress={submit} disabled={!ready} />
        ) : (
          <PrimaryButton label="done" onPress={onClose} disabled={false} />
        )
      }
    >
      {remaining === undefined ? (
        <>
          <View alignSelf="flex-start">
            <Segmented
              label="kind of report"
              options={KINDS}
              value={kind}
              onChange={setKind}
              optionLabel={(option) => ISSUE_KINDS[option].name}
            />
          </View>

          <Field label="Title" required>
            <TextArea
              aria-label="issue title"
              value={title}
              onChangeText={setTitle}
              rows={1}
              maxLength={ISSUE_TITLE_LIMIT}
              autoFocus
              placeholder="What is wrong, or what is missing"
              style={{ resize: "none" }}
              onKeyDown={(event: { key: string; preventDefault: () => void }) => {
                if (event.key !== "Enter") return
                event.preventDefault()
                submit()
              }}
              {...FIELD}
            />
          </Field>

          <View flexDirection="column" gap={6} flexShrink={0}>
            <Text {...LABEL}>description</Text>
            <PromptEditor
              label="issue description"
              value={body}
              onChange={setBody}
              minHeight={120}
              placeholder="What happened, and what you expected"
            />
          </View>

          <View flexDirection="column" gap={8} flexShrink={0}>
            <Text {...LABEL}>photos</Text>
            <PhotoTiles photos={photos} action={(photo) => (
              <Verb label="remove" disabled={false} onPress={() => remove(photo)} />
            )} />
            <View flexDirection="row" alignItems="center" gap={8}>
              <Verb label="add photos" disabled={false} onPress={() => picker.current?.click()} />
              <Text {...NOTE}>or paste or drop them here</Text>
            </View>
            <input
              ref={picker}
              hidden
              multiple
              type="file"
              accept="image/*"
              aria-label="photo files"
              onChange={(event) => {
                add(event.currentTarget.files ?? [])
                event.currentTarget.value = ""
              }}
            />
          </View>
        </>
      ) : (
        <>
          <Text {...NOTE}>The issue page is open. Check it and submit it there.</Text>
          {remaining.description === undefined ? null : <Description {...remaining.description} />}
          {photos.length === 0 ? null : (
            <View flexDirection="column" gap={8} flexShrink={0}>
              <Text {...NOTE}>A link cannot carry pictures. Copy each one and paste it into the issue page.</Text>
              <PhotoTiles photos={photos} action={(photo) => <CopyImage photo={photo} />} />
            </View>
          )}
        </>
      )}
    </Dialog>
  )
}

/** The description the link left out: on the clipboard, or shown to be copied by hand. */
function Description({ text, copied }: { text: string; copied?: boolean }) {
  if (copied === undefined) return null
  if (copied) {
    return <Text {...NOTE}>The description is too long for a link. It is on your clipboard: paste it into the page.</Text>
  }
  return (
    <Field label="Description" hint="It is too long for a link and could not be copied. Copy it from here into the page.">
      <TextArea aria-label="description to copy" value={text} readOnly rows={8} {...FIELD} />
    </Field>
  )
}

function PhotoTiles({ photos, action }: { photos: readonly Photo[]; action: (photo: Photo) => ReactNode }) {
  if (photos.length === 0) return null
  return (
    <View flexDirection="row" flexWrap="wrap" gap={8}>
      {photos.map((photo) => (
        <View
          key={photo.url}
          width={112}
          alignItems="center"
          gap={4}
          padding={6}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={7}
          backgroundColor={palette.card}
        >
          <img src={photo.url} alt={photo.file.name} style={{ width: 98, height: 72, objectFit: "cover", borderRadius: 4 }} />
          <Text {...NOTE} {...LINE} maxWidth="100%">
            {photo.file.name}
          </Text>
          {action(photo)}
        </View>
      ))}
    </View>
  )
}

function CopyImage({ photo }: { photo: Photo }) {
  const [copied, setCopied] = useState<boolean>()
  const copy = async () => {
    try {
      // The item takes the picture as a promise, so the write starts inside the press (Safari).
      await navigator.clipboard.write([new ClipboardItem({ "image/png": asPng(photo) })])
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <>
      <Verb label="Copy image" disabled={false} onPress={() => void copy()} />
      {copied === undefined ? null : (
        <Text role="status" {...NOTE} color={copied ? palette.faint : palette.tra}>
          {copied ? "copied" : "could not copy"}
        </Text>
      )}
    </>
  )
}

/** The one picture format every clipboard takes. */
async function asPng({ file, url }: Photo): Promise<Blob> {
  if (file.type === "image/png") return file
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext("2d")!.drawImage(image, 0, 0)
  const { promise, resolve, reject } = Promise.withResolvers<Blob>()
  canvas.toBlob((blob) => (blob === null ? reject(new Error("the picture could not be converted")) : resolve(blob)), "image/png")
  return promise
}

/** Whether the clipboard took the text. A page served without https has no clipboard at all. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
