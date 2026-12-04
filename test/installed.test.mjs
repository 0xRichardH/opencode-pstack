import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { parse } from 'yaml'
import { inventory } from '../scripts/bundle.mjs'
import { fixtureModel } from './fixture-model.mjs'

test('packed plugin preserves the pinned distribution and loads every public skill through OpenCode', { timeout: 120_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'opencode-pstack-test-'))
  const project = join(root, 'project')
  mkdirSync(project)
  const cleanup = [() => rmSync(root, { recursive: true, force: true, maxRetries: 3 })]
  t.after(async () => { for (const action of cleanup.reverse()) await action() })
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', root], { encoding: 'utf8' }))
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', project, join(root, filename)], { timeout: 60_000 })
  const plugin = join(project, 'node_modules/opencode-pstack')
  const bundle = join(plugin, 'vendor/pstack')
  const catalog = inventory(bundle)
  const lock = JSON.parse(readFileSync('pstack.lock.json', 'utf8'))
  assert.equal(catalog.sha256, lock.sha256, 'npm install must preserve every upstream file, byte and executable bit')
  const password = randomBytes(20).toString('hex')
  const fixture = await fixtureModel()
  cleanup.push(fixture.close)
  const pointerPath = join(project, 'settings.md')
  const rolePath = join(project, 'models.md')
  writeFileSync(pointerPath, 'read models.md\n')
  writeFileSync(rolePath, 'feature, refactoring: fixture/first#high\narena runners: auto, auto, fixture/second#low\n')
  writeFileSync(join(project, 'opencode.json'), JSON.stringify({
    plugins: [{ package: plugin, options: { modelSettingsPath: pointerPath } }], model: 'fixture/parent',
    providers: { fixture: {
      env: ['PSTACK_FIXTURE_KEY'], package: '@opencode/ai/providers/openai-compatible',
      settings: { baseURL: fixture.baseURL },
      models: { parent: {}, first: { variants: [{ id: 'high' }] }, second: { variants: [{ id: 'low' }] } },
    } },
  }))
  const server = spawn('opencode', ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    cwd: project,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env.PATH,
      HOME: root,
      PSTACK_FIXTURE_KEY: 'local',
      OPENCODE_PASSWORD: password,
      OPENCODE_TEST_HOME: root,
      OPENCODE_DISABLE_MODELS_FETCH: '1',
      XDG_DATA_HOME: join(root, 'data'),
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_CACHE_HOME: join(root, 'cache'),
      XDG_STATE_HOME: join(root, 'state'),
    },
  })
  const closed = once(server, 'close')
  let errors = ''
  server.stderr.on('data', chunk => { errors = (errors + chunk).slice(-4000) })
  const timeout = setTimeout(() => server.kill('SIGKILL'), 90_000)
  cleanup.push(async () => {
    clearTimeout(timeout)
    server.kill('SIGKILL')
    await closed
  })
  let address
  for await (const line of createInterface({ input: server.stdout })) {
    address = line.match(/server listening on (http:\/\/\S+)/)?.[1]
    if (address) break
  }
  assert.ok(address, `Private OpenCode server failed to start: ${errors}`)
  async function api(path, body) {
    const response = await fetch(new URL(path, address), {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    })
    const text = await response.text()
    assert.ok(response.ok, `${path}: ${response.status} ${text.slice(0, 500)}`)
    return text ? JSON.parse(text).data : undefined
  }
  const location = new URLSearchParams({ 'location[directory]': project })
  let plugins = []
  for (let attempt = 0; attempt < 150; attempt++) {
    plugins = await api(`/api/plugin?${location}`)
    const failed = plugins.find(entry => entry.state.status === 'failed')
    if (failed) assert.fail(JSON.stringify(failed))
    if (plugins.some(entry => entry.id === 'opencode-pstack' && entry.state.status === 'active')) break
    await delay(100)
  }
  assert.ok(plugins.some(entry => entry.id === 'opencode-pstack'), JSON.stringify(plugins))
  const agents = await api(`/api/agent?${location}`)
  for (const path of catalog.agents) {
    const name = basename(path, '.md')
    assert.equal(agents.find(agent => agent.id === name)?.mode, 'subagent', `Missing agent ${name}`)
  }
  const skills = await api(`/api/skill?${location}`)
  const presented = name => skills.find(skill => skill.id === name)?.content
  const worker = agents.find(agent => agent.id === 'poteto-agent')
  assert.doesNotMatch(worker.description, /Reads .*SKILL\.md/)
  assert.doesNotMatch(presented('setup-pstack'), /\.cursor\/rules\/|alwaysApply: true/)
  assert.ok(worker.system.includes(presented('poteto-mode')))
  assert.doesNotMatch(worker.system, /~\/\.cursor\/plugins\/|In Claude Code, read|Read [^\n]+\/poteto-mode\/SKILL\.md in full/)
  assert.ok(worker.system.includes(join(bundle, 'skills/poteto-mode/worker.md')))
  assert.match(presented('setup-pstack'), /pstack_models.*without a role/)
  assert.match(presented('setup-pstack'), /Preserve existing rule frontmatter and pointer files/)
  assert.match(presented('teach'), /\/<name>.*skill picker/)
  assert.match(presented('recall'), /GET \/api\/session\/\{sessionID\}\/message/)
  assert.match(presented('arena'), /subagent\.model/)
  assert.match(presented('arena'), /sessionID.*GET \/api\/session\/\{sessionID\}\/message/)
  assert.match(presented('create-verification-skill'), /\.opencode\/skills\//)
  const commands = await api(`/api/command?${location}`)
  const { id } = await api('/api/session', { location: { directory: project } })
  const commandSession = await api('/api/session', { location: { directory: project } })
  const expectedCommands = []
  for (const path of catalog.skills) {
    const name = basename(dirname(path))
    const skill = skills.find(item => item.id === name)
    assert.equal(skill?.path, join(bundle, path), `Wrong source for ${name}`)
    const source = readFileSync(skill.path, 'utf8')
    const claudeWrapper = 'In Claude Code, read [the Claude Code adapter]'
    if (source.includes(claudeWrapper)) {
      assert.match(skill.content, /^## OpenCode harness guide/m, name)
      assert.ok(!skill.content.includes(claudeWrapper), name)
    }
    const frontmatter = parse(source.split(/^---\s*$/m)[1])
    assert.equal(skill.autoinvoke !== false, !frontmatter['disable-model-invocation'], name)
    if (frontmatter['user-invocable'] !== false) {
      assert.ok(commands.some(command => command.name === name), `Missing /${name}`)
      expectedCommands.push(name)
      await api(`/api/session/${commandSession.id}/command`, { name, text: `Check /${name} in the test fixture.` })
    }
    await api(`/api/experimental/session/${id}/skill`, { id: name, resume: false })
  }
  const messages = await api(`/api/session/${id}/context`)
  assert.deepEqual(new Set(messages.filter(item => item.type === 'skill').map(item => item.skill)), new Set(catalog.skills.map(path => basename(dirname(path)))))
  for (const path of catalog.automations) assert.ok(!skills.some(skill => skill.path === join(bundle, path)), path)
  await api(`/api/experimental/session/${commandSession.id}/wait`, {})
  const commandHistory = await api(`/api/session/${commandSession.id}/context`)
  assert.deepEqual(commandHistory.filter(item => item.type === 'user').flatMap(item => item.skills.map(skill => skill.id)), expectedCommands)
  t.diagnostic(`Verified ${catalog.files.length} upstream files, ${catalog.skills.length} skill activations and ${catalog.agents.length} agents at ${lock.commit}`)
  const parent = await api('/api/session', { location: { directory: project }, model: { providerID: 'fixture', id: 'parent' } })
  await api(`/api/session/${parent.id}/command`, { name: 'poteto-mode', text: 'Inspect the fixture.' })
  await api(`/api/experimental/session/${parent.id}/wait`, {})
  const invoked = (await api(`/api/session/${parent.id}/context`)).find(item => item.type === 'user' && item.text === 'Inspect the fixture.')
  assert.equal(invoked?.skills?.[0].id, 'poteto-mode')
  async function launch(marker, calls) {
    fixture.pending.set(marker, calls)
    await api(`/api/session/${parent.id}/prompt`, { text: marker })
    for (let attempt = 0; attempt < 100; attempt++) {
      const history = await api(`/api/session/${parent.id}/context`)
      const results = history.filter(item => item.type === 'assistant').flatMap(item => item.content)
        .filter(part => part.type === 'tool' && part.id.startsWith(`call_${marker}_`) && part.time.completed)
      if (results.length === calls.length) return results
      const failure = history.find(item => item.error)
      if (failure) assert.fail(JSON.stringify(failure.error))
      await delay(100)
    }
    assert.fail(`Native subagent call did not complete for ${marker}`)
  }
  const call = { agent: 'poteto-agent', description: 'Verify model routing', prompt: 'Reply with the fixture result.' }
  const readRole = role => ({ toolName: 'execute', code: `return await tools.pstack_models({role:${JSON.stringify(role)}})` })
  const lookup = async (marker, role) => JSON.stringify((await launch(marker, [readRole(role)]))[0].state)
  assert.match(await lookup('PSTACK_ROLE_INITIAL', 'refactoring'), /fixture\/first#high/)
  const panel = await lookup('PSTACK_PANEL', 'arena runners')
  assert.equal((panel.match(/inherit/g) ?? []).length, 2, panel)
  writeFileSync(rolePath, 'feature, refactoring: fixture/second#low\n')
  assert.match(await lookup('PSTACK_ROLE_CHANGED', 'feature'), /fixture\/second#low/)
  assert.equal(readFileSync(pointerPath, 'utf8'), 'read models.md\n')
  const routes = ['fixture/first#high', 'fixture/second#low']
  const toolResults = await launch('PSTACK_ROUTING', routes.map(model => ({ ...call, model })))
  assert.ok(toolResults.every(result => result.state.status === 'completed'), JSON.stringify(toolResults))
  const children = () => api(`/api/session?parentID=${parent.id}`)
  const spawned = await children()
  assert.deepEqual(spawned.map(child => `${child.model.providerID}/${child.model.id}#${child.model.variant}`).sort(), routes)
  assert.ok(spawned.every(child => child.agent === call.agent && child.parentID === parent.id))
  await launch('PSTACK_CONTINUE', [{ ...call, sessionID: spawned[0].id }])
  assert.equal((await children()).length, 2)
  for (const model of ['first', 'second']) {
    const instructions = JSON.stringify(fixture.systemPrompts.get(model))
    assert.ok(instructions.includes(JSON.stringify(presented('poteto-mode')).slice(1, -1)), model)
    assert.doesNotMatch(instructions, /~\/\.cursor\/plugins\/|In Claude Code, read/)
  }
  const invalid = await launch('PSTACK_INVALID', [{ ...call, model: 'fixture/first#missing' }])
  assert.match(JSON.stringify(invalid[0].state), /variant.*missing/i)
  assert.equal((await children()).length, 2)
  await launch('PSTACK_INHERIT', [{ ...call, agent: 'comment-sicko' }])
  assert.equal((await children()).find(child => child.agent === 'comment-sicko')?.model.id, 'parent')
  const missingDefault = await launch('PSTACK_MISSING_DEFAULT', [call])
  assert.match(JSON.stringify(missingDefault[0].state), /claude-opus-5-5-xhigh-fast/)
  assert.equal((await children()).length, 3)
})
