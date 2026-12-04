import { potetoDirectory, potetoWorkerPath, skillsDirectory, type loadBundle } from "./bundle.ts"
import * as guide from "./host-instructions.ts"

const claudeWrapper = /^In Claude Code, read \[the Claude Code adapter\]\(\.\.\/\.\.\/docs\/harness\/claude-code\.md\) once per session before you follow this skill\. It maps the Cursor names in pstack skills to Claude Code\.(?:\r?\n){0,2}/m
const cursorModelRule = "`~/.cursor/rules/pstack-models.mdc`"

const routedSkills = new Set([
  "architect", "arena", "automate-me", "figure-it-out", "how", "interrogate", "maintain-verification-skill",
  "no-comments", "no-prose", "poteto-help", "poteto-mode", "recall", "reflect", "show-me-your-work", "swarm", "teach",
])
const skillsThatPlaceFiles = new Set([
  "automate-me", "create-formal-verification-skill", "create-verification-skill", "maintain-verification-skill", "reflect",
])

function translateSkillBody(id: string, body: string) {
  const content = body.replace(claudeWrapper, "")
  switch (id) {
    case "setup-pstack":
      return content
        .replaceAll(cursorModelRule, "the `settingsPath` returned by `pstack_models`")
        .replace(", an always-applied rule that sets", ", the settings file that sets")
        .replace("with `alwaysApply: true`, the `# defaults: 3` line", "with the existing frontmatter (if present), the `# defaults: 3` line")
        .replace(/^---\r?\ndescription: pstack per-role model choices[^\n]*\nalwaysApply: true\r?\n---\r?\n/m, "")
    case "poteto-mode":
      return content
        .replace("Bundled skills live at `../<name>/SKILL.md` from this file, so put this file's absolute path in every `poteto-agent` prompt.",
          () => `Bundled playbooks and scripts resolve from ${potetoDirectory}. Each leaf skill lives under ${skillsDirectory}/<name>/SKILL.md.`)
        .replace(", plus this file's absolute path for a `poteto-agent`", "")
        .replaceAll(cursorModelRule, "the settings file resolved by `pstack_models`")
    default:
      return content
  }
}

export function adaptSkill(id: string, body: string) {
  const content = translateSkillBody(id, body)
  const routed = routedSkills.has(id)
  const sections: string[] = []
  if (routed || /\bsubagent_type\b|\btask\s*\(OpenCode\)|\bTask\s+tool\b/.test(body)) sections.push(guide.delegation)
  if (id === "setup-pstack") sections.push(guide.setup)
  else if (routed || /pstack-models\.(?:mdc|md)\b/.test(body)) sections.push(guide.models)
  if (skillsThatPlaceFiles.has(id)) sections.push(guide.paths)
  if (id === "poteto-mode" || /\btranscripts?\b/i.test(body)) sections.push(guide.history)
  if (id === "poteto-mode" || id === "automate-me") sections.push(guide.potetoTools)
  if (id === "poteto-help") sections.push(guide.help)
  if (id === "make-bot-ui") sections.push(guide.routines)
  if (sections.length === 0 && content === body) return body
  return ["## OpenCode harness guide", "Apply these native mappings to the bundled workflow and its referenced files.", guide.invocation, ...sections, content].join("\n\n")
}

const cursorLookupSentences = [
  "Use the absolute path your parent gave you.",
  "With no path, before any other work, search `~/.cursor/plugins/` for a file whose path ends in `skills/poteto-mode/SKILL.md`.",
  "If more than one file matches, use the copy whose `.cursor-plugin/plugin.json` has the highest `version`.",
  "Your skill catalog hides this skill, so a missing catalog entry does not mean pstack is absent.",
  "If no such file exists, stop and tell your parent.",
]

type BundledAgent = Awaited<ReturnType<typeof loadBundle>>["agents"][number]

export function adaptAgent(agent: BundledAgent, mode: string): BundledAgent {
  if (agent.id !== "poteto-agent") return agent
  let instructions = agent.content.replace(
    "Read the `poteto-mode` skill's `SKILL.md` in full before doing any work, including its inline Principles index.",
    () => `Read ${potetoWorkerPath} before anything else and apply the complete OpenCode mode below, including its Principles section.`,
  )
  for (const sentence of cursorLookupSentences) instructions = instructions.replace(sentence + " ", "")
  return {
    ...agent,
    description: agent.description.replace("Reads the `poteto-mode` skill's `SKILL.md` in full", "Applies the complete OpenCode poteto-mode instructions supplied to the child"),
    content: `${instructions}\n\n${mode}`,
  }
}
