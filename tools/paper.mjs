// Sheets as paper: what the kernel hands a body to print, laid out by headless Chrome on A4 and on Letter,
// with real page breaks, as PDF files and as pictures of their pages. Needs google-chrome and pdftoppm.
import fs from 'fs'
import path from 'path'
import { spawn, execFileSync } from 'child_process'

const sizes = { A4: [8.27, 11.69], Letter: [8.5, 11] }
/// Starts Chrome once; `print(html, file)` writes file-A4.pdf and file-Letter.pdf with a picture of each page,
/// and gives the number of pages for each paper. Null when there is no Chrome here.
export async function paper(dir) {
  try { execFileSync('google-chrome', ['--version']); execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }) } catch { return null }
  fs.mkdirSync(`${dir}/chrome`, { recursive: true })
  const chrome = spawn('google-chrome', ['--headless=new', '--no-first-run', '--password-store=basic', '--remote-debugging-port=0', `--user-data-dir=${dir}/chrome`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  process.on('exit', () => chrome.kill())
  const url = await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]) }) })
  const cdp = new WebSocket(url); await new Promise(r => cdp.onopen = r)
  let id = 0; const waiting = new Map()
  cdp.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id) } }
  const raw = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++id, r); cdp.send(JSON.stringify({ id, method, params, sessionId })) })
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank' }), { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  await send('Page.enable')
  return {
    async print(html, file) {
      // The sheet is loaded as the web body loads it: a document of its own, from text, with nothing around it.
      const { result: { frameTree } } = await send('Page.getFrameTree')
      await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
      await new Promise(r => setTimeout(r, 300))
      const pages = {}
      for (const [name, [w, h]] of Object.entries(sizes)) {
        const r = await send('Page.printToPDF', { paperWidth: w, paperHeight: h, printBackground: false, displayHeaderFooter: false, preferCSSPageSize: false })
        const pdf = `${file}-${name}.pdf`; fs.writeFileSync(pdf, Buffer.from(r.result.data, 'base64'))
        pages[name] = +execFileSync('pdfinfo', [pdf]).toString().match(/Pages:\s+(\d+)/)[1]
        execFileSync('pdftoppm', ['-png', '-r', '60', '-l', '3', pdf, `${file}-${name}`])
      }
      return pages
    },
    close() { cdp.close(); chrome.kill() },
  }
}
