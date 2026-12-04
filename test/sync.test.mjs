import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

test('sync tracks content changes, keeps the accepted revision on failure and ignores bookkeeping', t => {
  const temporary = mkdtempSync(join(tmpdir(), 'pstack-sync-test-'))
  t.after(() => rmSync(temporary, { recursive: true, force: true }))
  const source = join(temporary, 'source')
  const plugin = join(temporary, 'plugin')
  cpSync('vendor/pstack', source, { recursive: true })
  mkdirSync(plugin)
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim()
  function commit() {
    git('add', '--force', '--all', '--', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'test: snapshot')
    return git('rev-parse', 'HEAD')
  }
  const sync = () => execFileSync(process.execPath, [resolve('scripts/sync.mjs'), '--checkout', source], { cwd: plugin, stdio: 'pipe' })
  const lock = () => JSON.parse(readFileSync(join(plugin, 'pstack.lock.json'), 'utf8'))
  git('init', '-q')
  const removed = 'skills/poteto-mode/playbooks/fixture.md'
  writeFileSync(join(source, removed), 'Temporary playbook\n')
  const initial = commit()
  sync()
  assert.equal(lock().commit, initial)
  const oldVersion = lock().version
  writeFileSync(join(source, 'SYNC-LOG.md'), 'Daily check\n')
  commit()
  sync()
  assert.equal(lock().commit, initial)

  const extraSkill = 'skills/fixture/SKILL.md'
  mkdirSync(join(source, 'skills/fixture'))
  writeFileSync(join(source, extraSkill), '---\nname: fixture\ndescription: Fixture\n---\nHello.\n')
  const prompt = 'agents/comment-sicko.md'
  writeFileSync(join(source, prompt), 'Changed fixture prompt\n', { flag: 'a' })
  rmSync(join(source, removed))
  const changed = commit()
  sync()
  assert.equal(lock().commit, changed)
  assert.equal(lock().version, oldVersion)
  const shipped = join(plugin, 'vendor/pstack')
  assert.deepEqual(readFileSync(join(shipped, prompt)), readFileSync(join(source, prompt)))
  assert.ok(existsSync(join(shipped, extraSkill)))
  assert.ok(!existsSync(join(shipped, removed)))
  sync()
  assert.equal(lock().commit, changed)
  writeFileSync(join(source, extraSkill), '[Missing](./missing.md)\n', { flag: 'a' })
  commit()
  assert.throws(sync, /Broken reference.*missing\.md/)
  assert.equal(lock().commit, changed)
  assert.doesNotMatch(readFileSync(join(shipped, extraSkill), 'utf8'), /Missing/)
})
