import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=new URL('.',import.meta.url)
const db=new DatabaseSync(':memory:')
db.exec(readFileSync(new URL('schema.sql',root),'utf8'))
const env={COMMUNITY:{
  prepare(q){
    const statement=db.prepare(q)
    let values=[]
    return {bind(...v){values=v;return this},all(){return {results:statement.all(...values)}},run(){return statement.run(...values)}}
  },
  batch(ops){return ops.map(op=>op.all())}
}}
const code=readFileSync(new URL('worker.mjs',root),'utf8').replace('/*RACES*/ []','["2025_12","2023_22"]')
const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const origin='https://laprewind.pages.dev'
const voter=crypto.randomUUID()
const post=(body,path='votes',source=origin)=>app.fetch(new Request(origin+'/community/'+path,{method:'POST',headers:{Origin:source,'X-LapRewind':'library'},body:JSON.stringify(body)}),env)
for(const race of ['2025_12','2025_12','2023_22'])assert.deepEqual(await (await post({race,voter})).json(),{[race]:1})
assert.equal((await post({race:'2023_22',voter},'votes','https://other.example')).status,403)
assert.equal((await post({race:'2023_99',voter})).status,400)
assert.equal((await post({race:'2023_22',voter:'bad'})).status,400)
assert.deepEqual(await (await post({race:'2023_22',voter:crypto.randomUUID()})).json(),{'2023_22':2})
assert.deepEqual(await (await app.fetch(new Request(origin+'/community/votes'),env)).json(),{'2023_22':2})
for(let i=0;i<2;i++)assert.equal((await post({},'coffee')).status,204)
assert.equal(db.prepare('SELECT clicks FROM coffee_clicks').get().clicks,2)
assert.equal((await app.fetch(new Request(origin+'/community/coffee'),env)).status,405)
console.log('Pass: ballot insert, duplicates, replacement, totals, validation, cross-origin rejection and private click counter')
