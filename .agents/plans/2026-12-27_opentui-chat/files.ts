import {
  containsPath, watchedIn, watchForPath, workspaceGrant, workspacesIn,
  type ChannelWorkspace, type Workspace, type WorkspaceKind,
} from '../../../packages/contracts/src/workspace'

// A closed set of samples stands in for a local picker. Only the links belong to a chat.
const samples: Record<string, Record<string, string>> = {
  '~/Code/shelf': {
    'main.go': `package main\n\nimport "fmt"\n\nfunc main() {\n    var shelf Shelf\n    visits := []Book{\n        {1, "Dune"},\n        {2, "Babel"},\n        {1, "Dune"},\n    }\n    for i, book := range visits {\n        shelf.Visit(book)\n        fmt.Println(i, shelf.Books)\n    }\n}`,
    'shelf.go': `package main\n\ntype Book struct {\n    ID    int\n    Title string\n}\n\ntype Shelf struct {\n    Books []Book\n}\n\nfunc (s *Shelf) Visit(book Book) {\n    s.Books = append(s.Books, book)\n}`,
    'go.mod': 'module shelf\n\ngo 1.24',
    'tests/shelf_test.go': 'package tests\n\nimport "testing"\n\nfunc TestShelf(t *testing.T) {\n    t.Skip("Try an empty shelf first")\n}',
  },
  '~/Code/examples': {
    'count.go': 'package main\n\nfunc main() {\n    for i := range 5 {\n        println(i)\n    }\n}',
    'README.md': '# Counting\n\nRun `go run count.go`. Which number prints first?',
  },
  '~/Notes/loops.md': { '.': '# Range\n\nPredict the index and value before running each loop.' },
  '~/Notes/books.txt': { '.': 'Dune\nBabel\nThe Lathe of Heaven' },
}
const library: Workspace[] = Object.entries(samples).map(([root, entries]) => ({
  id: root, root, name: root.split('/').pop()!, kind: '.' in entries ? 'file' : 'dir', channels: [],
}))
library[0].channels.push({
  roomId: 'reading-the-loop',
  watches: ['main.go', 'shelf.go'].map(path => ({ path, kind: 'file', enabled: true })),
  grants: [{ duckId: 'Syntax', access: 'read', context: true, wake: false }],
})

function entries(folder: ChannelWorkspace) {
  return Object.entries(samples[folder.root]).map(([name, text]) => {
    const path = name === '.' ? folder.root : `${folder.root}/${name}`
    return { path, name: name === '.' ? folder.name : name, text, watched: watchedIn(folder, path) }
  })
}

export function filesOf(room: string): { path: string; watched: boolean }[] {
  return workspacesIn(library, room).flatMap(entries).map(({ path, watched }) => ({ path, watched }))
}

function element<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = '', css = '') {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = css
  parent.append(el)
  return el
}

function button(parent: HTMLElement, label: string, run: () => void, css = 'link') {
  const el = element(parent, 'button', label, css)
  el.type = 'button'
  el.onclick = run
  return el
}

function picker(pane: HTMLElement, folders: ChannelWorkspace[], kind: WorkspaceKind, choose: (item?: Workspace) => void) {
  pane.replaceChildren()
  const back = button(pane, '‹ Files', () => choose())
  element(pane, 'h3', kind === 'dir' ? 'Add workspace' : 'Add file', 'root')
  element(pane, 'p', 'Choose a sample. Watches and duck access start off.', 'hint')
  const available = library.filter(item => item.kind === kind && !folders.some(f =>
    containsPath(f.root, item.root) || containsPath(item.root, f.root)))
  for (const item of available) {
    const choice = button(pane, '', () => choose(item), 'choice link')
    const label = element(choice, 'span', item.name, 'grow')
    element(label, 'br')
    element(label, 'small', item.root)
  }
  if (!available.length) element(pane, 'p', 'All samples are already in this chat.', 'hint')
  back.focus()
}

function duckAccess(form: HTMLElement, folder: ChannelWorkspace, duck: string) {
  const grant = { ...workspaceGrant(folder, duck) }
  const line = element(form, 'div', '', 'line')
  const access = element(element(line, 'label', `${duck} `), 'select')
  for (const [value, title] of [['none', 'No access'], ['read', 'Read'], ['write', 'Read & write']]) {
    element(access, 'option', title).value = value
  }
  access.value = grant.access
  access.onchange = () => { grant.access = access.value as typeof grant.access }
  const flags = element(form, 'div', '', 'line')
  for (const [key, title] of [['context', 'Include in context'], ['wake', 'Wake on change']] as const) {
    const label = element(flags, 'label')
    const box = element(label, 'input')
    box.type = 'checkbox'
    box.checked = grant[key]
    box.setAttribute('aria-label', `${duck} · ${title}`)
    box.onchange = () => { grant[key] = box.checked }
    label.append(` ${title}`)
  }
  return grant
}

function settings(group: HTMLElement, folder: ChannelWorkspace, item: Workspace, done: (removed: boolean) => void) {
  const form = element(group, 'form', '', 'section')
  const label = element(form, 'label', 'Workspace label · all chats ')
  const input = element(label, 'input')
  input.value = folder.name
  input.maxLength = 120
  input.required = true
  input.pattern = '.*\\S.*'
  element(form, 'h3', 'Duck access · this chat', 'root')
  const grants = ['Syntax', 'Canvas'].map(duck => duckAccess(form, folder, duck))
  const actions = element(form, 'div', '', 'line root')
  element(actions, 'button', 'Save', 'primary').type = 'submit'
  form.onsubmit = e => {
    e.preventDefault()
    item.name = input.value.trim()
    const channel = item.channels.find(c => c.roomId === folder.roomId)!
    channel.grants = grants
    done(false)
  }
  const confirm = element(form, 'div', '', 'line root')
  confirm.hidden = true
  const remove = button(actions, 'Remove from chat', () => {
    actions.hidden = true
    confirm.hidden = false
    cancel.focus()
  }, 'danger push')
  element(confirm, 'p', 'Stop watches and remove access here? Files stay on disk.')
  const cancel = button(confirm, 'Cancel', () => {
    confirm.hidden = true
    actions.hidden = false
    remove.focus()
  })
  button(confirm, 'Remove', () => {
    item.channels = item.channels.filter(c => c.roomId !== folder.roomId)
    done(true)
  }, 'run danger')
}

