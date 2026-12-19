// Read-only inventory: no app imports, hooks, database access or network calls.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'
const output = process.argv[2] || 'docs/code-reduction/round-9/inventory.json'
const locPath = process.argv[3] || 'docs/code-reduction/round-8/loc-after.json'
const loc = JSON.parse(fs.readFileSync(locPath, 'utf8'))
const files = execFileSync('python3', ['scripts/count-production-loc.py'], { encoding: 'utf8' }).trim().split('\n')
const texts = new Map(files.map(file => [file, fs.readFileSync(file, 'utf8')]))
const identifiers = new Map(), declarations = [], imports = [], dynamic = [], templateTags = new Map()
for (const [file, source] of texts) {
  let script = source
  if (file.endsWith('.vue')) {
    const { descriptor } = parse(source)
    script = [descriptor.script?.content, descriptor.scriptSetup?.content].filter(Boolean).join('\n')
    for (const match of (descriptor.template?.content || '').matchAll(/<([A-Z][A-Za-z0-9]+)/g)) {
      const uses = templateTags.get(match[1]) || []; uses.push(file); templateTags.set(match[1], uses)
    }
  }
  if (!/\.(ts|js|mjs|vue)$/.test(file)) continue
  const ast = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true)
  const visit = node => {
    if (ts.isIdentifier(node)) { const uses = identifiers.get(node.text) || new Set(); uses.add(file); identifiers.set(node.text, uses) }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) imports.push({ file, specifier: node.moduleSpecifier.text, typeOnly: Boolean(node.importClause?.isTypeOnly) })
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === 'require')) dynamic.push({ file, expression: node.getText(ast), line: ast.getLineAndCharacterOfPosition(node.getStart()).line + 1 })
    if (ts.isFunctionDeclaration(node) && node.name) declarations.push({ file, name: node.name.text, line: ast.getLineAndCharacterOfPosition(node.getStart()).line + 1, physicalLines: node.getText(ast).split('\n').length, exported: Boolean(node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) })
    ts.forEachChild(node, visit)
  };visit(ast)
}
const generatedPaths = ['node_modules/.cache/nuxt/.nuxt/components.d.ts','node_modules/.cache/nuxt/.nuxt/imports.d.ts','node_modules/.cache/nuxt/.nuxt/types/nitro-routes.d.ts','node_modules/.cache/nuxt/.nuxt/dist/server/server.mjs','.output/server/chunks/nitro/nitro.mjs'].filter(p=>fs.existsSync(p))
const generated = generatedPaths.map(file=>{const text=fs.readFileSync(file,'utf8');return {file,sha256:crypto.createHash('sha256').update(text).digest('hex'),bytes:Buffer.byteLength(text),dynamicImportOccurrences:(text.match(/import\s*\(/g)||[]).length}})
const generatedText=generatedPaths.map(p=>fs.readFileSync(p,'utf8')).join('\n')
const noExternalIdentifiers = declarations.filter(d=>[...(identifiers.get(d.name)||[])].every(p=>p===d.file)).map(d=>({...d,generatedRegistryOrBundleMention:generatedText.includes(d.name),status:'NOT proof of dead code: check local calls, template bindings, implicit routes and dynamic resolution'}))
const sizes=files.map(file=>({file,code:loc[file]?.code??null,sha256:crypto.createHash('sha256').update(texts.get(file)).digest('hex')})).sort((a,b)=>(b.code??0)-(a.code??0))
const implicitRoots=files.filter(p=>p==='app/app.vue'||/^app\/(pages|layouts|plugins|middleware)\//.test(p)||/^server\/(api|routes|plugins|middleware)\//.test(p)||['nuxt.config.ts','tailwind.config.ts','deploy.sh','scripts/migrate-production.mjs','scripts/migrate-studio-images.mjs'].includes(p))
const windows=new Map(), lines=new Map()
for(const [file,text] of texts){const value=text.split('\n').map((text,i)=>({line:i+1,text:text.trim()})).filter(x=>x.text);lines.set(file,value);for(let i=0;i+8<=value.length;i++){const key=value.slice(i,i+8).map(x=>x.text).join('\n');const list=windows.get(key)||[];list.push({file,i});windows.set(key,list)}}
const clones=[]
for(const matches of windows.values())if(matches.length>1){const a=matches[0],left=lines.get(a.file);for(const b of matches.slice(1)){if(a.file===b.file&&Math.abs(a.i-b.i)<8)continue;const right=lines.get(b.file);if(a.i&&b.i&&left[a.i-1].text===right[b.i-1].text)continue;let n=8;while(left[a.i+n]&&right[b.i+n]&&left[a.i+n].text===right[b.i+n].text)n++;clones.push({nonblankLines:n,left:{file:a.file,line:left[a.i].line},right:{file:b.file,line:right[b.i].line},warning:'raw match; interfaces, imports and return/destructuring lists may be false positives'})}}
clones.sort((a,b)=>b.nonblankLines-a.nonblankLines)
const result={revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),metric:{source:locPath,...loc.SUM},sizes,top10Share:sizes.slice(0,10).reduce((n,x)=>n+x.code,0)/loc.SUM.code,implicitRoots,imports,dynamicSourceImports:dynamic,templateTags:Object.fromEntries(templateTags),generatedEvidence:generated,noExternalIdentifiers,largestFunctions:declarations.sort((a,b)=>b.physicalLines-a.physicalLines),exactLineMatches:clones.slice(0,40),limitations:['Generated declarations prove registration, not actual execution.','No absence of static references is proof of unreachability.','No AST graph models arbitrary runtime reflection or external consumers.','SFC function line numbers are relative to the script block; module sizes use fixed cloc metric.']}
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({revision:result.revision,total:loc.SUM.code,files:files.length,top10Share:result.top10Share,implicitRoots:implicitRoots.length,dynamic:dynamic.length,generated:generated.length,top:sizes.slice(0,10),topClones:clones.slice(0,8)},null,2))
