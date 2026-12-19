import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { createJiti } from 'jiti'
if (!process.env.IMAGE_STUDIO_DB_PATH || !process.env.IMAGE_STUDIO_UPLOADS_ROOT) throw new Error('Explicit fixture paths required')
execFileSync('bun', ['run','db:migrate'], {stdio:'pipe'})
const root=process.env.IMAGE_STUDIO_UPLOADS_ROOT
await mkdir(join(root,'generated'),{recursive:true})
const original=await sharp({create:{width:128,height:128,channels:3,background:'#487b95'}}).png().toBuffer()
const thumb=await sharp(original).webp().toBuffer()
await writeFile(join(root,'generated','fixture.png'),original)
await writeFile(join(root,'generated','fixture.webp'),thumb)
const jiti=createJiti(import.meta.url)
const repo=jiti('../server/utils/studio/repository.ts')
const client=jiti('../server/db/client.ts')
const image={imageUrl:'/uploads/generated/fixture.png',thumbnailUrl:'/uploads/generated/fixture.webp',imageMimeType:'image/png',imageFileSize:original.length,imageWidth:128,imageHeight:128,imageHash:createHash('sha256').update(original).digest('hex')}
for(const [name,count] of [['Alpha',45],['Beta',2],['Empty',0]]) {
  const p=await repo.createStudioProject({projectName:name,goal:'Fixture goal',conceptCount:1,mediaChannels:['Web'],aspectRatios:['1:1']})
  const concepts=Array.from({length:count},(_,i)=>({id:`c${i}`,title:`Concept ${i}`,subtitle:'Fixture subtitle',rationale:'Fixture',selectedRatio:'1:1',approvedAt:null,
    formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Fixture draft',generationError:null,activeVariantId:`v${i}`,variants:[
      {id:`v${i}`,label:'Final 1K',mode:'final',prompt:'Fixture final',...image,createdAt:'2026-01-02T00:00:00.000Z'},
      {id:`history${i}`,label:'Historical preview',mode:'preview',prompt:'Historical needle',...image,createdAt:'2026-01-01T00:00:00.000Z'}]}]}))
  repo.saveStudioConcepts(p.slug,concepts)
}
client.closeDbConnection()
console.log('Browser fixture: 3 projects, 47 images, 94 versions, actual PNG/WebP files')
