import {
  emptyDraft,
  HOOK_DEADLINE_MS,
  HOOK_NAMES,
  type HookName,
  type HookPayloads,
  type HookReturns,
  type HookSubscription,
  type MaybeAsync,
  type PromptSection,
  type SurfaceActionOutcome,
} from "@duck/contracts"

import type { Logger } from "../log"

/**
 * The hook bus (§2). Handlers for one hook run in series, in the order their
 * plugins registered, and each one receives the draft the previous handler left.
 * An object answer merges per key and an array under the same key accumulates,
 * which is what lets several plugins each answer one search or append one
 * section. The core commits the draft; the bus only assembles it.
 *
 * Two fences, both owned here: a throwing handler is skipped and logged, and a
 * handler that outruns HOOK_DEADLINE_MS is detached (it keeps running; the walk
 * goes on without its answer). Running work in series means a slow handler is
 * never a slow hook by more than one deadline.
 */

export interface HookBusOptions {
  log: Logger
  /** How long one handler may run, in ms; `HOOK_DEADLINE_MS` by default. */
  deadlineMs?: number
}

/** One handler as the config page lists it (§2): the hook and who registered it. */
export interface HookEntry {
  hook: HookName
  owner: string
}

export interface HookBus {
  /** Registers one subscription for a plugin; the owner is what unload removes. */
  register(subscription: HookSubscription, owner: string): void
  /** Removes every handler a plugin registered, in any hook. */
  unregister(owner: string): void
  /** What the config page lists: each handler and its owner, in hook order. */
  entries(): HookEntry[]
  handlerCount(hook: HookName): number
  /**
   * Runs every handler for one hook and resolves to the folded draft (§2).
   * `prompt.build` resolves to the one section the handlers added, folded into
   * a single block so the assembling prompt can append it in one place.
   */
  emit<H extends HookName>(hook: H, payload: HookPayloads[H]): Promise<HookReturns[H]>
}

/** The deadline fired; the handler's answer is not waited for. */
const TIMED_OUT = Symbol("timed-out")

type Draft = Record<string, unknown>

/** A handler with its own payload and draft erased: `emit` supplies the pair its hook names. */
interface HandlerEntry {
  owner: string
  handler: (payload: unknown, draft: Draft) => MaybeAsync<unknown>
}

/**
 * Folds one handler's answer into the draft so far (§2): per key for objects,
 * concatenation for arrays, replacement for anything else. An answer the
 * contract does not index (`undefined`) leaves the draft as it was.
 */
function foldDraft(previous: Draft, answer: unknown): Draft {
  if (answer === undefined || answer === null) return previous
  if (typeof answer !== "object" || Array.isArray(answer)) return previous
  const folded: Draft = { ...previous }
  for (const [key, value] of Object.entries(answer as Draft)) {
    if (value === undefined) continue
    const before = folded[key]
    if (Array.isArray(before) && Array.isArray(value)) {
      folded[key] = [...before, ...value]
    } else if (before !== null && typeof before === "object" && !Array.isArray(before)) {
      folded[key] = foldDraft(before as Draft, value)
    } else {
      folded[key] = value
    }
  }
  return folded
}

/** Runs one handler with the deadline; a slow answer is dropped, not awaited. */
function withinDeadline<T>(
  answer: MaybeAsync<T>,
  deadlineMs: number,
  onLate: () => void,
): Promise<T | typeof TIMED_OUT> {
  if (!(answer instanceof Promise)) return Promise.resolve(answer)
  return new Promise<T | typeof TIMED_OUT>((resolve, reject) => {
    const timer = setTimeout(() => {
      onLate()
      resolve(TIMED_OUT)
    }, deadlineMs)
    answer.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

/**
 * The one section a `prompt.build` run adds. The contract types that hop's
 * result as a single section, so the handlers' sections arrive joined here; a
 * section list in the contract would keep each handler's id and order (§2).
 */
const ADDITIONS_ID = "prompt.build.additions"
const ADDITIONS_ORDER = 70

export function createHookBus(options: HookBusOptions): HookBus {
  const { log } = options
  const deadlineMs = options.deadlineMs ?? HOOK_DEADLINE_MS
  const table = Object.fromEntries(
    HOOK_NAMES.map((hook) => [hook, [] as HandlerEntry[]]),
  ) as unknown as { [H in HookName]: HandlerEntry[] }

  async function emit<H extends HookName>(
    hook: H,
    payload: HookPayloads[H],
  ): Promise<HookReturns[H]> {
    const started = Date.now()
    let draft = emptyDraft(hook) as unknown as Draft

    for (const entry of [...table[hook]]) {
      const startedAt = Date.now()
      try {
        const answer = await withinDeadline(
          entry.handler(payload, draft),
          deadlineMs,
          () =>
            log.warn("hooks", "handler outran its deadline and was skipped", {
              hook,
              owner: entry.owner,
              elapsedMs: Date.now() - startedAt,
              deadlineMs,
            }),
        )
        if (answer === TIMED_OUT) continue
        draft = foldDraft(draft, answer)
      } catch (error) {
        log.error("hooks", "handler threw and was skipped", {
          hook,
          owner: entry.owner,
          elapsedMs: Date.now() - startedAt,
          error: error instanceof Error ? (error.stack ?? error.message) : String(error),
        })
      }
    }

    if (hook === "prompt.build") {
      const added = (draft.sections as PromptSection[] | undefined) ?? []
      log.debug("hooks", "prompt.build settled", {
        handlers: table[hook].length,
        sections: added.length,
        elapsedMs: Date.now() - started,
      })
      const section: PromptSection = {
        id: ADDITIONS_ID,
        order: ADDITIONS_ORDER,
        text: added.map((entry) => entry.text).join("\n\n"),
      }
      return section as HookReturns[H]
    }

    if (hook === "surface.action") {
      // The contract types this hook's result as the outcome itself, so an
      // action no handler answered is a refusal the client hears about (§6).
      const outcome = draft.outcome as SurfaceActionOutcome | undefined
      if (outcome === undefined) {
        throw new Error(`no plugin answered the action "${(payload as HookPayloads["surface.action"]).name}"`)
      }
      return outcome as HookReturns[H]
    }

    log.debug("hooks", "hook settled", { hook, handlers: table[hook].length })
    return draft as HookReturns[H]
  }

  return {
    register(subscription, owner) {
      // One cast: the table erases each handler's payload and draft, which emit restores.
      const handler = subscription.handler as unknown as HandlerEntry["handler"]
      table[subscription.hook].push({ owner, handler })
    },

    unregister(owner) {
      for (const hook of HOOK_NAMES) {
        table[hook] = table[hook].filter((entry) => entry.owner !== owner)
      }
    },

    entries() {
      return HOOK_NAMES.flatMap((hook) =>
        table[hook].map((entry) => ({ hook, owner: entry.owner })),
      )
    },

    handlerCount(hook) {
      return table[hook].length
    },

    emit,
  }
}

/** True when the core emits this hook; the host reports a name nobody emits at load. */
export function isHookName(name: string): name is HookName {
  return (HOOK_NAMES as readonly string[]).includes(name)
}
