import { once } from 'node:events'
import { createServer } from 'node:http'

export async function fixtureModel() {
  const pending = new Map()
  const systemPrompts = new Map()
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const input = JSON.parse(Buffer.concat(chunks).toString())
    if (input.messages) systemPrompts.set(input.model, input.messages.filter(message => ['system', 'developer'].includes(message.role)).map(message => message.content))
    const messages = JSON.stringify(input.messages)
    const command = [...pending.keys()].find(marker => messages.includes(marker))
    const canDelegate = input.tools?.some(tool => tool.function?.name === 'subagent')
    let delta = { role: 'assistant', content: 'Fixture complete.' }
    let finish = 'stop'
    if (command && canDelegate && input.model === 'parent') {
      delta = { role: 'assistant', tool_calls: pending.get(command).map(({ toolName = 'subagent', ...args }, index) => ({
        index, id: `call_${command}_${index}`, type: 'function',
        function: { name: toolName, arguments: JSON.stringify(args) },
      })) }
      finish = 'tool_calls'
      pending.delete(command)
    }
    const common = { id: 'fixture', model: input.model, created: 1 }
    if (input.stream) {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const choice of [{ delta, finish_reason: null }, { delta: {}, finish_reason: finish }]) {
        response.write(`data: ${JSON.stringify({ ...common, object: 'chat.completion.chunk', choices: [{ index: 0, ...choice }] })}\n\n`)
      }
      response.end('data: [DONE]\n\n')
    } else {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ ...common, object: 'chat.completion', choices: [{ index: 0, message: delta, finish_reason: finish }] }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    pending,
    systemPrompts,
    baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => { server.closeAllConnections(); server.close() },
  }
}
