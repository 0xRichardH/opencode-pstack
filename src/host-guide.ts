import { join } from "node:path"
import { potetoDirectory } from "./bundle.ts"

const potetoWorkerPath = join(potetoDirectory, "worker.md")

const skillsDirectory = join(potetoDirectory, "..")
const claudeWrapper = /^In Claude Code, read \[the Claude Code adapter\]\(\.\.\/\.\.\/docs\/harness\/claude-code\.md\)[^\r\n]*\r?\n(?:\r?\n)?/m

const invocation = `### Skill invocation

- For an explicit OpenCode invocation, use \`/<name>\` or the skill picker. Use the bare skill name for \`skill\` when the tool offers it. When a workflow routes to a skill that the tool does not offer, including explicit-only skills, read its active catalog path or the packaged copy at \`${skillsDirectory}/<name>/SKILL.md\` and follow it with this guide. Resolve relative links from the file that contains them.
- Map \`AskQuestion\` to \`question\` and the todolist to \`todowrite\` when available. Otherwise use chat for structured choices and maintain the phase list in the session. Follow the workflow's existing conditions for asking and for opening a list.`

const delegation = `### Delegation

- Stay in the current session when running /poteto-mode. In native OpenCode 2.4.4, translate Cursor \`Task\` or the old OpenCode \`task\` to \`subagent\`, and \`subagent_type\` to \`agent\`. Map \`generalPurpose\` to \`general\`. The packaged \`poteto-agent\` and \`comment-sicko\` keep their IDs. Give Comment Sicko the caller's scope and check its report and diff.
- Start pstack kickoffs with \`Read ${potetoWorkerPath} before anything else.\` The named poteto-agent receives this OpenCode edition of poteto-mode in its system instructions. If a workflow selects a general agent that needs the mode, pass the adapted instructions from this session with its brief. Put file attachments in the prompt as paths, along with the task, scope, and verification.
- Native children run in the background without a \`run_in_background\` field. Use the idle reports for results. Where the workflow calls for a child transcript, use its returned \`sessionID\` and confirm its parent and workspace before reading the paginated \`GET /api/session/{sessionID}/message\` endpoint or the host equivalent. Continue a child only where the workflow calls for resuming it. Use the same \`sessionID\` and preserve its model on same-agent follow-ups unless the user requests a change.
- A plain native child starts in the parent's checkout. Map \`environment: "cloud"\` to the active host's worktree delegation and pass the requested base through that workflow when the skill sets \`cloud_base_branch\`. In T3 Code, use its prescribed \`delegate_task\` with worktree isolation or other host-managed settings. Enforce \`readonly\` through host permissions. Native OpenCode's Explore agent has different instructions and permissions from a general read-only delegate. If a required permission, isolated checkout, or operation on a Cursor cloud agent itself is unavailable, report the gap and honor the workflow's dependency on it.`

const models = `### Model selection

- Call \`tools.pstack_models({ role })\` in Code Mode before a fresh launch. This is the lookup for the Cursor model rule. It reads current settings and follows compatibility pointers. Read the resolved routing rule, when configured, and follow it alongside the workflow. A configured choice is an operator-authorized native model override. When the source is the setup defaults table, check the specific workflow's authored default before selecting a model.
- Keep panel entries and their order, including duplicate aliases. For a worker pool, pick one suitable candidate per brief according to the routing rule. For the cross-judge, use the first eligible real entry from a different family under that rule. Surface the failed role and model and follow the workflow's fallback order within the operator's routing rule and active host's permissions. Name the selection used.
- Pass the resolved \`provider/model#variant\` in native \`subagent.model\`. For \`inherit-parent\` and \`auto\`, omit \`model\` on an agent with no model of its own. When the workflow uses \`poteto-agent\`, use \`agent: "general"\` with its model unset and keep the pstack kickoff paths. Omitting the model on \`poteto-agent\` requests its own upstream default. Validate effort adjustments against the catalog and preserve speed and family requirements. If a workflow default has no exact native equivalent and its permitted fallback cannot resolve it, report the gap and ask the operator to choose.`

const setup = `### /setup-pstack on OpenCode

- Start with \`pstack_models\` without a role (\`tools.pstack_models({})\`) to obtain the live chat model IDs and variants, current role choices, and the canonical settings path. Use the returned \`settingsPath\` throughout the setup steps. Read the existing file there for the budget and defaults headers.
- Apply the skill's budget and confirmation steps to native \`provider/model\` or \`provider/model#variant\` references. Use the catalog's real variants for the requested effort and preserve family and speed requirements. The slug rewrite rules apply to matching legacy Cursor slugs. Resolve any resulting defaults against the native catalog and mark unavailable choices for the workflow's confirmation step.
- After confirmation, write the resolved settings file. Preserve existing rule frontmatter and pointer files. A new OpenCode-only file needs only the \`# defaults\` and \`# budget\` lines and the confirmed role lines. The next \`pstack_models\` call sees the new choices without restarting the server.`

