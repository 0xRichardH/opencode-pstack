import { readFile, readlink, realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { Model, type Plugin } from "@opencode/plugin"

type Catalog = Awaited<ReturnType<Plugin.Context["model"]["list"]>>["data"]
type RoleAssignments = ReadonlyMap<string, readonly string[]>

export function optionPath(value: unknown, name: string, directory: string) {
  if (value === undefined) return undefined
  if (typeof value !== "string" || !value.trim()) throw new Error(`pstack option ${name} must be a nonempty path`)
  return expandPath(value, directory)
}

function expandPath(path: string, directory: string) {
  if (path === "~") return homedir()
  if (path.startsWith("~/")) return join(homedir(), path.slice(2))
  return resolve(directory, path)
}

export async function readRule(start: string) {
  const visited = new Set<string>()
  let path = start
  for (;;) {
    if (visited.has(path)) throw new Error(`Circular pstack rule pointer at ${path}`)
    visited.add(path)
    const link = await readlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EINVAL" && error.code !== "ENOENT") throw error
    })
    if (link !== undefined) {
      path = resolve(dirname(path), link)
      continue
    }
    const canonical = await realpath(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error
    })
    if (canonical === undefined) return { path }
    const content = await readFile(canonical, "utf8")
    const pointer = /^read[ \t]+(?:`([^`\r\n]+)`|([^\r\n]+))$/i.exec(content.trim())
    if (!pointer) return { path: canonical, content }
    path = expandPath((pointer[1] ?? pointer[2]).trim(), dirname(canonical))
  }
}

export function parseRoles(content: string) {
  const roles = new Map<string, readonly string[]>()
  const body = content.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?^---[ \t]*\r?(?:\n|$)/m, "")
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const colon = line.indexOf(":")
    if (colon === -1) throw new Error(`Invalid pstack role assignment ${JSON.stringify(line)}`)
    const models = line.slice(colon + 1).split(",").map((value) => value.trim())
    for (const key of line.slice(0, colon).split(",")) {
      const role = key.trim()
      if (!role || models.some((model) => !model)) throw new Error(`Invalid pstack role assignment ${JSON.stringify(line)}`)
      if (roles.has(role)) throw new Error(`Duplicate pstack role ${JSON.stringify(role)}`)
      roles.set(role, models)
    }
  }
  return roles
}

export function bundledRoleDefaults(setup: string): RoleAssignments {
  const rules = [...setup.matchAll(/^```[^\r\n]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm)]
    .map((entry) => entry[1]).filter((entry) => /^# defaults: \d+\r?$/m.test(entry))
  if (rules.length !== 1) throw new Error("Expected one pstack model defaults table in setup-pstack/SKILL.md")
  return parseRoles(rules[0])
}

export function resolveSelection(selection: string, catalog: Catalog) {
  if (selection === "auto" || selection === "inherit-parent") return { selection, status: "inherit" as const }
  const chat = catalog.filter((model) => model.enabled && (model.type ?? "chat") === "chat")
  let model = selection
  if (!model.includes("/")) {
    const exact = chat.filter(({ id }) => id === model)
    if (exact.length !== 1) return {
      selection,
      status: "unavailable" as const,
      reason: exact.length ? "The exact ID is ambiguous across providers" : "No exact available chat model ID",
    }
    model = `${exact[0].providerID}/${exact[0].id}`
  }

  let ref: Model.Ref
  try {
    ref = Model.Ref.parse(model)
  } catch {
    return { selection, status: "unavailable" as const, reason: "Invalid provider/model#variant reference" }
  }
  const found = chat.find(({ providerID, id }) => providerID === ref.providerID && id === ref.id)
  if (!found) return { selection, status: "unavailable" as const, reason: "No exact available chat model ID" }
  if (ref.variant !== undefined && !found.variants.some(({ id }) => id === ref.variant)) {
    return { selection, status: "unavailable" as const, reason: "The chat model does not offer this exact variant" }
  }
  return { selection, status: "available" as const, model, ref }
}

export function modelFamily(model: string) {
  const name = model.replace(/^magpie\/auto\//, "").split("#")[0].split("/").at(-1)!.replace(/^cursor-/, "")
  if (name.startsWith("claude-")) return "claude"
  return name.split("-")[0]
}

export function registerModelSettings(ctx: Plugin.Context, defaults: RoleAssignments, settingsPath: string, routingPath?: string) {
  return ctx.tool.transform((editor) => {
    editor.add({
      name: "pstack_models",
      description: "Read pstack's current settings and validate a workflow role's configured model IDs and variants against OpenCode's chat catalog. With no role, show all settings and available chat models for /setup-pstack.",
      options: { codemode: true },
      input: {
        type: "object",
        properties: { role: { type: "string", description: "Exact pstack role label, or one role from a grouped label." } },
        additionalProperties: false,
      },
      execute: async (input, { sessionID }) => {
        const role = (input as { role?: string }).role
        const [settings, routing, { data: catalog }] = await Promise.all([
          readRule(settingsPath),
          routingPath === undefined ? undefined : readRule(routingPath),
          ctx.model.list(),
        ])
        const roles = parseRoles(settings.content ?? "")
        const metadata = { settingsPath: settings.path, routingPath: routing?.path, settingsExist: settings.content !== undefined }
        if (role === undefined) {
          return { content: JSON.stringify({
            ...metadata,
            roles: Object.fromEntries(roles),
            bundledDefaults: Object.fromEntries(defaults),
            models: catalog.filter(model => model.enabled && (model.type ?? "chat") === "chat").map(({ providerID, id, variants }) => ({ model: `${providerID}/${id}`, variants: variants.map((variant) => variant.id) })),
          }) }
        }
        const keys = role.split(",").map((key) => key.trim())
        const configured = roles.get(keys[0])
        const fallback = defaults.get(keys[0])
        if (keys.some((key) => roles.get(key) !== configured || defaults.get(key) !== fallback)) {
          throw new Error(`pstack role ${JSON.stringify(role)} names independent roles. Request one role at a time.`)
        }
        const candidates = (configured ?? fallback)?.map((choice) => {
          const result = resolveSelection(choice, catalog)
          if (result.status !== "available") return result
          return { selection: choice, status: result.status, model: result.model }
        })
        let crossJudge: { candidate?: NonNullable<typeof candidates>[number]; parentFamily?: string } | undefined
        if (role === "arena cross-judge pool" && candidates) {
          const parent = (await ctx.session.get({ sessionID })).model
          const parentFamily = parent ? modelFamily(`${parent.providerID}/${parent.id}`) : undefined
          const candidate = candidates.find((entry) => entry.status !== "inherit" &&
            (!parentFamily || modelFamily(entry.status === "available" ? entry.model : entry.selection) !== parentFamily))
          crossJudge = { candidate, parentFamily }
        }
        const source = configured ? "operator" : fallback ? "setup-pstack defaults" : "workflow"
        return { content: JSON.stringify({ ...metadata, role, source, candidates, crossJudge }) }
      },
    })
  })
}
