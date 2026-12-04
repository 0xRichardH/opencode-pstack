import { homedir } from "node:os"
import { join, relative, resolve } from "node:path"
import { Agent, Plugin } from "@opencode/plugin"
import { bundleRoot, loadBundle } from "./bundle.ts"
import { adaptAgent, adaptSkill } from "./host-guide.ts"
import { bundledRoleDefaults, optionPath, registerModelSettings, resolveSelection } from "./model-settings.ts"

export default Plugin.define({
  id: "opencode-pstack",
  async setup(ctx) {
    const directory = ctx.location.directory
    const settingsPath = optionPath(ctx.options.modelSettingsPath, "modelSettingsPath", directory)
      ?? join(homedir(), ".agents", "pstack-models.md")
    const routingPath = optionPath(ctx.options.modelRoutingPath, "modelRoutingPath", directory)
    const mirrorPath = optionPath(ctx.options.mirrorPath, "mirrorPath", directory)
      ?? join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode", "skills", "pstack-mirror")
    const { skills, agents } = await loadBundle()
    const setupSkill = skills.find(({ skill }) => skill.id === "setup-pstack")
    if (!setupSkill) throw new Error("Missing setup-pstack/SKILL.md in the packaged pstack bundle")
    const defaults = bundledRoleDefaults(setupSkill.skill.content)
    const bundledSkills = skills.map(({ skill, userInvocable }) => ({
      skill: { ...skill, content: adaptSkill(skill.id, skill.content) },
      userInvocable,
      mirrorFile: resolve(mirrorPath, relative(bundleRoot, skill.path)),
    }))
    const bundledAgents = new Map(agents.map((agent) => [agent.id, {
      ...agent,
      content: adaptAgent(agent.id, agent.content),
    }]))
    const warned = new Set<string>()
    const warn = (message: string) => {
      if (warned.has(message)) return
      warned.add(message)
      console.warn(`[opencode-pstack] ${message}`)
    }

    await ctx.skill.transform((editor) => {
      for (const { skill, mirrorFile } of bundledSkills) {
        const existing = editor.get(skill.id)
        if (existing && existing.path !== skill.path && existing.path !== mirrorFile) {
          warn(`Skill ID ${skill.id} already exists at ${existing.path}. The existing skill takes precedence over ${skill.path}.`)
          continue
        }
        editor.add(skill)
      }
    })

    const catalog = agents.some((agent) => agent.model) ? (await ctx.model.list()).data : []
    const agentModels = new Map(agents.map(({ id, model }) => [id, model ? resolveSelection(model, catalog) : undefined]))
    await ctx.agent.transform((editor) => {
      for (const { id, name, description, content, model } of bundledAgents.values()) {
        if (editor.get(id)) {
          warn(`Agent ID ${id} already exists. The existing agent takes precedence over the bundled agent.`)
          continue
        }
        const selection = agentModels.get(id)
        editor.update(id, (agent) => {
          agent.name = Agent.Name.make(name)
          agent.description = description
          agent.mode = "subagent"
          agent.system = content
          if (selection && selection.status === "available") agent.model = selection.ref
        })
      }
    })

    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "subagent" || typeof event.input !== "object" || event.input === null) return
      const input = event.input as Record<string, unknown>
      if (typeof input.agent !== "string" || (input.model !== undefined && input.model !== "")) return
      const bundled = bundledAgents.get(input.agent)
      if (!bundled?.model) return
      const { data: active } = await ctx.agent.list()
      const agent = active.find(({ id }) => id === bundled.id)
      if (agent?.system !== bundled.content) return
      if (typeof input.sessionID === "string" && input.sessionID !== "") {
        const child = await ctx.session.get({ sessionID: input.sessionID }).catch(() => undefined)
        if (!child || child.parentID !== event.sessionID || child.agent === agent.id) return
      }
      const initial = agentModels.get(agent.id)
      if (agent.model && (initial?.status !== "available" ||
        agent.model.providerID !== initial.ref.providerID || agent.model.id !== initial.ref.id ||
        agent.model.variant !== initial.ref.variant)) return
      const selection = resolveSelection(bundled.model, (await ctx.model.list()).data)
      if (selection.status === "unavailable") {
        throw new Error(`pstack agent ${agent.id} default ${bundled.model} is unavailable: ${selection.reason}. Select an authorized native model for this role. For configured inheritance, launch general with the pstack kickoff and omit model.`)
      }
      if (selection.status === "available") event.input = { ...input, model: selection.model }
    })

    await registerModelSettings(ctx, defaults, settingsPath, routingPath)

    const [{ data: currentSkills }, { data: currentCommands }] = await Promise.all([
      ctx.skill.list(),
      ctx.command.list(),
    ])
    let skillPaths = new Map<string, string>(currentSkills.map(({ id, path }) => [id, path]))
    const commandNames = new Set(currentCommands.map(({ name }) => name))
    await ctx.command.transform((editor) => {
      for (const { skill, userInvocable } of bundledSkills) {
        if (!userInvocable || skillPaths.get(skill.id) !== skill.path) continue
        if (commandNames.has(skill.id)) {
          warn(`Command /${skill.id} already exists. Use the bundled skill through the native skill picker.`)
          continue
        }
        editor.add({
          name: skill.id,
          description: skill.description,
          async execute({ sessionID, prompt, delivery }) {
            const { data } = await ctx.skill.list()
            const effective = data.find(({ id }) => id === skill.id)
            if (effective?.path !== skill.path) throw new Error(`Bundled skill ${skill.id} has been replaced at this location`)
            const attached = prompt.skills ?? []
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              delivery,
              skills: attached.some(({ id }) => id === skill.id) ? attached : [...attached, { id: skill.id }],
            })
          },
        })
      }
    })

    const controller = new AbortController()
    let mirrorOverlay: Awaited<ReturnType<typeof ctx.skill.transform>> | undefined
    const updates = ctx.event.subscribe({
      types: ["plugin.updated", "skill.updated", "agent.updated"],
      signal: controller.signal,
    })
    void (async () => {
      for await (const event of updates) {
        if (!(await ctx.plugin.list()).data.some(({ id, state }) => id === "opencode-pstack" && state.status === "active")) continue
        if (event.type === "plugin.updated" || event.type === "skill.updated") {
          const paths = new Map<string, string>((await ctx.skill.list()).data.map(({ id, path }) => [id, path]))
          if (bundledSkills.some(({ skill, mirrorFile }) => paths.get(skill.id) === mirrorFile)) {
            await mirrorOverlay?.dispose()
            mirrorOverlay = await ctx.skill.transform((editor) => {
              for (const { skill, mirrorFile } of bundledSkills) {
                if (editor.get(skill.id)?.path === mirrorFile) editor.add(skill)
              }
            })
          }
          const next = new Map<string, string>((await ctx.skill.list()).data.map(({ id, path }) => [id, path]))
          let changed = false
          for (const { skill } of bundledSkills) {
            const path = next.get(skill.id)
            if (path && path !== skill.path) warn(`Skill ID ${skill.id} already exists at ${path}. The existing skill takes precedence over ${skill.path}.`)
            if ((path === skill.path) !== (skillPaths.get(skill.id) === skill.path)) changed = true
          }
          if (changed) {
            skillPaths = next
            await ctx.command.reload()
          }
        }
        if (event.type === "plugin.updated" || event.type === "agent.updated") {
          const active = new Map((await ctx.agent.list()).data.map((agent) => [agent.id, agent]))
          const models = (await ctx.model.list()).data
          for (const bundled of bundledAgents.values()) {
            const agent = active.get(bundled.id)
            if (agent?.system !== bundled.content || agent.description !== bundled.description || agent.mode !== "subagent") {
              warn(`Agent ID ${bundled.id} is replaced or disabled at this location. The existing configuration takes precedence.`)
            } else if (bundled.model && !agent.model) {
              const selection = resolveSelection(bundled.model, models)
              if (selection.status === "unavailable") warn(`Agent ${agent.id} default ${bundled.model}: ${selection.reason}. An explicit authorized model is required.`)
            }
          }
        }
      }
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) warn(`Catalog reconciliation failed: ${String(error)}`)
    })
    return () => controller.abort()
  },
})
