// How many test sentences also stand, letter for letter after folding, among the made-up ones: those would flatter a way.
import fs from 'fs'
import { allSaid } from './said.mjs'
import { norm } from './ngram.mjs'
const here = import.meta.dirname
const seeds = new Set(fs.readdirSync(`${here}/seeds`).flatMap(f => fs.readFileSync(`${here}/seeds/${f}`, 'utf8').split('\n').filter(l => l && !l.startsWith('#')).map(l => norm(l.split('\t')[1] ?? ''))))
const test = allSaid(`${here}/said`), same = test.filter(r => seeds.has(norm(r.sentence)))
console.log(`${same.length} of ${test.length} test sentences are also made-up ones:`, same.map(r => r.sentence).join(' | '))