export function showFiles(pane: HTMLElement, room: string, changed: (s: string) => void, inspectPath?: string) {
  let watching = false
  let selected = inspectPath ?? ''
  let managing = ''

  function draw(focus?: string) {
    pane.replaceChildren()
    const folders = workspacesIn(library, room)
    const files = filesOf(room)
    if (selected && !files.some(file => file.path === selected)) {
      selected = ''
      const hint = element(pane, 'p', 'This file is no longer linked to this chat.', 'hint')
      hint.tabIndex = -1
      hint.focus()
    }
    const count = files.filter(f => f.watched).length
    const tools = element(pane, 'div', '', 'line')
    for (const [on, title] of [[false, `All files ${files.length}`], [true, `Watching ${count}`]] as const) {
      const filter = button(tools, title, () => { watching = on; selected = managing = ''; draw(title) }, watching === on ? 'primary' : 'run')
      filter.setAttribute('aria-pressed', String(watching === on))
      if (focus === title) filter.focus()
    }
    const add = element(pane, 'div', '', 'line section')
    for (const kind of ['dir', 'file'] as const) {
      const label = kind === 'dir' ? 'Add workspace' : 'Add file'
      const trigger = button(add, `+ ${label}`, () => picker(pane, folders, kind, item => {
        if (!item) return draw(label)
        item.channels.push({ roomId: room, watches: [], grants: [] })
        watching = false
        selected = managing = ''
        draw(item.root)
        changed(`Added ${item.name} to this chat`)
      }))
      if (focus === label) trigger.focus()
    }
    if (!folders.length || (watching && !count)) {
      element(pane, 'p', !folders.length ? 'Add a workspace or a single file to this chat.' : 'Nothing watched. Choose All files to turn on a watch.', 'hint')
      return
    }
    for (const folder of folders) {
      const rows = entries(folder).filter(f => !watching || f.watched)
      if (!rows.length) continue
      const item = library.find(f => f.id === folder.id)!
      const channel = item.channels.find(c => c.roomId === room)!
      const group = element(pane, 'section', '', 'section')
      const head = element(group, 'div', '', 'line root')
      element(head, 'b', folder.name, 'grow')
      const open = managing === folder.id
      const manage = button(head, open ? 'Done' : 'Manage', () => {
        managing = open ? '' : folder.id
        selected = ''
        draw(folder.root)
      })
      manage.setAttribute('aria-label', `${open ? 'Done managing' : 'Manage'} ${folder.name}`)
      manage.setAttribute('aria-expanded', String(open))
      if (focus === folder.root) manage.focus()
      element(group, 'p', folder.root, 'dim')

      function mark(path: string, kind: WorkspaceKind, enabled: boolean, quiet = false) {
        const next = folder.watches.filter(w => !containsPath(path, w.path))
        if (!!watchForPath(next, path)?.enabled !== enabled || quiet) next.push({ path, kind, enabled, quiet })
        channel.watches = next.map(w => ({ ...w, path: w.path.slice(folder.root.length + 1) || '.' }))
        if (watching && !enabled) watching = false
        draw(path)
        changed(`${enabled ? quiet ? 'Watching quietly' : 'Watching' : 'Stopped watching'} ${path}`)
      }

      if (open) {
        settings(group, folder, item, removed => {
          managing = ''
          if (removed) watching = false
          draw(removed ? 'Add workspace' : folder.root)
          changed(removed ? `Removed ${item.name} from this chat` : `Saved ${item.name} and duck access`)
        })
        continue
      }
      if (folder.kind === 'dir') {
        const all = watchedIn(folder, folder.root)
        button(group, all ? 'Stop watching folder' : 'Watch folder', () => mark(folder.root, 'dir', !all), 'link')
      }
      for (const { name, path, text, watched } of rows) {
        const active = path === selected
        const quiet = watchForPath(folder.watches, path)?.quiet
        const row = element(group, 'div', '', active ? 'choice active' : 'choice')
        const toggle = button(row, watched ? '[x]' : '[ ]', () => mark(path, 'file', !watched), watched ? 'mark' : 'mark off')
        toggle.setAttribute('role', 'checkbox')
        toggle.setAttribute('aria-checked', String(watched))
        toggle.setAttribute('aria-label', `Watch ${name}`)
        const inspect = button(row, name, () => { selected = active ? '' : path; draw(`inspect:${path}`) }, 'path')
        inspect.setAttribute('aria-expanded', String(active))
        element(row, 'span', watched ? quiet ? 'Quiet' : 'Watching' : 'On disk', 'status')
        if (focus === path) toggle.focus()
        if (focus === `inspect:${path}`) inspect.focus()
        if (active) {
          if (watched) button(group, quiet ? 'Show changes in chat' : 'Mute change cards', () => mark(path, 'file', true, !quiet))
          element(group, 'pre', text, 'run text')
        }
      }
    }
    element(pane, 'p', 'Space on [ ] toggles a watch. Open a name to inspect it.', 'hint')
  }
  draw(selected ? `inspect:${selected}` : undefined)
}