const routedSkills = new Set([
  "architect", "arena", "automate-me", "figure-it-out", "how", "interrogate", "maintain-verification-skill",
  "no-comments", "no-prose", "poteto-help", "poteto-mode", "recall", "reflect", "show-me-your-work", "swarm", "teach",
])
const skillPlacement = new Set([
  "automate-me", "create-formal-verification-skill", "create-verification-skill", "maintain-verification-skill", "reflect",
])
const paths = `### Skill locations

For the OpenCode project skill being created, copied, or maintained, use \`.opencode/skills/\` in place of \`.cursor/skills/\`. For user skills, use \`~/.config/opencode/skills/\` or the active OpenCode config directory's \`skills/\`. Preserve the workflow's choice of project or user scope and any existing active skill's location. Treat the installed pstack bundle as a source copy.`

const history = `### OpenCode session history

Map Cursor's \`agent-transcripts/\` to the active host's session history. In OpenCode 2.4.4, list sessions with the authorized directory or project filter and check the returned location before reading messages. Use the paginated GET /api/session/{sessionID}/message endpoint for full transcripts. The context endpoint covers only the messages since the last compaction.`

const potetoTools = `### Tools outside pstack

- For Cursor's \`create-skill\`, use the active skill authoring tool or the Agent Skills format. If \`/deslop\` is unavailable, reread the diff and remove unnecessary additions before commit. If \`control-ui\` or \`control-cli\` is unavailable, drive the same UI or CLI using the available browser or PTY tools. Keep the authored verification and review gates.
- Map \`/loop\` to the active host's scheduling or wait mechanism, using the workflow's condition and cadence. Use the workflow's forge commands for PR operations when the host has no equivalent PR tool. Use available Bugbot results as review evidence. If a step needs a Cursor-only integration, such as starting Bugbot or a Cursor routine, report which step needs it and keep any later requirements that depend on its result.`

const help = `### pstack help on OpenCode

For OpenCode installation, refer to the opencode-pstack plugin and its README. Use the bare commands shown above. To explain setup state, use \`pstack_models\` and its \`settingsExist\` result. New role choices are available on the next lookup. Describe Cursor Custom Modes and Claude Code installation only when the user is asking about those hosts.`

const routines = `### Cursor Automations

The routine, webhook wake, and sender-key workflow requires Cursor Automations. Use its tools when the active host exposes them. If they are unavailable, identify the blocked steps and their required outputs, including the routine URL or key. A generic OpenCode session or scheduler supplies neither.`

export function adaptSkill(id: string, body: string) {
  let content = body.replace(claudeWrapper, "")
  if (id === "setup-pstack") {
    content = content
      .replaceAll("`~/.cursor/rules/pstack-models.mdc`", "the `settingsPath` returned by `pstack_models`")
      .replace(", an always-applied rule that sets", ", the settings file that sets")
      .replace("with `alwaysApply: true`, the `# defaults: 3` line", "with the existing frontmatter (if present), the `# defaults: 3` line")
      .replace(/^---\r?\ndescription: pstack per-role model choices[^\n]*\nalwaysApply: true\r?\n---\r?\n/m, "")
  }
  if (id === "poteto-mode") {
    content = content
      .replace(/^Bundled skills live at .*$/m, `Bundled playbooks and scripts resolve from ${potetoDirectory}. Each leaf skill lives under ${skillsDirectory}/<name>/SKILL.md.`)
      .replace(", plus this file's absolute path for a `poteto-agent`", "")
      .replaceAll("`~/.cursor/rules/pstack-models.mdc`", "the settings file resolved by `pstack_models`")
  }
  const sections: string[] = []
  if (routedSkills.has(id) || /\bsubagent_type\b|\btask\s*\(OpenCode\)|\bTask\s+tool\b/.test(body)) sections.push(delegation)
  if (id !== "setup-pstack" && (routedSkills.has(id) || /pstack-models\.(?:mdc|md)\b/.test(body))) sections.push(models)
  if (id === "setup-pstack") sections.push(setup)
  if (skillPlacement.has(id)) sections.push(paths)
  if (/\btranscripts?\b/i.test(body) || id === "poteto-mode") sections.push(history)
  if (id === "poteto-mode" || id === "automate-me") sections.push(potetoTools)
  if (id === "poteto-help") sections.push(help)
  if (id === "make-bot-ui") sections.push(routines)
  if (sections.length === 0 && content === body) return body
  return ["## OpenCode harness guide", "Apply these native mappings to the bundled workflow and its referenced files.", invocation, ...sections, content].join("\n\n")
}

export function adaptAgent(id: string, body: string, mode: string) {
  if (id !== "poteto-agent") return body
  const instructions = body.replace(/Read the `poteto-mode` skill's `SKILL\.md` in full before doing any work,[\s\S]*?stop and tell your parent\./, `Read ${potetoWorkerPath} before anything else and apply the complete OpenCode mode below, including its Principles section.`)
  return `${instructions}\n\n${mode}`
}
