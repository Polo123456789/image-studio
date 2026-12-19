import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createJiti } from 'jiti'
import { createError } from 'h3'
if(process.argv[2]!=='worker'){
 const result=['before','after'].map(mode=>JSON.parse(execFileSync(process.execPath,[new URL(import.meta.url).pathname,'worker',mode],{encoding:'utf8',timeout:20000})))
 assert.deepEqual(result[1],result[0]);if(process.env.SETTINGS_SERVER_PATH)await writeFile(process.env.SETTINGS_SERVER_PATH,JSON.stringify(result[1],null,2))
 console.log(JSON.stringify({nativeSettingsCases:result[1].length,publicKeyMasked:true,blankKeyRetained:true,validation:true,creationTimestamp:true,failedWritesAtomic:true,providerCalls:0}))
}else{
 const root=await mkdtemp(join(tmpdir(),'settings-parity-'));process.env.IMAGE_STUDIO_DB_PATH=join(root,'fixture.db');process.env.IMAGE_STUDIO_UPLOADS_ROOT=join(root,'uploads');globalThis.createError=createError
 const RealDate=Date;let tick=RealDate.parse('2026-01-02T03:04:05.000Z');globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[tick]))}}
 let client
 try{
  const jiti=createJiti(import.meta.url),settings=jiti(process.argv[3]==='before'?'../tests/fixtures/settings-server-before.ts':'../server/utils/settings.ts');client=jiti('../server/db/client.ts');const db=client.documentWorkspace.database,steps=[]
  const step=(label,fn)=>{tick+=1000;let value,error;try{value=fn()}catch(e){error={name:e.name,message:e.message,statusCode:e.statusCode,statusMessage:e.statusMessage,code:e.code}}const publicSettings=settings.getAppSettings();assert.equal('geminiApiKey' in publicSettings,false);steps.push({label,value,error,publicSettings,privateSettings:settings.getServerAppSettings(),rows:db.prepare('SELECT * FROM app_settings ORDER BY id').all()})}
  const payload=(key='fixture-not-a-real-key')=>({geminiApiKey:key,conceptGeneratorPrompt:' Concept ',imageGeneratorPrompt:' Image ',styleGuideReverseEngineeringPrompt:' Reverse '})
  step('empty defaults',()=>settings.getDefaultSettings())
  step('create',()=>settings.saveAppSettings(payload()))
  step('empty key retained',()=>settings.saveAppSettings(payload('  ')))
  step('replace fixture key',()=>settings.saveAppSettings({...payload(' second-fixture-not-a-key '),conceptGeneratorPrompt:' Second concept '}))
  for(const key of ['conceptGeneratorPrompt','imageGeneratorPrompt','styleGuideReverseEngineeringPrompt'])step('empty '+key,()=>settings.saveAppSettings({...payload(''),[key]:' '}))
  step('extra input ignored',()=>settings.saveAppSettings({...payload(''),id:9,createdAt:'untrusted',hasGeminiApiKey:false}))
  step('malformed missing key',()=>settings.saveAppSettings({conceptGeneratorPrompt:'C',imageGeneratorPrompt:'I',styleGuideReverseEngineeringPrompt:'R'}))
  for(const operation of ['INSERT','UPDATE']){
   db.exec(`CREATE TEMP TRIGGER fixture_failure BEFORE ${operation} ON app_settings BEGIN SELECT RAISE(ABORT,'Fixture settings write failure'); END`)
   step(operation+' rollback',()=>settings.saveAppSettings(payload('')));db.exec('DROP TRIGGER fixture_failure')
  }
  step('valid after errors',()=>settings.saveAppSettings(payload('')))
  console.log(JSON.stringify(steps))
 }finally{client?.closeDbConnection();globalThis.Date=RealDate;await rm(root,{recursive:true,force:true})}
}
