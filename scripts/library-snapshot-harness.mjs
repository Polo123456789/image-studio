import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti'
import { createError } from 'h3'

const root = await mkdtemp(join(tmpdir(), 'library-snapshot-'))
process.env.IMAGE_STUDIO_DB_PATH = join(root, 'fixture.db')
globalThis.createError = createError
let sqlite, connection, documentFixture
try {
  execFileSync('node', ['node_modules/drizzle-kit/bin.cjs', 'migrate'], { stdio: 'pipe' })
  sqlite = new Database(process.env.IMAGE_STUDIO_DB_PATH)
  const project = sqlite.prepare('INSERT INTO studio_projects(id,slug,project_name,brief,created_at,updated_at) VALUES(?,?,?, ?,1000,1000)')
  const concept = sqlite.prepare("INSERT INTO studio_concepts(id,project_id,concept_key,title,subtitle,rationale,position,created_at,updated_at) VALUES(?,?,?,'Title','Sub','Reason',0,1000,1000)")
  const format = sqlite.prepare("INSERT INTO studio_concept_formats(id,concept_id,ratio,is_preview_source,prompt_draft,active_variant_key,created_at,updated_at) VALUES(?,?,'1:1',0,'Draft',?,1000,1000)")
  const variant = sqlite.prepare("INSERT INTO studio_variants(format_id,variant_key,label,mode,prompt,image_url,thumbnail_url,created_at) VALUES(?,?,'Fixture',?,?, '/fixture.png','',?)")
  sqlite.transaction(() => {
    for (const [index, name] of ['\u{10000}', '\ue000', 'Alpha', 'alpha', 'Ñ', 'Empty'].entries()) {
      project.run(index+1, `project-${index+1}`, name, '{}')
    }
    for (let id=1; id<=500; id++) {
      concept.run(id, id%5+1, `c${id}`)
      format.run(id, id, id===1 ? 'missing' : 'v9')
      for (let n=0; n<10; n++) variant.run(id, `v${n}`, n%2 ? 'final' : 'preview', n===0 ? 'Needle %_\\' : 'Prompt', 1000+n%2)
    }
    sqlite.exec('UPDATE studio_concepts SET discarded_at=1000 WHERE id=2')
  })()
  const jiti = createJiti(import.meta.url)
  const baseline = jiti('../tests/fixtures/library-before.ts')
  const { openDocumentWorkspace } = jiti('../server/utils/documents/bootstrap.ts')
  documentFixture = openDocumentWorkspace(join(root,'documents'), { migrationsFolder: resolve('server/db/migrations') })
  const iso = value => new Date(value * 1000).toISOString()
  for (const project of sqlite.prepare('SELECT * FROM studio_projects ORDER BY id').all()) {
    const concepts=sqlite.prepare('SELECT * FROM studio_concepts WHERE project_id=? ORDER BY position,id').all(project.id).map(concept=>({
      discarded:concept.discarded_at!==null,
      value:{id:concept.concept_key,title:concept.title,subtitle:concept.subtitle,rationale:concept.rationale,creativeStyleId:null,creativeStyleName:null,selectedRatio:'1:1',approvedAt:null,
      formats:sqlite.prepare('SELECT * FROM studio_concept_formats WHERE concept_id=? ORDER BY id').all(concept.id).map(format=>({ratio:format.ratio,isPreviewSource:false,promptDraft:format.prompt_draft,generationError:null,activeVariantId:format.active_variant_key,
      variants:sqlite.prepare('SELECT * FROM studio_variants WHERE format_id=? ORDER BY created_at DESC,id DESC').all(format.id).map(v=>({id:v.variant_key,label:v.label,mode:v.mode,prompt:v.prompt,imageUrl:v.image_url,thumbnailUrl:v.thumbnail_url,createdAt:iso(v.created_at),reviewRating:v.review_rating,reviewExcluded:Boolean(v.review_excluded)}))}))}
    }))
    const content={brief:{projectName:project.project_name,goal:'Fixture',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1']},concepts:concepts.filter(c=>!c.discarded).map(c=>c.value),archivedConcepts:concepts.filter(c=>c.discarded).map(c=>c.value)}
    documentFixture.database.prepare('INSERT INTO project_documents(id,slug,document,created_at,updated_at) VALUES(?,?,?,?,?)').run(project.id,project.slug,JSON.stringify(content),iso(project.created_at),iso(project.updated_at))
  }
  for(const row of sqlite.prepare('SELECT p.slug,c.concept_key,f.ratio,f.id FROM studio_concept_formats f JOIN studio_concepts c ON c.id=f.concept_id JOIN studio_projects p ON p.id=c.project_id ORDER BY f.id').all()) documentFixture.database.prepare('INSERT INTO document_format_order(id,project_slug,concept_id,ratio) VALUES(?,?,?,?)').run(row.id,row.slug,row.concept_key,row.ratio)
  for(const row of sqlite.prepare('SELECT p.slug,c.concept_key,f.ratio,v.variant_key,v.id FROM studio_variants v JOIN studio_concept_formats f ON f.id=v.format_id JOIN studio_concepts c ON c.id=f.concept_id JOIN studio_projects p ON p.id=c.project_id ORDER BY v.id').all()) documentFixture.database.prepare('INSERT INTO document_variant_order(ordinal,project_slug,concept_id,ratio,variant_id) VALUES(?,?,?,?,?)').run(row.id,row.slug,row.concept_key,row.ratio,row.variant_key)
  process.env.IMAGE_STUDIO_DB_PATH=join(root,'documents/db/local.db')
  process.env.IMAGE_STUDIO_UPLOADS_ROOT=join(root,'documents/uploads')
  const current = jiti('../server/utils/library.ts')
  connection = jiti('../server/db/client.ts')
  const beforeStore = jiti('../tests/fixtures/document-store-before.ts').createProjectDocumentStore(connection.documentWorkspace.database)
  const unoptimized = jiti('../tests/fixtures/document-library-before.ts').createLibrary({ all: beforeStore.all, formatId: beforeStore.formatId, variantOrder: beforeStore.ordinal })
  const cases = [{}, {sort:'project'}, {sort:'versions'}, {query:'NEEDLE'}, {query:'%_\\'}, {query:'ñ'},
    {folder:'project-6'}, {folder:'missing'}, {collection:'previews-legado'}, {collection:'ratio:1:1'},
    {collection:'entrega:1:1'}, {collection:'legado:1:1'}, {collection:'unknown'}, {page:9999,pageSize:2},
    {page:-1,pageSize:-4}, {page:NaN,pageSize:Infinity}, {page:Infinity,pageSize:1}]
  for (const input of cases) {
    const expected = baseline.getLibraryData(input)
    assert.deepEqual(current.getLibraryData(input), expected, JSON.stringify(input))
    assert.deepEqual(unoptimized.get(input), expected, JSON.stringify(input))
  }
  for (const id of [3,200,500]) {
    assert.deepEqual(current.getLibraryImageDetail(id), baseline.getLibraryImageDetail(id))
    assert.deepEqual(unoptimized.detail(String(id)), baseline.getLibraryImageDetail(id))
  }
  for (const id of [1,2,9999]) {
    const error = fn => {try {fn();return null} catch(e) {return [e.statusCode,e.statusMessage]}}
    assert.deepEqual(error(()=>current.getLibraryImageDetail(id)),error(()=>baseline.getLibraryImageDetail(id)))
    assert.deepEqual(error(()=>unoptimized.detail(String(id))),error(()=>baseline.getLibraryImageDetail(id)))
  }
  if (process.env.LIBRARY_PROFILE_PATH) {
    const { profileLibrary } = await import('./library-profile.mjs')
    const profile = profileLibrary(connection.documentWorkspace, () => current.getLibraryData())
    await writeFile(process.env.LIBRARY_PROFILE_PATH, JSON.stringify(profile, null, 2))
  }
  const runners = [() => baseline.getLibraryData(), () => unoptimized.get(), () => current.getLibraryData()]
  const rounds = Math.max(1, Math.min(10, Number(process.env.LIBRARY_BENCHMARK_ROUNDS) || 1))
  const medians = []
  for (const run of runners) for (let index=0; index<3; index++) run()
  for (let round=0; round<rounds; round++) {
    const samples = [[],[],[]]
    for (let index=0; index<9; index++) for (let offset=0; offset<3; offset++) {
      const implementation = (round + index + offset) % 3
      const start = performance.now()
      runners[implementation]()
      samples[implementation].push(performance.now() - start)
    }
    medians.push(samples.map(values => values.sort((a,b)=>a-b)[4]))
  }
  const median = index => medians.map(row=>row[index]).sort((a,b)=>a-b)[Math.floor(rounds/2)]
  const result={queries:cases.length,details:3,errors:3,variants:5000,unicodeBinaryOrder:true,
    beforeMedianMs:median(0),unoptimizedMedianMs:median(1),afterMedianMs:median(2),
    repetitions:medians.map(([normalizedMs,documentBeforeMs,solutionMs])=>({normalizedMs,documentBeforeMs,solutionMs}))}
  if(process.env.TEST_RESULT_PATH) await writeFile(process.env.TEST_RESULT_PATH,JSON.stringify(result,null,2))
  console.log(JSON.stringify(result))
} finally {
  connection?.closeDbConnection()
  documentFixture?.close()
  sqlite?.close()
  await rm(root,{recursive:true,force:true})
}
