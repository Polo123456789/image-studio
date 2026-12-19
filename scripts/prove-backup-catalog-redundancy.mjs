// Offline counterexample search using only fresh in-memory fixture databases.
import fs from 'node:fs'
import crypto from 'node:crypto'
import Database from 'better-sqlite3'
import ts from 'typescript'
const source=fs.readFileSync('server/utils/backup.ts','utf8')
const ast=ts.createSourceFile('backup.ts',source,ts.ScriptTarget.Latest,true)
const declarations={}
function visit(node){if(ts.isVariableDeclaration(node)&&['requiredSchema','requiredIndexes','requiredForeignKeys'].includes(node.name.getText(ast)))declarations[node.name.getText(ast)]=node.initializer.getText(ast);ts.forEachChild(node,visit)}visit(ast)
const values=Object.fromEntries(Object.entries(declarations).map(([name,text])=>[name,new Function('return ('+text+')')()]))
const expected=source.match(/const expectedSchemaHash = '([^']+)'/)[1]
const migrations=fs.readdirSync('server/db/migrations').filter(p=>p.endsWith('.sql')).sort().map(p=>fs.readFileSync('server/db/migrations/'+p,'utf8'))
function check(change){const db=new Database(':memory:');for(const sql of migrations)db.exec(sql);change(db)
 const columns=Object.entries(values.requiredSchema).every(([table,list])=>{const found=new Set(db.prepare(`pragma table_info(${table})`).all().map(x=>x.name));return list.every(x=>found.has(x))})
 const indexes=new Set(db.prepare("select name from sqlite_master where type = 'index'").all().map(x=>x.name))
 const keys=Object.entries(values.requiredForeignKeys).every(([table,list])=>{const found=new Set(db.prepare(`pragma foreign_key_list(${table})`).all().map(x=>`${x.from}:${x.table}:${x.to}`));return list.every(x=>found.has(x))})
 const rows=db.prepare("select type,name,tbl_name,sql from sqlite_master where name not like 'sqlite_%' and name != '__drizzle_migrations' order by type,name").all()
 const hash=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')
 const result={hash,hashAccepts:hash===expected,catalogAccepts:columns&&keys&&values.requiredIndexes.every(x=>indexes.has(x))};db.close();return result}
const cases={current:()=>{},missingColumn:db=>db.exec('ALTER TABLE assets RENAME COLUMN hash TO other_hash'),missingIndex:db=>db.exec('DROP INDEX studio_variants_image_hash_index'),extraColumn:db=>db.exec('ALTER TABLE assets ADD COLUMN extra text'),extraTable:db=>db.exec('CREATE TABLE extra (id integer)'),sameIndexNameWrongDefinition:db=>db.exec('DROP INDEX studio_variants_image_hash_index; CREATE INDEX studio_variants_image_hash_index ON studio_variants(label)')}
const results=Object.entries(cases).map(([name,change])=>({name,...check(change)}))
if(!results[0].hashAccepts||!results[0].catalogAccepts)throw Error('Fixture does not match deployed schema contract')
if(results.some(x=>x.hashAccepts&&!x.catalogAccepts))throw Error('Counterexample found')
const a=source.indexOf('    const requiredSchema:'),b=source.indexOf('    const schemaRows =',a)
const result={expectedHash:expected,results,potentialRemovedNonblankLines:source.slice(a,b).split('\n').filter(x=>x.trim()).length+3,conclusion:'No counterexample in these fixtures. Exact hash is stricter than required catalogs in extra-column/table/wrong-index cases.',limits:['Not proof against malicious SQLite files or parser/version anomalies.','Fresh connection and trustworthy SQLite catalog parsing are required for the logical implication.','Integrity check, data foreign_key_check, legacy upgrades and hash comparison must remain.','No production validation was removed.']}
const output=process.argv[2]||'docs/code-reduction/round-9/backup-proof.json';fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2))
