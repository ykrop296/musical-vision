import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
let html = await readFile(join(dist, 'index.html'), 'utf8')

// A single self-contained HTML document works over file:// on Windows, macOS and Linux.
const stylesheets = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+\.css)"[^>]*>/g)]
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"[^>]*><\/script>/g)]
if (stylesheets.length !== 1 || scripts.length !== 1) {
  throw new Error('Expected exactly one CSS and one JS bundle in Vite output')
}
const asset = url => join(dist, url.replace(/^\//, ''))
const css = await readFile(asset(stylesheets[0][1]), 'utf8')
const js = await readFile(asset(scripts[0][1]), 'utf8')

// The remote font is optional; removing its import makes the portable build fully offline.
const offlineCss = css.replace(/@import\s*(?:url\([^)]*\)|["'][^"']*["'])\s*;?/g, '')
// Use replacer functions: JS bundles contain "$&" sequences that String.replace would expand.
html = html.replace(stylesheets[0][0], () => `<style>${offlineCss.replace(/<\/style/gi, '<\\/style')}</style>`)
html = html.replace(scripts[0][0], '')
// Classic inline scripts run immediately, unlike deferred module scripts: place it after #root.
html = html.replace('</body>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body>`)
await writeFile(join(root, 'ОТКРЫТЬ Musical Vision.html'), html, 'utf8')
console.log('Portable offline launcher created: ОТКРЫТЬ Musical Vision.html')
