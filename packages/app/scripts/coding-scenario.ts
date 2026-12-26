import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import { codingGrant, codingTool } from "@duck/contracts"
import { type CodingFixture, checkWatches, request, revokeMemory } from "./coding-fixture"

export const editor = '[aria-label="File contents"]'
const header = "struct Record { unsigned short len; unsigned more; };"
const alternateHeader = "struct Record { unsigned long len; unsigned more; };"
export const button = (name: string) => ["find", "role", "button", "click", "--name", name, "--exact"]
export const checkbox = (name: string) => ["find", "role", "checkbox", "check", "--name", name, "--exact"]
export const visible = (text: string) => ["wait", "--text", text]

export async function openFile({ browser, project }: CodingFixture, path: string) {
  async function expand(selector: string) {
    const state = await browser(["wait", selector],
      ["eval", `document.querySelector(${JSON.stringify(selector)}).getAttribute("aria-expanded")`])
    if (state.at(-1)?.result === "false") await browser(["click", selector])
  }
  const row = (name: string) => `[role=treeitem]:has(button[title=${JSON.stringify(name)}])`
  // With no open files the tree is the initial view, so there is no drawer button.
  await expand('.file-start, [aria-controls="file-tree"]')
  if (path.startsWith(project + sep)) {
    let folder = project
    // A nested row only exists once its parent is expanded and loaded.
    for (const segment of relative(project, dirname(path)).split(sep).filter(Boolean)) {
      folder = join(folder, segment)
      await expand(row(folder))
    }
  }
  await browser(
    ["wait", row(path)], ["click", row(path)],
    ["wait", `button[aria-label=${JSON.stringify("Close " + path)}]`],
  )
}

export const loaded = (text: string) =>
  ["wait", "--fn", `document.querySelector('${editor}')?.innerText.includes(${JSON.stringify(text)})`]

/** Drive the visible editor through its ordinary keyboard bindings. The
 * immutable fixture line ends in five characters after the second member. */
export const selectMember = (line: number, token = "len") => [
  ["click", editor + ` .cm-line:nth-child(${line})`], ["press", "End"],
  ...Array.from({ length: 5 }, () => ["press", "ArrowLeft"]),
  ...Array.from({ length: token.length }, () => ["press", "Shift+ArrowLeft"]),
  ["eval", "getSelection().toString()"],
]

export const secondUse = selectMember(8)

export async function selectField(fixture: CodingFixture, editedHeader = header) {
  const { project, browser, client, roomId } = fixture
  assert.ok(fixture.pluginIds.includes("coding"), "Coding plugin failed to load")
  const main = join(project, "main.cpp")
  const declaration = join(project, "record.hpp")
  const disk = Bun.file(declaration)
  const original = await disk.text()
  assert.equal(original.trim(), "struct Record { unsigned len; };")
  await openFile(fixture, main)
  const choices = await browser(
    button("Use as project"), visible("Attach project"), checkbox("record.hpp"),
    ["eval", "[...document.querySelectorAll('.coding-project .coding-inputs code')].map(node => node.textContent)"],
  )
  assert.deepEqual(choices.at(-1)?.result, ["main.cpp", "record.hpp"])
  await browser(button("Attach project"), visible("No compiler errors"))
  await openFile(fixture, declaration)
  const results = await browser(
    loaded(original.trim()),
    ["click", editor], ["press", process.platform === "darwin" ? "Meta+a" : "Control+a"],
    ["keyboard", "inserttext", editedHeader], loaded(editedHeader),
    ["click", `button[title=${JSON.stringify(main)}]:not(.entry-menu)`], loaded("unsigned local"), ...secondUse,
  )
  assert.equal(results.at(-1)?.result, "len")
  const [text] = await Promise.all([disk.text(), checkWatches(client, roomId)])
  assert.equal(text, original, "Editing the header changed the file on disk")
}

export const action = (name: string) => [
  button("Command palette"), ["find", "role", "option", "click", "--name", name, "--exact"],
]
export const evaluate = (expression: string) => ["eval", expression]

