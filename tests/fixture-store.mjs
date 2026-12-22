import { readFile, writeFile, mkdir, appendFile, rename } from 'node:fs/promises'
import path from 'node:path'
const json = text => JSON.parse(text.replace(/^\uFEFF/, ''))
export async function readLines(file) {
  let contents
  try { contents = await readFile(file, 'utf8') } catch (e) { if (e.code === 'ENOENT') return []; throw e }
  const lines = contents.trimEnd().split('\n').filter(Boolean)
  const rows = []
  for (let i = 0; i < lines.length; i++) {
    try { rows.push(json(lines[i])) } catch (e) { throw new Error(`${file} ${i + 1}행 JSON 오류. 파일을 복구한 후 재시작하세요: ${e.message}`) }
  }
  return rows
}
function fixtureName(name){
  if(name.includes('.'))return name
  return name+(['chat','history'].includes(name)?'.jsonl':'.json')
}
export class Store {
  constructor(directory) { this.directory = directory; this.queue = Promise.resolve() }
  async get(name,fallback) {
    const {readJson}=await import('../server/model.mjs')
    return readJson(path.join(this.directory,fixtureName(name)),fallback)
  }
  async init() { await mkdir(this.directory, { recursive: true }) }
  run(operation) { const result = this.queue.then(operation); this.queue = result.catch(() => {}); return result }
  set(name, value) { return this.run(async () => { const file = path.join(this.directory, fixtureName(name)); const temp = file + '.tmp'; await writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8'); await rename(temp, file) }) }
  append(name, value) { return this.run(() => appendFile(path.join(this.directory, fixtureName(name)), JSON.stringify(value) + '\n', 'utf8')) }
  replaceLines(name, rows) { return this.run(async () => { const file = path.join(this.directory, fixtureName(name)), temp = file + '.tmp'; await writeFile(temp, rows.map(row => JSON.stringify(row)).join('\n') + '\n', 'utf8'); await rename(temp, file) }) }
}
