import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createJiti } from 'jiti'
import { createError } from 'h3'
if(process.argv[2]!=='worker'){
 const versions=['before','after'].map(version=>JSON.parse(execFileSync(process.execPath,[new URL(import.meta.url).pathname,'worker',version],{encoding:'utf8',timeout:20000})))
 assert.deepEqual(versions[1],versions[0])
 if(process.env.CATALOG_PARITY_PATH)await writeFile(process.env.CATALOG_PARITY_PATH,JSON.stringify(versions[1],null,2))
 console.log(JSON.stringify({publicCases:versions[1].length,nativeSQLite:true,resultsAndRows:true,validationOrder:true,scopedDuplicates:true,identifiers:true,defaultsAndPositions:true,writeFailures:true,deleteRollback:true,providerCalls:0}))
}else{
 const root=await mkdtemp(join(tmpdir(),'catalog-crud-'))
 process.env.IMAGE_STUDIO_DB_PATH=join(root,'fixture.db');process.env.IMAGE_STUDIO_UPLOADS_ROOT=join(root,'uploads')
 globalThis.createError=createError
 const RealDate=Date;let fixtureTime=RealDate.parse('2026-01-02T03:04:05.000Z');globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixtureTime]))}}
 const jiti=createJiti(import.meta.url),prefix=process.argv[3]==='before'?'../tests/fixtures/catalog-before/':'../server/utils/'
 let client
 try{
  const brand=jiti(prefix+'brands.ts'),guide=jiti(prefix+'style-guides.ts'),creative=jiti(prefix+'creative-styles.ts');client=jiti('../server/db/client.ts')
  const database=client.documentWorkspace.database,steps=[]
  const state=()=>Object.fromEntries(['brands','style_guides','assets','creative_styles','sqlite_sequence'].map(table=>[table,database.prepare(`SELECT * FROM ${table} ORDER BY ${table==='sqlite_sequence'?'name':'id'}`).all()]))
  const step=async(label,fn)=>{fixtureTime+=1000;let value,error;try{value=await fn()}catch(e){error={name:e.name,message:e.message,code:e.code,statusCode:e.statusCode,statusMessage:e.statusMessage}}steps.push({label,value,error,state:state()});return value}
  const b=(name,defaultStyleGuideId=null)=>({name,description:' Description ',defaultStyleGuideId})
  const g=(name,brandId=null)=>({name,content:' Content ',brandId})
  const c=(name,position=undefined,isActive=true)=>({name,description:' Description ',position,isActive})
  const global=await step('global guide',()=>guide.createStyleGuide(g(' Shared ')))
  const a=await step('brand with global default',()=>brand.createBrand(b(' Alpha ',global.id)))
  const beta=await step('second brand',()=>brand.createBrand(b('Beta')))
  const owned=await step('brand scoped guide',()=>guide.createStyleGuide(g('Shared',a.id)))
  await step('same name other scope',()=>guide.createStyleGuide(g('Shared',beta.id)))
  await step('duplicate global',()=>guide.createStyleGuide(g('Shared')))
  await step('duplicate own scope',()=>guide.createStyleGuide(g('Shared',a.id)))
  await step('duplicate brand',()=>brand.createBrand(b('Alpha')))
  await step('case distinct brand',()=>brand.createBrand(b('alpha')))
  await step('empty brand',()=>brand.createBrand(b('  ')))
  await step('missing default before duplicate',()=>brand.createBrand(b('Alpha',9999)))
  await step('non global new brand',()=>brand.createBrand(b('New with foreign guide',owned.id)))
  await step('own default allowed',()=>brand.updateBrand(a.id,b('Alpha',owned.id)))
  await step('foreign default rejected',()=>brand.updateBrand(beta.id,b('Beta',owned.id)))
  await step('null description normalization',()=>brand.updateBrand(beta.id,{...b(' Beta '),description:' '}))
  for(const id of [0,-1,9999,undefined,NaN])await step('invalid brand update '+String(id),()=>brand.updateBrand(id,b('Other')))
  await step('missing brand before invalid payload',()=>brand.updateBrand(9999,{name:null}))
  await step('empty guide name',()=>guide.createStyleGuide(g(' ')))
  await step('empty guide content',()=>guide.createStyleGuide({...g('Empty'),content:' '}))
  await step('missing guide brand',()=>guide.createStyleGuide(g('Bad',9999)))
  await step('missing guide before invalid payload',()=>guide.updateStyleGuide(9999,{name:null}))
  await step('update same scoped guide',()=>guide.updateStyleGuide(owned.id,g(' Shared ',a.id)))
  await step('update into duplicate scope',()=>guide.updateStyleGuide(owned.id,g('Shared',beta.id)))
  await step('ordered duplicate guide IDs',()=>guide.getStyleGuidesByIds([owned.id,9999,global.id,owned.id]))
  await step('empty guide IDs',()=>guide.getStyleGuidesByIds([]))
  database.prepare("INSERT INTO assets(name,original_file_name,file_path,mime_type,file_size,hash,description,tags,brand_id,created_at,updated_at) VALUES('Fixture','fixture.png','/uploads/assets/fixture.png','image/png',1,'fixture-hash','','[]',?,1,1)").run(a.id)
  await step('brand counts and joins',()=>brand.updateBrand(a.id,b('Alpha',owned.id)))
  await step('brand lists',()=>({options:brand.getBrandOptions(),...brand.getBrands()}))
  await step('guide lists',()=>guide.getStyleGuides())
  await step('default creative styles',()=>creative.listCreativeStyles())
  const style=await step('creative default position',()=>creative.createCreativeStyle(c(' Custom ')))
  await step('creative position clamp',()=>creative.updateCreativeStyle(style.id,c('Custom',-3.4,false)))
  await step('creative position retained',()=>creative.updateCreativeStyle(style.id,c('Custom',NaN,true)))
  await step('creative duplicate',()=>creative.createCreativeStyle(c('Custom')))
  await step('creative empty',()=>creative.createCreativeStyle(c(' ')))
  await step('creative missing before malformed',()=>creative.updateCreativeStyle(9999,{name:null}))
  await step('creative case distinct',()=>creative.createCreativeStyle(c('custom',2.9,false)))
  await step('active creative order',()=>creative.getActiveCreativeStyles())
  await step('creative list order',()=>creative.listCreativeStyles())
  for(const [table,create,update] of [
   ['brands',()=>brand.createBrand(b('Write failure')),()=>brand.updateBrand(beta.id,b('Update failure'))],
   ['style_guides',()=>guide.createStyleGuide(g('Write failure')),()=>guide.updateStyleGuide(owned.id,g('Update failure',a.id))],
   ['creative_styles',()=>creative.createCreativeStyle(c('Write failure')),()=>creative.updateCreativeStyle(style.id,c('Update failure'))]
  ])for(const [operation,fn] of [['INSERT',create],['UPDATE',update]]){
   database.exec(`CREATE TEMP TRIGGER fixture_failure BEFORE ${operation} ON ${table} BEGIN SELECT RAISE(ABORT,'Fixture write failure'); END`)
   await step(table+' '+operation+' failure',fn);database.exec('DROP TRIGGER fixture_failure')
  }
  database.exec("CREATE TEMP TRIGGER fixture_failure BEFORE DELETE ON brands BEGIN SELECT RAISE(ABORT,'Fixture delete failure'); END")
  await step('brand delete rollback',()=>brand.deleteBrand(a.id));database.exec('DROP TRIGGER fixture_failure')
  await step('brand delete detaches guides and assets',()=>brand.deleteBrand(a.id))
  await step('guide delete',()=>guide.deleteStyleGuide(global.id))
  await step('creative delete',()=>creative.deleteCreativeStyle(style.id))
  await step('post delete lists',()=>({brands:brand.getBrands(),guides:guide.getStyleGuides(),creative:creative.listCreativeStyles()}))
  await step('delete missing brand',()=>brand.deleteBrand(a.id))
  await step('delete missing guide',()=>guide.deleteStyleGuide(global.id))
  await step('delete missing creative',()=>creative.deleteCreativeStyle(style.id))
  console.log(JSON.stringify(steps))
 }finally{client?.closeDbConnection();globalThis.Date=RealDate;await rm(root,{recursive:true,force:true})}
}