export const readLocals = evaluate("[...document.querySelectorAll('.coding-locals .coding-row')].map(row => " +
      "[...row.querySelectorAll('code')].map(cell => cell.textContent).join('='))")

async function inspectField(browser: CodingFixture["browser"], type: string, path: string) {
  const symbol = await browser(
    ...action("Inspect symbol"), visible(type),
    ["screenshot", path],
    evaluate("document.querySelector('code[title]')?.title"),
  )
  const input = symbol.at(-1)?.result
  assert.ok(typeof input === "string" && /^[a-f0-9]{64}$/.test(input), "Expected the full input digest")
  return input
}

/** The compiler, debugger and editor must all refer to the unsaved input. */
export async function inspectStop({ browser }: CodingFixture, evidence: string) {
  const input = await inspectField(browser, "unsigned short", join(evidence, "field.png"))
  const output = await browser(
    ["click", editor], ["press", "Control+Enter"], visible("Exit code 0"),
    evaluate(`document.querySelector('[aria-label="Standard output"]')?.textContent`),
  )
  assert.equal(output.at(-1)?.result, "43\n")
  const stopped = await browser(
    ["click", editor + " .cm-line:nth-child(10)"], ["press", "F9"],
    ...action("Show Debug"), visible("main.cpp:10"), button("Start debug"), visible("Step in"),
    ["wait", '[aria-label="Expand row"]'], button("Expand row"), ["wait", ".coding-locals .coding-locals"],
    ["screenshot", join(evidence, "stop.png")],
    readLocals,
  )
  const locals = stopped.at(-1)?.result
  assert.ok(Array.isArray(locals))
  for (const expected of ["earlier=37", "local=42", "len=37", "more=0"]) {
    assert.ok(locals.includes(expected), "Incorrect value in stopped frame")
  }
  await browser(
    button("View memory for bytes"), visible("44 55 43 43"),
    ["screenshot", join(evidence, "memory.png")],
  )
  return input
}

export async function ask(
  { browser }: CodingFixture, question: string, answer: string, selection = secondUse, share: string | null = "Paused stack, variables and memory",
) {
  await browser(
    ...selection, button("Ask in chat"), visible("Attach to question"),
    ...(share ? [checkbox(share)] : []), button("Attach to question"),
    ["wait", ".coding-preview", "--state", "hidden"],
    ["fill", 'textarea[aria-label="message"]', question], button("send message"), visible(answer),
  )
}

async function readReview({ client, roomId, duckId, workspaceId }: CodingFixture, input: string, paused: boolean) {
  const { messages } = await request(client, "message.list", { roomId })
  const roots = messages.filter(message => message.review?.kind === "start")
  assert.equal(roots.length, 1)
  const root = roots[0]!
  assert.ok(root.review?.kind === "start")
  const { anchor } = root.review
  assert.equal(root.author, duckId)
  assert.deepEqual([anchor.workspaceId, anchor.inputId, anchor.path, anchor.from, anchor.to],
    [workspaceId, input, "main.cpp", 190, 193])
  const transcript = messages.flatMap(({ id, deliveries }) =>
    deliveries?.map(({ status, replyId, actions }) => ({ id, status, replyId, actions })) ?? [])
  assert.equal(transcript.length, paused ? 2 : 1)
  for (const [index, delivery] of transcript.entries()) {
    assert.equal(delivery.status, "replied")
    assert.ok(messages.some(reply => reply.id === delivery.replyId && reply.author === duckId))
    const outcomes = new Map(delivery.actions?.map(action => [action.name, action.outcome]))
    for (const name of ["context", "hover", "definition"] as const) assert.equal(outcomes.get(codingTool(name)), "ok")
    assert.equal(outcomes.get(codingTool("review")), index === 0 ? "ok" : undefined)
    assert.equal(outcomes.get(codingTool("stack")), paused ? "ok" : "failed")
    assert.equal(outcomes.get(codingTool("variables")), paused ? "ok" : undefined)
    // The second question follows grant removal. Even an attempted memory read must be absent.
    assert.equal(outcomes.get(codingTool("memory")), paused && index === 0 ? "ok" : undefined)
  }
  return { input, review: root.id, transcript }
}

