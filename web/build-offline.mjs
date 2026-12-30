import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Version the shell by its actual build so local dev builds also rotate.
const files = readdirSync('dist',{recursive:true})
  .filter(p=>p.includes('.') && p!=='index.html' && !p.endsWith('.map'))
  .map(p=>'/'+p)
const worker=readFileSync('offline-worker.js','utf8')
const id=createHash('sha256').update(readFileSync('dist/index.html')).update(worker).update(files.join()).digest('hex').slice(0,16)
writeFileSync('dist/offline-worker.js', 'const version='+JSON.stringify(id)+', files='+JSON.stringify(['/',...files])+'\n'+worker)
