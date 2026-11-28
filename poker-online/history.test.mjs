import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {createHistoryStore} from './history-store.js';
const record=(i)=>({code:'ABCDEF123456',hand:i,endedAt:i,decisions:[],coaching:{},outcome:{profit:0}});
test('IndexedDB restores favorites, attempts and coaching across instances and concurrent saves',async()=>{
 const db=new IDBFactory(),a=createHistoryStore(db);await a.save(record(1));await a.favorite('ABCDEF123456:1',0);await a.attempt('ABCDEF123456:1',0,'check');
 await Promise.all([a.save({...record(1),coaching:{a:{status:'ready'}}}),a.save(record(2)),a.save({...record(1),coaching:{b:{status:'ready'}}})]);
 const b=createHistoryStore(db),rows=await b.list(),r=rows.find(r=>r.record.hand===1);assert.deepEqual(r.favorites,[0]);assert.equal(r.attempts[0][0].choice,'check');assert(r.record.coaching.a&&r.record.coaching.b);assert.equal(rows.length,2);
 await b.clear();assert.equal((await a.list()).length,0);
});
test('actual IndexedDB transaction evicts oldest unstarred hands and rolls back excess favorites',async()=>{
 const a=createHistoryStore(new IDBFactory());
 for(let i=1;i<=201;i++){await a.save(record(i));if(i<=100)await a.favorite('ABCDEF123456:'+i,0);}
 let rows=await a.list();assert.equal(rows.length,200);assert(!rows.some(r=>r.record.hand===101));assert(rows.some(r=>r.record.hand===1));
 await assert.rejects(a.favorite('ABCDEF123456:201',0),/100/);rows=await a.list();assert.equal(rows.filter(r=>r.favorites.length).length,100);
});
test('unavailable browser storage rejects explicitly instead of pretending a save succeeded',async()=>{
 const a=createHistoryStore(null);await assert.rejects(a.save(record(1)),/不支持/);await assert.rejects(a.list(),/不支持/);
});
