import { join } from "node:path"
import { potetoDirectory } from "./bundle.ts"

export const potetoSkillPath = join(potetoDirectory, "SKILL.md")
export const potetoWorkerPath = join(potetoDirectory, "worker.md")

const delegation = `### Delegation

- Stay in the current session when running /poteto-mode. In native OpenCode 2.4.4, translate Cursor Task or the old OpenCode task to \`subagent\`, and \`subagent_type\` to \`agent\`. Use \`general\` for a general-purpose delegate and \`comment-sicko\` for the scoped comment specialist. Give Comment Sicko the caller's files or diff and then check its report and diff.
- Use \`agent: "poteto-agent"\` for pstack delegates. The kickoff starts with \`Read ${potetoWorkerPath} before anything else.\` followed by \`Read ${potetoSkillPath} in full.\` Include the task, scope, and verification. This leaves both files and their relative resources in the packaged snapshot.
- Native children run in the background. Continue a child with the returned \`sessionID\`. Follow its idle reports and preserve the existing model on same-agent follow-ups unless the user requests a change. Drop redundant \`run_in_background\` flags.
- A plain native child starts in the parent's checkout. For an isolated checkout, use the active host's worktree delegation workflow. In T3 Code, use its prescribed \`delegate_task\` with worktree isolation or other host-managed settings. Use the active host's permissions to enforce read-only tool access. If the required read-only mode, isolation, remote execution, or Cursor-only integration is unavailable, report the gap before launching or substituting anything. Native OpenCode's Explore agent has different instructions and permissions from a general read-only delegate.
- Use \`question\` for structured choices and \`todowrite\` for the phase list when the host exposes them. Resolve relative Markdown links from the file that contains them. Load named packaged skills through OpenCode's skill catalog or their absolute paths under ${join(potetoDirectory, "..")}.`

const models = `### Model selection

- Call \`pstack_models\` with the role before a fresh launch. It reads current settings and follows compatibility pointers. Read the resolved routing rule, when configured, and follow it alongside the workflow. A configured choice is an operator-authorized native model override. When the source is the setup defaults table, check the specific workflow's authored default before selecting a model.
- Keep panel entries and their order, including duplicate aliases. For a worker pool, pick one suitable candidate per brief according to the routing rule. For the cross-judge, use the first eligible real entry from a different family under that rule. Surface the failed role and model before considering any fallback. Use a fallback only when the operator and active host authorize it, and name the selection used.
- Pass the resolved \`provider/model#variant\` in native \`subagent.model\`. For \`inherit-parent\` and \`auto\`, use \`agent: "general"\` with its model unset, omit \`model\`, and keep the pstack kickoff paths when applicable. An omitted model on \`poteto-agent\` selects its own upstream default. Validate any effort adjustments against the catalog and preserve speed and family requirements. Report any default whose exact semantics the catalog cannot represent and ask for an operator decision before changing it.`

const setup = `### /setup-pstack on OpenCode

- Start with \`pstack_models\` without a role to obtain the live chat model IDs and variants, current role choices, and the canonical settings path. The returned path resolves any compatibility pointer or symbolic link. Read the current file there, including its budget and defaults headers, and apply the bundled setup workflow.
- Use native \`provider/model\` or \`provider/model#variant\` references from the catalog. When changing the requested effort, choose from the selected model's real variant IDs and preserve family and speed requirements. Report choices the host cannot represent. Ask for confirmation as specified by the skill.
- Write only the resolved settings path after confirmation. Leave compatibility pointer files intact. The next \`pstack_models\` call sees the new choices without restarting the server.`

const routedSkills = new Set([
  "architect", "arena", "automate-me", "figure-it-out", "how", "interrogate", "maintain-verification-skill",
  "no-comments", "poteto-mode", "recall", "reflect", "show-me-your-work", "swarm",
])
const history = `### OpenCode session history

For OpenCode 2.4.4, list sessions with the authorized directory or project filter and check the returned location before reading messages. Use the paginated GET /api/session/{sessionID}/message endpoint for full transcripts. The context endpoint covers only the messages since the last compaction. Use the active host's equivalent session tools when it owns the conversation history.`

export function adaptSkill(id: string, body: string) {
  const sections = []
  if (routedSkills.has(id) || /\bsubagent_type\b|\btask\s*\(OpenCode\)|\bTask\s+tool\b/.test(body)) sections.push(delegation)
  if (routedSkills.has(id) || /pstack-models\.(?:mdc|md)\b/.test(body)) sections.push(models)
  if (id === "setup-pstack") sections.push(setup)
  if (/\btranscripts?\b/i.test(body)) sections.push(history)
  if (sections.length === 0) return body
  return ["## OpenCode harness guide", "", "Apply these native mappings when the bundled instructions name a Cursor or older harness operation.", "", sections.join("\n\n"), "", body].join("\n")
}

export function adaptAgent(id: string, body: string) {
  if (id !== "poteto-agent") return body
  return `## OpenCode bundle\n\nRead ${potetoWorkerPath} before anything else. Read ${potetoSkillPath} in full before starting the task. These are the packaged worker instructions and mode for this agent. Use these paths for the upstream prompt below when a parent supplies no bundle paths.\n\n${body}`
}
