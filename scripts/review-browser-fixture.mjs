import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createJiti } from 'jiti'
import sharp from 'sharp'
if(!process.env.IMAGE_STUDIO_DB_PATH||!process.env.IMAGE_STUDIO_UPLOADS_ROOT)throw Error('Explicit fixture paths required')
const jiti=createJiti(import.meta.url),repo=jiti('../server/utils/studio/repository.ts'),client=jiti('../server/db/client.ts')
try{
 const root=process.env.IMAGE_STUDIO_UPLOADS_ROOT;await mkdir(join(root,'generated'),{recursive:true})
 const original=await sharp({create:{width:128,height:128,channels:3,background:'#487b95'}}).png().toBuffer()
 await writeFile(join(root,'generated/fixture.png'),original);await writeFile(join(root,'generated/fixture.webp'),await sharp(original).webp().toBuffer())
 const image={imageUrl:'/uploads/generated/fixture.png',thumbnailUrl:'/uploads/generated/fixture.webp',imageMimeType:'image/png',imageFileSize:original.length,imageWidth:128,imageHeight:128,imageHash:createHash('sha256').update(original).digest('hex')}
 const variant=(id,label)=>({id,label,mode:process.argv.includes('--export')?'final':'preview',prompt:'Draft',createdAt:'2026-01-01T00:00:00.000Z',...image})
 const projects=[]
 for(const projectName of ['Fixture','Fixture other']){
  const project=await repo.createStudioProject({projectName,goal:'Goal',conceptCount:1,resolution:'4K',mediaChannels:['Web'],aspectRatios:['1:1','9:16']})
  repo.saveStudioConcepts(project.slug,[{id:'c1',title:'Concept c1',subtitle:'Subtitle',rationale:'Fixture',selectedRatio:'1:1',approvedAt:null,formats:[{ratio:'1:1',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'active1',variants:[variant('history1','Historical'),variant('active1','Current')]},{ratio:'9:16',isPreviewSource:false,promptDraft:'Draft',generationError:null,activeVariantId:'active2',variants:[variant('active2','Portrait')]}]}])
  projects.push(repo.getStudioProjectBySlug(project.slug))
 }
 console.log(JSON.stringify(projects))
}finally{client.closeDbConnection()}
