# Reusing an editor and workbench

## Which layer should Duccs adopt?

### Takeaway
Prototype Theia first if the coding page can own its layout. If chat, files and tools must all move across a single existing Duccs shell, compare the same workflow in a Duccs-owned dock with Monaco and selected services. The boundary is more consequential than the editor.

### Cited Findings
- Theia is an application framework with separate browser and Node processes, JSON-RPC over WebSockets or REST, desktop support via Electron and frontend and backend dependency injection. Its shell manages draggable widgets. [Theia architecture](https://theia-ide.org/docs/architecture/) [ApplicationShell source](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/shell/application-shell.ts) [Extension contributions](https://theia-ide.org/docs/authoring_extensions/)
- Theia has a debug service, session model and customizable factory. Its own Monaco integration documents upgrade friction from internal imports. [Debug package](https://github.com/eclipse-theia/theia/tree/master/packages/debug) [Monaco integration](https://github.com/eclipse-theia/theia/tree/master/packages/monaco)
- Code OSS is MIT. Microsoft's distribution adds assets and services. The Marketplace and Microsoft extensions acquired there carry restrictions that matter for independent distributions. Each extension needs its own review. [Microsoft FAQ](https://code.visualstudio.com/docs/supporting/faq)
- Theia lists EPL-2.0 and GPL v2 with Classpath Exception as secondary. It supports Open VSX and VSIX, targets specific VS Code API versions and documents some stubbed features. [Theia licensing](https://github.com/eclipse-theia/theia#license) [Compatibility caveats](https://theia-ide.org/docs/user_install_vscode_extensions/)
- Monaco is MIT, maintains a model per URI with text and history, and supports providers for editor features. Standalone Monaco cannot generally run VS Code extensions. [Monaco project](https://github.com/microsoft/monaco-editor#concepts)
- CodinGame offers selected VS Code service overrides, overlay filesystems, default extension packages and a worker extension host. A comment service override exists. Browser extensions lack normal Node process APIs. [CodinGame](https://github.com/CodinGame/monaco-vscode-api) [Comment service](https://github.com/CodinGame/monaco-vscode-api/blob/main/src/service-override/comments.ts) [Web extension restrictions](https://code.visualstudio.com/api/extension-guides/web-extensions)
- TypeFox offers a Monaco language client and WebSocket JSON-RPC adapter under MIT. Microsoft also has a Monaco LSP client in its repository, with sparse documentation. [TypeFox](https://github.com/TypeFox/monaco-languageclient) [Microsoft client](https://github.com/microsoft/monaco-editor/tree/main/monaco-lsp-client)
- CodeMirror 6 has MIT-licensed view and LSP packages and supports inline widgets, marked text and range mapping through changes. [View license](https://github.com/codemirror/view/blob/main/LICENSE) [LSP client](https://github.com/codemirror/lsp-client) [Decoration code](https://github.com/codemirror/view/blob/main/src/decoration.ts) [Range mapping](https://github.com/codemirror/state/blob/main/src/rangeset.ts)

### Inferences
- Theia offers a high-reuse starting point. In a dedicated code workspace, contribute a widget that mounts the existing Duccs conversation through an injected renderer and room handle. Let Theia own the editor, file models, tasks, debug lifecycle and docking there. Do not clone chat or nest another dock manager. Budget for a Node service, its authenticated startup, shutdown, packaging and resource limits. Check how the existing desktop shell hosts this before promising a fit.
- A Code OSS distribution with a first-party Duccs extension is the alternative if deep VS Code parity dominates. The fork or distribution owns upgrades and extension testing. A webview for chat has a message boundary. Confirm full panel mobility and existing room state before choosing it. Avoid bundling proprietary Microsoft tools without rights.
- To preserve the existing shell across capabilities, try Dockview plus one compatible Monaco stack. Pin TypeFox and CodinGame versions together and test worker loading, URI translation and styles. Allow one owner of each language server and document. Avoid layering two LSP clients. Expect to integrate debugger UI and lifecycle unless a service spike proves otherwise.
- CodeMirror is a contender for custom annotation-first interaction if editor services are ready elsewhere. It leaves more IDE work to the team. Avoid a second editor implementation for a compact mode.

### Gaps
- No Duccs integrations, timings, bundle sizes or native extension combinations were tested. No basis to claim that CodinGame's services alone provide a complete working native debugger. Verify exact release, adapter, VSIX rights, OS support and licenses before redistribution.

## How should movable panels and agent threads work?

### Takeaway
Choose one layout owner. Keep session, file and thread identities independent of the mounted widgets. Use host APIs for display and route agents through narrow, authorized Duccs tools.

### Cited Findings
- Dockview supports JavaScript and framework packages with serialization, groups and splits. Its MIT tier includes drag and drop, nested layouts, custom headers and keyboard focus. Keyboard docking and directional keyboard navigation are paid features in its current comparison. [Project](https://github.com/mathuo/dockview) [Feature comparison](https://dockview.dev/docs/overview/licence/)
- The VS Code API provides window.onDidChangeTextEditorSelection, window.activeTextEditor, languages.getDiagnostics, debug.activeStackItem, debug.onDidChangeActiveStackItem and CommentController.createCommentThread(uri, range, comments). [API reference](https://code.visualstudio.com/api/references/vscode-api) [Comments](https://code.visualstudio.com/api/references/vscode-api#CommentController)
- Theia has its own comments implementation, with general API compatibility caveats. [Theia source](https://github.com/eclipse-theia/theia/blob/master/packages/plugin-ext/src/plugin/comments.ts) [Compatibility](https://theia-ide.org/docs/user_install_vscode_extensions/)

### Inferences
- Persist versioned per-user layout metadata scoped by workspace. Keep buffers, debug handles and chat history out of panel JSON. Restore by stable view IDs. Offer move commands or accessible presets, reset and recovery when a capability is absent. Check hiding or moving a tab preserves dirty text, cursor, undo and conversation focus.
- Keep the last active code editor when entering chat. Freeze URI, revision, selection, diagnostic IDs and optional stop identity at send time. Show attached context chips that the user can remove. Coalesce selection events. Provide version-checked on-demand reads of unsaved text. Never launch a model turn for every keystroke or duplicate servers per duck.
- Use one Duccs thread record linked to the conversation. Anchor via workspace, URI, base revision, range, matched text and bounded surrounding context. Map through edits, move on verified rename, reattach only a unique match and mark ambiguous or removed selections outdated. Render the discussion with the host comment API and a separate text decoration for exact word highlighting. Resolve and reopen from either view. Keep suggestions as reviewed version-checked diffs, distinct from comments. Test two identical words, Unicode, CRLF, concurrent edits, undo and reload.
- Gate selection, source, diagnostics, stack and process access independently. Stop metadata binds to session, thread, frame and stop generation. Reject stale requests on resume. Keep commands, evaluating expressions, memory and write actions outside the default context.
- Compare the same vertical slice on both candidates. Open a dirty file, ask a duck about a word, receive an anchored reply, step into a function, inspect selected frame, reposition chat, reload and restore. Record changed shell files, custom adapters, launch time, memory, unavailable features and upgrade tests. Reject candidates needing private editor patches or a second copy of chat.

### Gaps
- Validate actual range anchoring, selected-frame support, keyboard-only panel movement, desktop worker policy and frame isolation in the target release. APIs on paper do not guarantee host parity.

## How does the full browser IDE host Duccs chat?

### Takeaway
Given the clarified preference for a full browser IDE with chat docked inside, recommend Theia's standard browser target with its Node workspace backend as the first proof of fit. Browser describes the user's interface. Running native compilers, language servers and debuggers still needs a machine that can launch them.

### Cited Findings
- The supported architectures include standard browser plus Node backend and a separate browser-only example. The latter can use OPFS or local directories via File System Access where supported. Permission may need renewal, and external edits depend on FileSystemObserver. [Theia architecture](https://theia-ide.org/docs/architecture/)
- The standard example includes debug, terminal, process and VS Code extension packages. The browser-only example also references several of those packages, so dependency presence alone does not establish native execution. [Standard browser manifest](https://github.com/eclipse-theia/theia/blob/master/examples/browser/package.json) [Browser-only manifest](https://github.com/eclipse-theia/theia/blob/master/examples/browser-only/package.json)
- Theia exposes WidgetFactory with serializable creation options, WidgetManager, AbstractViewContribution, a DOM-backed BaseWidget and ReactWidget for rendering React components. [Factory](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/widget-manager.ts) [View contribution](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/shell/view-contribution.ts) [Base widget](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/widgets/widget.ts) [React option](https://github.com/eclipse-theia/theia/blob/master/packages/core/src/browser/widgets/react-widget.tsx)
- For a portable extension, VS Code supports webview views in panels and sidebars and a message bridge. Theia's compatibility must be tested. [Webview guide](https://code.visualstudio.com/api/extension-guides/webview) [Theia API coverage](https://theia-ide.org/docs/user_install_vscode_extensions/)

### Inferences
- Expose a full-page IDE route under the authenticated app. Let Theia's browser build own that route and its existing Node backend own workspace processes. Run it near the checkout, locally for a local browser app or in an isolated workspace for hosted access. A hosted server operates on server files. A browser directory handle does not supply the server a native path. Do not introduce a second file mirror or another DAP server for chat.
- Build one frontend contribution using the factory, a view command and default right placement. Mount the existing chat via an injected renderer into BaseWidget, dispose subscriptions on close, retain serializable room IDs, and keep authentication and chat storage with Duccs. Prefer ReactWidget only where compatible. Adapt editor context and authorized read commands through contracts. An open browser can supply live UI context. If ducks must query closed workspaces, explicitly define backend lifetimes and distinguish last-known context from live state.
- Alternative if sharing with Code OSS becomes essential, use a WebviewView extension with a narrow message bridge. Reject this path if it needs duplicate login, stale room copies or loses debug and annotation APIs. Prefer browser-only for offline editing or explicitly supported WASM tools. A pre-existing native host could replace Node only by supplying equivalent workspace services, increasing custom integration work.

### Gaps
- Measure the preview under the real authentication proxy and test WebSocket reconnect, clipboard, editor focus, room switches and shutdown. No browser-only native tool execution was validated.
