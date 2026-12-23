// Does a server give out a Heme that is in HASHES? node hub-cloud/check.mjs https://YOUR-HUB [HASHES]
// It sees what the server gives to it. A server can give something else to one chosen person.
import fs from 'node:fs'
import path from 'node:path'
import { sha256 } from './build.mjs'

const [base, list = path.join(import.meta.dirname, 'HASHES')] = process.argv.slice(2)
if (!base) { console.error('usage: node hub-cloud/check.mjs https://YOUR-HUB'); process.exit(2) }
const get = async at => {
  const r = await fetch(new URL(at, base), { redirect: 'error', cache: 'no-store' })
  if (!r.ok) throw Error(`${at} answered ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}
try {
  const { page } = JSON.parse(await get('/version.json'))
  if (!/^[0-9a-f]{64}$/.test(page)) throw Error('/version.json names no page')
  const seen = { page: sha256(await get(`/p/${page}.txt`)), '/': sha256(await get('/')), '/sw.js': sha256(await get('/sw.js')) }
  if (seen.page !== page) throw Error('the page is not the one it says it is')
  const releases = []
  for (const line of fs.readFileSync(list, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue
    const m = /^([0-9a-f]{64})  (.+)$/.exec(line)
    if (m) releases.at(-1).hashes[m[2]] = m[1]; else releases.push({ name: line, hashes: {} })
  }
  for (const [what, hash] of Object.entries(seen)) console.log(`${hash}  ${what}`)
  const found = releases.findLast(r => Object.keys(seen).every(k => r.hashes[k] === seen[k]))
  if (!found) throw Error('no release in the list has these three. Unless you built it yourself, do not use it')
  console.log(`This is release ${found.name}.`)
} catch (e) { console.error('Not good: ' + e.message + '.'); process.exit(1) }
