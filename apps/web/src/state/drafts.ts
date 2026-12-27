import { createMessageDrafts } from "@duck/client/drafts"
import { useReducer, useState } from "react"

import type { Core } from "../connection/use-core"

export function useMessageDrafts(
  roomId: string | undefined, request: Core["request"], flush?: (paths: string[]) => Promise<boolean>,
) {
  const [, redraw] = useReducer((version: number) => version + 1, 0)
  const [drafts] = useState(() => createMessageDrafts(redraw))
  return drafts.inRoom(roomId, async payload => {
    const files = payload.refs?.flatMap(ref => ref.kind === "file" ? [ref.id] : []) ?? []
    if (flush && files.length && !await flush(files)) {
      return { ok: false, error: { code: "stale", message: "Review the file in Files before sharing it." } }
    }
    return request("message.post", payload)
  })
}
