import fs from 'fs'
const m=await WebAssembly.instantiate(fs.readFileSync(process.argv[2]),{})
const f=s=>BigInt.asUintN(64,m.instance.exports.app_check(s))
console.log(`namespace heme\n\n/// V8's answers.\nconst WANT_1: u64 = ${f(1n)}\nconst WANT_99: u64 = ${f(99n)}`)
