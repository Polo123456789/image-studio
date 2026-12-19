import http from 'node:http'
import { resolve, dirname, join, extname } from 'node:path'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { createJiti } from 'jiti'
import { createError } from 'h3'
const [origin,root]=process.argv.slice(2)
if(!origin?.startsWith('http://127.0.0.1:') || !root) throw Error('Explicit local fixture origin and root required')
globalThis.createError=createError
const jiti=createJiti(import.meta.url)
const {openDocumentWorkspace}=jiti('./bootstrap.ts'),{createDocumentRepository}=jiti('./repository.ts'),{createDocumentLibrary}=jiti('./library.ts')
const workspace=openDocumentWorkspace(root,{migrationsFolder:resolve('server/db/migrations')})
const repository=createDocumentRepository(workspace)
if(workspace.store.all().length) throw Error('Only a new fixture workspace may be seeded')
const media=new Set()
const projects=await (await fetch(origin+'/api/studio/projects')).json()
for(const item of projects.projects.sort((a,b)=>a.id-b.id)) {
  const {project}=await (await fetch(origin+`/api/studio/projects/${item.slug}`)).json()
  const created=await repository.createStudioProject(project.brief)
  repository.saveStudioConcepts(created.slug,project.concepts)
  for(const concept of project.concepts) for(const format of concept.formats) for(const variant of format.variants) {
    for(const url of [variant.imageUrl,variant.thumbnailUrl]) {
      if(media.has(url)) continue
      const target=resolve(root,url.slice(1))
      if(!url.startsWith('/uploads/generated/')||!target.startsWith(resolve(root,'uploads')+'/'))throw Error('Unsafe fixture media')
      await mkdir(dirname(target),{recursive:true})
      await writeFile(target,Buffer.from(await (await fetch(origin+url)).arrayBuffer()))
      media.add(url)
    }
  }
}
const archive=join(root,'browser-roundtrip.zip')
await workspace.backups.exportZip(archive);await workspace.backups.restoreZip(archive)
const server=http.createServer(async(req,res)=>{
  try {
    if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return}
    const url=new URL(req.url,origin),library=createDocumentLibrary(workspace.store)
    if(media.has(url.pathname)){res.writeHead(200,{'content-type':extname(url.pathname)==='.png'?'image/png':'image/webp'}).end(await readFile(resolve(root,url.pathname.slice(1))));return}
    let result
    if(url.pathname==='/api/library') result=library.get({page:Number(url.searchParams.get('page')),pageSize:Number(url.searchParams.get('pageSize')),folder:url.searchParams.get('folder')||undefined,collection:url.searchParams.get('collection')||undefined,query:url.searchParams.get('q')||undefined,sort:url.searchParams.get('sort')||'recent'})
    else if(url.pathname.startsWith('/api/library/images/')) result={image:library.detail(url.pathname.split('/').at(-1))}
    if(result){res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(result));return}
    const forwarded=await fetch(origin+req.url)
    const headers=Object.fromEntries(forwarded.headers);delete headers['content-encoding'];delete headers['content-length']
    res.writeHead(forwarded.status,headers).end(Buffer.from(await forwarded.arrayBuffer()))
  }catch(error){res.writeHead(error.statusCode||500,{'content-type':'application/json'}).end(JSON.stringify({statusMessage:error.statusMessage||error.message}))}
})
server.listen(3102,'127.0.0.1',()=>console.log('Document fixture proxy http://127.0.0.1:3102; GET/HEAD only, after document backup/restore'))
process.on('SIGTERM',()=>server.close(()=>{workspace.close();process.exit(0)}))
