import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inventory } from './bundle.mjs'

const pin = JSON.parse(readFileSync(new URL('../pstack.lock.json', import.meta.url), 'utf8'))
const catalog = inventory(fileURLToPath(new URL('../vendor/pstack', import.meta.url)))
if (catalog.sha256 !== pin.sha256) throw new Error(`Distribution differs from pinned revision ${pin.commit}`)
console.log(JSON.stringify({ ...pin, ...catalog }, null, 2))
