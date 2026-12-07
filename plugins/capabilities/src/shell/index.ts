import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { bash } from "./bash"

/** The `shell` capability: the one tool a duck runs commands with (§7). */
export const shellCapability: Capability = {
  id: "shell",
  description: "Run shell commands in the duck's /work folder.",
  configSchema: z.object({}),
  tools: [bash],
  promptSection: [
    "`bash` runs one command with `/bin/sh -c`, in /work. Every folder you were given is also an",
    "environment variable — `/work` is `$RUBBER_DUCK_WORK`, a skill's folder is",
    "`$RUBBER_DUCK_SKILLS_<NAME>` — so use those, not a guessed host path. `node` is Bun behind a",
    "shim, so a Node script runs as written. The output begins with its exit code: read that",
    "before the text, and keep a failing command's own message rather than replacing it.",
    "A command that runs past the timeout is killed and the report says so.",
  ].join("\n"),
  // A command can write anywhere in /work, so the workshop's replay shows the call instead of
  // running it: §5 lets a replay reach no real side effect, and nothing about a shell is safe to
  // reproduce twice.
  replay: "recorded",
}
