import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export function inventory(root) {
  const files = []
  function visit(directory) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) visit(path)
      else if (entry.isFile()) files.push(path)
      else throw new Error(`Unsupported upstream entry ${path}`)
    }
  }
  visit('')
  files.sort()
  const digest = createHash('sha256')
  for (const path of files) {
    const absolute = join(root, path)
    const bytes = readFileSync(absolute)
    const executable = Boolean(statSync(absolute).mode & 0o111)
    digest.update(`${path}\0${executable ? '755' : '644'}\0${bytes.length}\0`).update(bytes)
    if (path.endsWith('.md')) {
      for (const [, href] of bytes.toString().matchAll(/\]\((\.{1,2}\/[^\s)#]+)(?:#[^\s)]*)?\)/g)) {
        if (!existsSync(resolve(dirname(absolute), href))) throw new Error(`Broken reference ${path} -> ${href}`)
      }
    }
  }
  for (const required of ['LICENSE', 'plugin.json', 'skills/poteto-mode/worker.md', 'skills/poteto-mode/SKILL.md', 'agents/poteto-agent.md', 'agents/comment-sicko.md']) {
    if (!files.includes(required)) throw new Error(`Missing required upstream file ${required}`)
  }
  return {
    sha256: digest.digest('hex'),
    files,
    skills: files.filter(path => /^skills\/[^/]+\/SKILL\.md$/.test(path)),
    agents: files.filter(path => /^agents\/[^/]+\.md$/.test(path)),
    playbooks: files.filter(path => path.includes('/playbooks/') && path.endsWith('.md')),
    automations: files.filter(path => path.startsWith('automations/') && path.endsWith('/SKILL.md')),
  }
}
