import { expect, test, vi } from 'vitest';
import { writeSyncedTemp } from './durable-write.js';

test('temporário usa o mesmo handle exclusivo gravável para escrita e flush, antes de fechar', async()=>{
  const calls=[];
  const handle={writeFile:async value=>calls.push(['write',value]),sync:async()=>calls.push(['sync']),close:async()=>calls.push(['close'])};
  const openFile=vi.fn(async (...args)=>{calls.push(['open',...args]);return handle;});
  await writeSyncedTemp('temporary.json','data',{openFile});
  expect(calls).toEqual([['open','temporary.json','wx',0o600],['write','data'],['sync'],['close']]);
});

test('falha de fsync não é engolida e handle é fechado', async()=>{
  const error=Object.assign(new Error('device failure'),{code:'EPERM'});
  const close=vi.fn(async()=>{});
  await expect(writeSyncedTemp('temporary.json','data',{openFile:async()=>({writeFile:async()=>{},sync:async()=>{throw error;},close})})).rejects.toBe(error);
  expect(close).toHaveBeenCalledTimes(1);
});
