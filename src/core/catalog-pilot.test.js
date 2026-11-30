import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { openCatalog } from './catalog-pilot.js';
describe('catálogo piloto isolado',()=>{
  it('usa uma sequência única, reserva idempotente e vínculo separado',()=>{
    const db=new DatabaseSync(':memory:');
    try{
      const c=openCatalog(db);
      expect(c.reserve({operationKey:'video',kind:'long'}).number).toBe(1);
      for(let i=0;i<3;i++)expect(c.reserve({operationKey:'short-'+i,kind:'short',parentNumber:1}).number).toBe(i+2);
      expect(c.reserve({operationKey:'short-0',kind:'short',parentNumber:1}).number).toBe(2);
      expect(()=>c.reserve({operationKey:'short-0',kind:'long'})).toThrow();
      expect(c.reserve({operationKey:'next',kind:'long'}).number).toBe(5);
      expect(()=>c.reserve({operationKey:'invalid',kind:'short',parentNumber:2})).toThrow();
    }finally{db.close()}
  });
  it('indexação não modifica a numeração nem regride revisões',()=>{
    const db=new DatabaseSync(':memory:');
    try{
      const c=openCatalog(db);const item={id:'p1',path:'/test/p1',revision:2,kind:'long',title:'Novo',assets:[]};
      c.index(item);c.index({...item,revision:1,title:'Antigo'});
      expect(c.list()[0].title).toBe('Novo');
      expect(c.reserve({operationKey:'first',kind:'long'}).number).toBe(1);
    }finally{db.close()}
  });
});
