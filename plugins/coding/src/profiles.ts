import {
  type ChannelWorkspace, type CodingLanguage, type CodingTarget, CommandError, sha256Text,
} from "@duck/contracts"

import { standards, clangTarget } from "./browser/clang"
import { rustTarget } from "./browser/rust"
import type { ProjectSelection } from "./browser/project"

interface Profile {
  name: string
  compiler: string
  entry: RegExp
  triple?: string
  languageService?: string
  debugNotice?: string
}

export const profiles: Record<CodingLanguage, Profile> = {
  cpp: { name: standards.cppVersion, compiler: "Clang", entry: /\.(cpp|cc|cxx)$/i, languageService: "clangd" },
  c: { name: standards.cVersion, compiler: "Clang", entry: /\.c$/, languageService: "clangd" },
  rust: { name: "Rust 2021", compiler: "rustc", triple: rustTarget, entry: /\.rs$/ },
  zig: {
    name: "Zig", compiler: "Zig", entry: /\.zig$/, languageService: "ZLS",
    debugNotice: "Zig debugging is experimental. The first stop can take over 12 seconds.",
  },
}

export function targetOf(language: CodingLanguage, platform = clangTarget) {
  return profiles[language].triple ?? platform
}

export function languageOf(path: string) {
  return (Object.keys(profiles) as CodingLanguage[]).find((language) => profiles[language].entry.test(path))
}

export function relativePath(folder: ChannelWorkspace, absolute: string) {
  if (folder.kind === "file") return folder.root === absolute ? absolute.slice(absolute.lastIndexOf("/") + 1) : undefined
  const prefix = folder.root.endsWith("/") ? folder.root : folder.root + "/"
  return absolute.startsWith(prefix) ? absolute.slice(prefix.length) : undefined
}

export function absolutePath(folder: ChannelWorkspace, relative: string) {
  if (folder.kind === "file") {
    if (relativePath(folder, folder.root) !== relative) throw new CommandError("forbidden", "Unknown file.")
    return folder.root
  }
  return folder.root.replace(/\/$/, "") + "/" + relative
}

export interface ProjectDraft {
  workspaceId: string
  candidates: readonly string[]
  entry: string
  paths: string[]
}

/** This is the actual installed release. No remote lookup, user environment or project build script. */
export async function projectSettings(draft: ProjectDraft, signal: AbortSignal) {
  const { workspaceId, entry, paths } = draft
  const language = languageOf(entry)
  if (!language) throw new Error("Choose a C, C++, Rust or Zig entry point.")
  if (language === "rust" && paths.length !== 1) throw new Error("This Rust compiler accepts one source file.")
  const target: CodingTarget = { language, entry, platform: clangTarget }
  const response = await fetch(new URL("./coding/tools/index.json", document.baseURI), { redirect: "error", signal })
  if (!response.ok) throw new Error("Browser tools are unavailable in this release. Editing still works.")
  const manifest = await response.text()
  if (!Array.isArray(JSON.parse(manifest).files)) throw new Error("The installed toolchain manifest is invalid.")
  const digest = await sha256Text(manifest)
  const selection: ProjectSelection = {
    workspaceId, language, entry, paths: [...paths], flags: [profiles[language].name],
    target: target.platform, sysroot: digest, providers: { release: digest },
  }
  return { target, selection }
}