/** Two authenticated browser profiles edit the same unwatched header independently.
 * Neither can satisfy the other's question, even though the on-disk paths coincide. */
async function compareWindows(fixture: CodingFixture, input: string, evidence: string) {
  const { client, duckId, workspaceId } = fixture
  const name = "Alternate draft"
  const { id: roomId } = await request(client, "room.create", { name, duckIds: [duckId] })
  await request(client, "workspace.change", { kind: "link", id: workspaceId, roomId, attached: true })
  return fixture.withWindow(async browser => {
    const other = { ...fixture, browser, roomId }
    const entry = `[aria-label^="open ${name}"]`
    await browser(["wait", entry], ["click", entry], ["wait", "--fn",
      `document.querySelector('.room-header')?.textContent.includes(${JSON.stringify(name)})`])
    await selectField(other, alternateHeader)
    const alternate = await inspectField(browser, "unsigned long", join(evidence, "alternate-field.png"))
    assert.notEqual(alternate, input)
    await Promise.all([
      ask(fixture, "Check this declaration and the paused frame.", "The edited declaration, paused frame and four bytes all match."),
      ask(other, "Check the declaration in this window.", "The alternate declaration and its second use agree.", secondUse, null),
    ])
    const [review] = await Promise.all([
      readReview(other, alternate, false),
      browser(["screenshot", join(evidence, "alternate-review.png")]),
      fixture.browser(["screenshot", join(evidence, "review.png")]),
      checkWatches(client, roomId),
    ])
    await request(client, "workspace.change", { kind: "link", id: workspaceId, roomId, attached: false })
    assert.deepEqual(await checkWatches(client, roomId), [])
    return { roomId, ...review }
  })
}

export async function checkReview(fixture: CodingFixture, input: string, evidence: string) {
  const { client, roomId } = fixture
  const alternate = await compareWindows(fixture, input, evidence)
  await revokeMemory(client)
  await ask(fixture, "Try the same checks after I remove memory permission.", "The memory request was denied.")

  const [review, , saved] = await Promise.all([
    readReview(fixture, input, true),
    checkWatches(client, roomId),
    Bun.file(join(fixture.project, "record.hpp")).text(),
  ])
  assert.equal(saved.trim(), "struct Record { unsigned len; };")
  assert.notEqual(review.review, alternate.review)
  return { ...review, alternate }
}

/** The real clients read the durable records again after the process exits.
 * Nothing from the old browser, plugin object or socket is reused. */
export async function checkRestart(fixture: CodingFixture, evidence: string) {
  const { roomId, duckId, browser, dataDir, configDir } = fixture
  async function persisted(client: CodingFixture["client"]) {
    const [{ rooms }, { spec }, { messages }, folders] = await Promise.all([
      request(client, "room.list", {}),
      request(client, "duck.export", { duckId }),
      request(client, "message.list", { roomId }),
      checkWatches(client, roomId),
    ])
    const room = rooms.find(room => room.id === roomId)
    assert.ok(room)
    assert.ok(!spec.capabilities.some(grant => grant.id === codingGrant("memory")))
    return { room, grants: spec.capabilities, messages, folders }
  }

  const before = await persisted(fixture.client)
  const next = await fixture.restart()
  const after = await persisted(next.client)
  assert.deepEqual(after, before, "The installed app lost a persisted change after restart")
  await next.open()
  await browser(visible("The memory request was denied."), ["screenshot", join(evidence, "restarted.png")])
  // Probe application storage only. The scratch project and browser cache are
  // expected to contain code. The channel database and plugin state are not.
  const files = await Promise.all([dataDir, configDir].map(root =>
    readdir(root, { withFileTypes: true, recursive: true })))
  const markers = [header, alternateHeader, "Type: `unsigned short`", "Type: `unsigned long`", "44 55 43 43"]
  await Promise.all(files.flat().filter(file => file.isFile()).map(async file => {
    const bytes = await readFile(join(file.parentPath, file.name))
    assert.ok(!markers.some(marker => bytes.includes(marker)), "Private evidence reached application storage")
  }))
}
