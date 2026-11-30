import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { openCatalog } from '../src/core/catalog-pilot.js';

const [command,database,...args]=process.argv.slice(2);
if(!['index','list','reserve'].includes(command)||!database||database===':memory:'){
  console.error('Uso: node scripts/catalog-pilot.mjs index|list|reserve <arquivo.sqlite> [pastas de projeto | chave long|short [id-pai]]');
  process.exitCode=1;
}else{
  const target=path.resolve(database);
  if(!target.endsWith('.sqlite'))throw new Error('Use arquivo .sqlite separado dos projetos');
  await mkdir(path.dirname(target),{recursive:true});
  const db=new DatabaseSync(target);
  try{
    const catalog=openCatalog(db);
    if(command==='index'){
      if(!args.length)throw new Error('Informe pastas de projetos');
      for(const folder of args){
        const directory=path.resolve(folder);
        const project=JSON.parse(await readFile(path.join(directory,'project.json'),'utf8'));
        if(path.basename(directory)!==project.id)throw new Error('ID diverge da pasta: '+directory);
        const pack=project.creative?.packaging||{};
        const selected=project.type==='short'?'A':pack.selectedThumbnail||'A';
        const mediaId=selected==='B'?pack.thumbnailB:pack.thumbnailA||pack.thumbnailMediaId;
        const media=Array.isArray(project.media)?project.media:[];
        catalog.index({id:project.id,path:directory,revision:project.revision,kind:project.type,title:pack.titleA||project.title,thumbnailVariant:selected,thumbnailPath:media.find(item=>item.id===mediaId)?.uri??null,assets:media.map(item=>({id:item.id,uri:item.uri??null,kind:item.kind}))});
      }
      console.log(JSON.stringify(catalog.list(),null,2));
    }else if(command==='list')console.log(JSON.stringify(catalog.list(),null,2));
    else console.log(JSON.stringify(catalog.reserve({operationKey:args[0],kind:args[1],parentNumber:args[2]===undefined?null:Number(args[2])}),null,2));
  }finally{db.close();}
}
