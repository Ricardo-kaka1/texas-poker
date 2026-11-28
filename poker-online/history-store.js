export function trimHistory(rows){
 if(rows.filter(r=>r.favorites?.length).length>100)throw Error('收藏已满 100 手，请先取消部分收藏。');
 const ordered=[...rows].sort((a,b)=>b.record.endedAt-a.record.endedAt);
 while(ordered.length>200){let i=ordered.length-1;while(i>=0&&ordered[i].favorites?.length)i--;if(i<0)throw Error('历史容量已满');ordered.splice(i,1);}
 return ordered;
}
export function cleanRecord(r){
 // Only accept the server's public review projection, never session/credential objects.
 return structuredClone({code:r.code,hand:r.hand,initialBuyIn:r.initialBuyIn,playerCount:r.playerCount,startedAt:r.startedAt,endedAt:r.endedAt,
   actions:r.actions,decisions:r.decisions,outcome:r.outcome,version:r.version,summary:r.summary,coaching:r.coaching||{}});
}
export function createHistoryStore(factory=globalThis.indexedDB){
 let opening;
 function db(){if(!factory)return Promise.reject(Error('浏览器不支持本地训练历史'));
  return opening??=new Promise((resolve,reject)=>{const req=factory.open('ricardo-training-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('hands',{keyPath:'id'});req.onerror=()=>{opening=null;reject(req.error);};req.onblocked=()=>{opening=null;reject(Error('请关闭其他旧版牌桌标签页后重试'));};req.onsuccess=()=>resolve(req.result);});
 }
 async function change(update){const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('hands','readwrite'),store=tx.objectStore('hands');let result,issue;
  const get=store.getAll();get.onsuccess=()=>{try{result=trimHistory(update(get.result));store.clear();for(const row of result)store.put(row);}catch(e){issue=e;tx.abort();}};
  tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(issue||tx.error||Error('本地保存失败'));
 });}
 return {
  async list(){const database=await db();return new Promise((resolve,reject)=>{const req=database.transaction('hands').objectStore('hands').getAll();req.onsuccess=()=>resolve(trimHistory(req.result));req.onerror=()=>reject(req.error);});},
  save(record){const clean=cleanRecord(record),id=clean.code+':'+clean.hand;return change(rows=>{const existing=rows.find(r=>r.id===id);if(existing)existing.record={...clean,coaching:{...existing.record.coaching,...clean.coaching}};else rows.push({id,record:clean,favorites:[],attempts:{}});return rows;});},
  favorite(id,decision){return change(rows=>{const row=rows.find(r=>r.id===id);if(!row)throw Error('请先保存本手复盘');row.favorites=row.favorites.includes(decision)?row.favorites.filter(i=>i!==decision):[...row.favorites,decision];return rows;});},
  attempt(id,decision,choice){return change(rows=>{const row=rows.find(r=>r.id===id);if(!row)throw Error('本手尚未保存');row.attempts[decision]=[...(row.attempts[decision]||[]),{choice,at:Date.now()}].slice(-20);return rows;});},
  clear(){return change(()=>[]);}
 };
}
