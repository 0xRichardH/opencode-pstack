import { readdir, readFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Skill } from "@opencode/plugin"
import { isMap, parseDocument } from "yaml"

const bundleRoot = fileURLToPath(new URL("../vendor/pstack/", import.meta.url))
export const skillsDirectory = join(bundleRoot, "skills")
export const potetoDirectory = join(skillsDirectory, "poteto-mode")
export const potetoWorkerPath = join(potetoDirectory, "worker.md")

export const readMarkdown = async (path: string) => {
  const source = await readFile(path, "utf8")
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(source)
  if (!opening) throw new Error(`Missing YAML frontmatter in ${path}`)
  const rest = source.slice(opening[0].length)
  const closing = /^---[ \t]*\r?(?:\n|$)/m.exec(rest)
  if (!closing) throw new Error(`Unclosed YAML frontmatter in ${path}`)

  const yaml = parseDocument(rest.slice(0, closing.index), { schema: "core", uniqueKeys: true, strict: true })
  const issue = yaml.errors[0] ?? yaml.warnings[0]
  if (issue) throw new Error(`Invalid YAML frontmatter in ${path}: ${issue.message}`)
  if (!isMap(yaml.contents)) throw new Error(`Expected a YAML mapping in ${path}`)
  const fields = (key: string): unknown => yaml.get(key)
  const string = (key: string, required = true) => {
    const value = fields(key)
    if (value === undefined && !required) return undefined
    if (typeof value !== "string" || !value.trim()) throw new Error(`Expected ${key} to be a nonempty string in ${path}`)
    return value
  }
  const boolean = (key: string) => {
    const value = fields(key)
    if (value !== undefined && typeof value !== "boolean") throw new Error(`Expected ${key} to be a boolean in ${path}`)
    return value
  }
  const content = rest.slice(closing.index + closing[0].length)
  return { string, boolean, content }
}

export const loadBundle = async () => {
  const agentsRoot = join(bundleRoot, "agents")
  const [skillFiles, agentFiles] = await Promise.all([
    readdir(skillsDirectory, { recursive: true, withFileTypes: true }),
    readdir(agentsRoot, { withFileTypes: true }),
  ])
  const skillPaths = skillFiles.filter((file) => file.isFile() && file.name === "SKILL.md" && dirname(file.parentPath) === skillsDirectory)
    .map((file) => join(file.parentPath, file.name)).sort()
  const agentPaths = agentFiles.filter((file) => file.isFile() && file.name.endsWith(".md"))
    .map((file) => join(agentsRoot, file.name)).sort()

  const [skills, agents] = await Promise.all([
    Promise.all(skillPaths.map(async (path) => {
      const { string, boolean, content } = await readMarkdown(path)
      const id = basename(dirname(path))
      const description = string("description")!
      const autoinvoke = boolean("disable-model-invocation") === true ? false : undefined
      return {
        skill: {
          id: Skill.ID.make(id),
          name: Skill.Name.make(string("name")!),
          description,
          path: Skill.Info.fields.path.make(path),
          ...(autoinvoke === undefined ? {} : { autoinvoke }),
          content,
        } satisfies Skill.Info,
        userInvocable: boolean("user-invocable") !== false,
      }
    })),
    Promise.all(agentPaths.map(async (path) => {
      const { string, content } = await readMarkdown(path)
      return {
        id: basename(path, ".md"),
        name: string("name")!,
        description: string("description")!,
        model: string("model", false),
        content,
      }
    })),
  ])

  const ids = new Set<string>()
  for (const { skill } of skills) {
    if (ids.has(skill.id)) throw new Error(`Duplicate bundled skill ID ${skill.id} at ${skill.path}`)
    ids.add(skill.id)
  }
  return { skills, agents }
}
