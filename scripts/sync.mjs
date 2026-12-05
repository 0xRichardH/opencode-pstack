import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { inventory } from './bundle.mjs'

const repository = 'https://github.com/cursor/plugins'
const path = 'harness/pstack/claude-code'
const { values } = parseArgs({ options: { checkout: { type: 'string' }, revision: { type: 'string' } } })
const destination = resolve('vendor/pstack')
const lockFile = resolve('pstack.lock.json')
const previous = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : undefined
if (existsSync(destination) && inventory(destination).sha256 !== previous?.sha256) {
  throw new Error('The existing vendor tree differs from pstack.lock.json. Resolve local changes before syncing.')
}
const temporary = mkdtempSync(resolve('.pstack-sync-'))
try {
  const checkout = values.checkout ? resolve(values.checkout) : join(temporary, 'upstream')
  if (!values.checkout) execFileSync('git', ['clone', '--quiet', '--no-checkout', '--filter=blob:none', '--depth=1', '--branch=main', repository, checkout])
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { maxBuffer: 128 * 1024 * 1024 })
  const commit = git('rev-parse', '--verify', '--end-of-options', `${values.revision ?? 'HEAD'}^{commit}`).toString().trim()
  const stage = join(temporary, 'snapshot')
  mkdirSync(stage)
  execFileSync('tar', ['-xf', '-', '-C', stage], { input: git('archive', `${commit}:${path}`) })
  const { sha256, skills, agents, playbooks, automations } = inventory(stage)
  const { version } = JSON.parse(readFileSync(join(stage, 'plugin.json'), 'utf8'))
  if (typeof version !== 'string' || !version) throw new Error('Upstream plugin.json requires a version')
  const manifest = JSON.parse(readFileSync(join(stage, '.claude-plugin/plugin.json'), 'utf8'))
  if (manifest.name !== 'pstack' || manifest.version !== version) {
    throw new Error('Expected the pstack Claude manifest to match the distribution version')
  }
  if (sha256 === previous?.sha256 && previous.repository === repository && previous.path === path && existsSync(destination)) {
    console.log(`Shipped contents match ${previous.commit}`)
  } else {
    const lock = { repository, path, commit, version, sha256 }
    const packageFile = resolve('package.json')
    const npmLockFile = resolve('package-lock.json')
    const packageManifest = JSON.parse(readFileSync(packageFile, 'utf8'))
    const npmLock = JSON.parse(readFileSync(npmLockFile, 'utf8'))
    const metadata = new Map([
      [packageFile, { ...packageManifest, version }],
      [npmLockFile, { ...npmLock, version, packages: { ...npmLock.packages, '': { ...npmLock.packages[''], version } } }],
      [lockFile, lock],
    ])
    const stagedMetadata = [...metadata].map(([file, value], index) => {
      const staged = join(temporary, `metadata-${index}`)
      const original = existsSync(file) ? join(temporary, `original-${index}`) : undefined
      if (original) copyFileSync(file, original)
      writeFileSync(staged, `${JSON.stringify(value, null, 2)}\n`)
      return { file, staged, original }
    })
    mkdirSync(resolve('vendor'), { recursive: true })
    const backup = join(temporary, 'previous')
    const replacedMetadata = []
    if (existsSync(destination)) renameSync(destination, backup)
    try {
      renameSync(stage, destination)
      for (const entry of stagedMetadata) {
        renameSync(entry.staged, entry.file)
        replacedMetadata.push(entry)
      }
    } catch (error) {
      if (existsSync(destination)) renameSync(destination, stage)
      if (existsSync(backup)) renameSync(backup, destination)
      for (const { file, original } of replacedMetadata.reverse()) {
        if (original) renameSync(original, file)
        else rmSync(file)
      }
      throw error
    }
    console.log(`Imported ${version} at ${commit}: ${skills.length} skills, ${agents.length} agents, ${playbooks.length} playbooks, ${automations.length} opt-in automation skills`)
  }
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
