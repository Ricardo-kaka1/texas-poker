import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {topupStatus,topup,start as startHand,player as newPlayer} from './engine.mjs';
// Exercise the unmodified handler logic with real SQLite and hibernation attachments.
const source=(await readFile(new URL('./worker.mjs',import.meta.url),'utf8'))
  .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}')
  .replace("'./engine.mjs'",JSON.stringify(new URL('./engine.mjs',import.meta.url).href))
  .replace("'./coach.mjs'",JSON.stringify(new URL('./coach.mjs',import.meta.url).href))
  .replace("import TRAINING_UI from './training-ui.js';","const TRAINING_UI='';")
  .replace("import HISTORY_STORE from './history-store.js';","const HISTORY_STORE='';")
  .replace("import SOCIAL_UI from './social-ui.js';","const SOCIAL_UI='';")
  .replace("import TABLE_CONTROLS from './table-controls.js';","const TABLE_CONTROLS='';")
  .replace("import HTML from './index.html';","const HTML='<!doctype html><title>Poker</title>';")
  .replace("import MOTION from './table-motion.js';","const MOTION='';");
const {PokerRoom,default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
class Socket {
  readyState=1;messages=[];attachment={id:null,expires:Date.now()+10000,count:0,window:Date.now()};
  serializeAttachment(a){this.attachment=structuredClone(a);}
  deserializeAttachment(){return structuredClone(this.attachment);}
  send(s){if(this.readyState!==1)throw Error('closed');this.messages.push(JSON.parse(s));}
  close(code,reason){this.readyState=3;this.closed={code,reason};}
  last(type='state'){return this.messages.filter(m=>m.type===type).at(-1);}
}
function setup(env={}){
  const db=new DatabaseSync(':memory:'),sockets=[];
  const ctx={getWebSockets:()=>sockets,storage:{
    sql:{exec(q,...args){const st=db.prepare(q);const rows=q.startsWith('SELECT')?st.all(...args):(st.run(...args),[]);return{toArray:()=>rows};}},
    async setAlarm(t){ctx.alarm=t;},async deleteAll(){db.exec('DELETE FROM room_state');}
  }};
  const room=new PokerRoom(ctx,env);
  return {room,ctx,db,sockets,async add(n,extra={}){const token=String(n).repeat(64);const result=await room.join({code:'ABCDEF123456',name:'Player '+n,token,...extra},n===1);const ws=new Socket();sockets.push(ws);await room.webSocketMessage(ws,JSON.stringify({type:'auth',token}));return{ws,token,...result};},async send(p,msg){await room.webSocketMessage(p.ws,JSON.stringify({version:room.load().version,...msg}));}};
}
const socialId=()=>Date.now()+':'+crypto.randomUUID();
test('eight peers receive ordered social messages without changing play, identity or deadlines',async()=>{
 const t=setup(),players=[];for(let i=1;i<=8;i++)players.push(await t.add(i));
 await t.send(players[0],{type:'start'});const before=t.room.load();
 const id=socialId();await t.send(players[0],{type:'chat_send',requestId:id,text:'你好 🌹 <script>alert(1)</script>',senderId:players[1].id,version:-1});
 for(const p of players){const e=p.ws.last('social_event').event;assert.equal(e.senderId,players[0].id);assert.equal(e.seq,1);assert.match(e.text,/<script>/);}
 const after=t.room.load();assert.equal(after.version,before.version);assert.equal(after.deadline,before.deadline);assert.deepEqual(after.players,before.players);assert.deepEqual(after.log,before.log);
 await t.send(players[0],{type:'chat_send',requestId:id,text:'duplicate'});assert.equal(t.room.load().social.events.length,1);
 await t.send(players[0],{type:'gift_send',requestId:socialId(),targetId:players[7].id,gift:'cappuccino'});
 assert(players.every(p=>p.ws.last('social_event').event.seq===2));
 const actor=players.find(p=>p.ws.last().me===before.turn);await t.send(actor,{type:'action',version:before.version,action:'call'});assert.equal(t.room.load().version,before.version+1);
 assert.equal(JSON.stringify(players[0].ws.last()).includes('social'),false);
 const other=setup(),guest=await other.add(1);assert.equal(guest.ws.last('social_history').events.length,0);other.db.close();t.db.close();
});
test('social validation, persistent cooldown, bounded history and replay protection',async()=>{
 const t=setup(),a=await t.add(1),b=await t.add(2);
 for(const text of ['', '  ', 'a'.repeat(201), '\u0000', 123]){await t.send(a,{type:'chat_send',requestId:socialId(),text});assert(a.ws.last('social_error'));assert.equal(t.room.load().social,undefined);}
 const id=socialId();await t.send(a,{type:'chat_send',requestId:id,text:'😀'.repeat(200)});assert.equal(t.room.load().social.seq,1);
 const restarted=new PokerRoom(t.ctx,{});const fresh=new Socket();t.sockets.push(fresh);await restarted.webSocketMessage(fresh,JSON.stringify({type:'auth',token:a.token}));
 assert.equal(fresh.last('social_history').events.length,1);
 await restarted.webSocketMessage(fresh,JSON.stringify({type:'chat_send',requestId:socialId(),text:'too soon'}));assert.match(fresh.last('social_error').error,/1 秒/);
 a.ws=fresh;
 for(const change of [{targetId:a.id,gift:'rose'},{targetId:'missing',gift:'rose'},{targetId:b.id,gift:'other'}]){await t.send(a,{type:'gift_send',requestId:socialId(),...change});assert.equal(t.room.load().social.seq,1);}
 await t.send(a,{type:'gift_send',requestId:socialId(),targetId:b.id,gift:'tomato'});assert.equal(t.room.load().social.seq,2);
 await t.send(a,{type:'gift_send',requestId:socialId(),targetId:b.id,gift:'rose'});assert.match(a.ws.last('social_error').error,/3 秒/);
 for(let i=0;i<105;i++){const s=t.room.load();s.social.senders[a.id].chat=0;t.room.save(s);const att=a.ws.deserializeAttachment();att.count=0;a.ws.serializeAttachment(att);await t.send(a,{type:'chat_send',requestId:socialId(),text:String(i)});}
 assert.equal(t.room.load().social.events.length,100);assert.equal(t.room.load().social.seq,107);
 await t.send(a,{type:'chat_send',requestId:id,text:'old duplicate'});assert.equal(t.room.load().social.seq,107);
 const s=t.room.load();s.social.senders[a.id].requests=[];t.room.save(s);
 await t.send(a,{type:'chat_send',requestId:(Date.now()-180000)+':'+crypto.randomUUID(),text:'expired'});assert.match(a.ws.last('social_error').error,/过期/);assert.equal(t.room.load().social.seq,107);t.db.close();
});
test('training, unauthenticated and removed senders cannot send social events; AI can receive',async()=>{
 const train=setup(),owner=await train.add(1,{mode:'training'});await train.send(owner,{type:'chat_send',requestId:socialId(),text:'hello'});assert.match(owner.ws.last('social_error').error,/朋友局/);train.db.close();
 const t=setup(),a=await t.add(1);const stranger=new Socket();t.sockets.push(stranger);
 await t.room.webSocketMessage(stranger,JSON.stringify({type:'chat_send',requestId:socialId(),text:'fake'}));assert.match(stranger.last('social_error').error,/连接/);assert.equal(stranger.last('social_history'),undefined);
 await t.send(a,{type:'start',fillAI:true});const ai=t.room.load().players.find(p=>p?.bot);
 await t.send(a,{type:'gift_send',requestId:socialId(),targetId:ai.id,gift:'rose'});assert.equal(t.room.load().social.events[0].targetId,ai.id);
 const removed=new Socket();removed.attachment.id='removed';t.sockets.push(removed);await t.room.webSocketMessage(removed,JSON.stringify({type:'chat_send',requestId:socialId(),text:'fake'}));assert.equal(removed.readyState,3);assert.equal(t.room.load().social.seq,1);t.db.close();
});
test('real SQLite persistence, private snapshots, stale action rejection and out-of-turn identity',async()=>{
  const t=setup(),a=await t.add(1),b=await t.add(2);
  await t.send(b,{type:'start'});assert.match(b.ws.last('error').error,/房主/);assert.equal(t.room.load().hand,0);
  await t.send(a,{type:'start',fillAI:false});
  const av=a.ws.last(),bv=b.ws.last();assert.equal(av.version,bv.version);
  assert.equal(av.players[av.me].hole.filter(Number.isInteger).length,2);
  assert.deepEqual(av.players[bv.me].hole,[null,null]);
  assert.equal(JSON.stringify(av).includes('hash'),false);
  const before=t.room.load();await t.send(b,{type:'action',action:'fold',seat:av.me});
  assert.match(b.ws.last('error').error,/轮到/);assert.deepEqual(t.room.load(),before);
  const message=JSON.stringify({type:'action',action:'call',version:before.version});
  await t.room.webSocketMessage(a.ws,message);const after=t.room.load();
  await t.room.webSocketMessage(a.ws,message);assert.deepEqual(t.room.load(),after);assert.match(a.ws.last('error').error,/更新/);
  const reloaded=new PokerRoom(t.ctx,{});assert.deepEqual(reloaded.load(),after);t.db.close();
});
async function finishTraining(t){for(let k=0;k<300;k++){
 const s=t.room.load();if(s.phase==='done')return s;
 s.deadline=Date.now()-1;t.room.save(s);await t.room.alarm();
 }throw Error('training did not terminate');}
test('training has 4–8 fixed seats, rejects guests, reconnect preserves hand and records timeouts',async()=>{
 for(let count=4;count<=8;count++){
  const t=setup(),a=await t.add(1,{mode:'training',playerCount:count,initialBuyIn:6000});
  assert.equal(t.room.load().players.length,count);await assert.rejects(t.add(2),/仅限/);
  await t.send(a,{type:'start',fillAI:false});let s=t.room.load();assert.equal(s.players.length,count);assert.equal(s.players.filter(p=>p.bot).length,count-1);assert(s.players.every(p=>p.buyin===6000));
  assert.equal((await t.room.join({token:a.token},false)).id,a.id);assert.deepEqual(t.room.load(),s);
  await assert.rejects(t.room.trainingRequest('review',{token:a.token,hand:1}),/尚未结算/);
  await finishTraining(t);const r=await t.room.trainingRequest('review',{token:a.token,hand:1});
  assert(r.decisions.every(d=>d.action.source==='timeout'));assert(r.decisions.length>0);assert(r.actions.length>0);
  assert.equal(JSON.stringify(r).includes('hash'),false);assert.equal(JSON.stringify(r).includes('deck'),false);
  assert(r.decisions.every(d=>d.before.players.every(p=>!p||!('hole' in p))));
  await assert.rejects(t.room.trainingRequest('reviews',{token:'f'.repeat(64)}),/权限/);
  await t.send(a,{type:'remove',seat:1});assert.match(a.ws.last('error').error,/不能移除/);
  const disabled=await t.room.trainingRequest('explain',{token:a.token,hand:1,decision:0});assert.equal(disabled.status,'disabled');
  s=t.room.load();s.players[1].stack=0;const buyin=s.players[1].buyin,profit=s.players[1].profit;t.room.save(s);
  await t.send(a,{type:'start'});s=t.room.load();assert.equal(s.players[1].buyin,buyin+6000);assert.equal(s.players[1].profit,profit);assert.equal(s.reviews.length,1);assert.equal(s.hand,2);t.db.close();
 }
 for(const playerCount of [0,3,9,'6',null]){const t=setup();await assert.rejects(t.add(1,{mode:'training',playerCount:playerCount===null?2:playerCount}),/训练人数/);t.db.close();}
});
test('coach caches and merges duplicate calls without overwriting play during inference',async()=>{
 let release,calls=0;const env={COACH_FREE_VERIFIED:'true',AI:{run(){calls++;return new Promise(r=>release=r);}}};
 const t=setup(env),a=await t.add(1,{mode:'training',playerCount:4});await t.send(a,{type:'start'});await finishTraining(t);
 const body={token:a.token,hand:1,decision:0};const p=t.room.trainingRequest('explain',body),q=t.room.trainingRequest('explain',body);
 assert.equal(calls,1);await t.send(a,{type:'rebuy',amount:100});const bankroll=t.room.load().players[0].stack;
 release({response:'{"order":["r0"]}'});assert.equal((await p).status,'ready');assert.equal((await q).status,'ready');assert.equal(t.room.load().players[0].stack,bankroll);
 await t.room.trainingRequest('explain',body);assert.equal(calls,1);
 const fresh=new PokerRoom(t.ctx,env);assert.equal((await fresh.trainingRequest('explain',body)).status,'ready');assert.equal(calls,1);t.db.close();
});
test('training endpoints require owner and cannot accept a forged live decision',async()=>{
 const t=setup(),a=await t.add(1,{mode:'training'});await t.send(a,{type:'start'});
 const env={ROOMS:{getByName:()=>t.room},ENTRY_LIMIT:{limit:async()=>({success:true})}};
 const call=(op,body)=>worker.fetch(new Request('https://poker.example/api/rooms/ABCDEF123456/'+op,{method:'POST',body:JSON.stringify(body)}),env);
 assert.equal((await call('review',{token:a.token,hand:1,before:{hole:[12,25]}})).status,400);
 assert.equal((await call('reviews',{token:'f'.repeat(64)})).status,400);
 assert.equal((await call('reviews',{token:a.token})).status,200);t.db.close();
});
test('invalid token rejected; refresh replaces old connection and restores same hand and seat',async()=>{
  const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'start'});
  const before=t.room.load();
  const bad=new Socket();t.sockets.push(bad);await t.room.webSocketMessage(bad,JSON.stringify({type:'auth',token:'f'.repeat(64)}));
  assert.equal(bad.last('fatal').type,'fatal');assert.equal(bad.messages.some(m=>m.type==='state'),false);
  const res=await t.room.join({token:a.token},false);assert.equal(res.id,a.id);
  const fresh=new Socket();t.sockets.push(fresh);await t.room.webSocketMessage(fresh,JSON.stringify({type:'auth',token:a.token}));
  assert.equal(a.ws.last('replaced').type,'replaced');assert.equal(a.ws.readyState,3);
  assert.deepEqual(t.room.load(),before);assert.equal(fresh.last().players[fresh.last().me].id,a.id);t.db.close();
});
test('alarm checks/folds on timeout and only host can remove offline seats; archives are sanitized',async()=>{
  const t=setup(),a=await t.add(1),b=await t.add(2);await t.send(a,{type:'start'});
  let s=t.room.load();s.deadline=Date.now()-1;t.room.save(s);await t.room.alarm();
  assert.equal(t.room.load().phase,'done');assert.equal(t.room.load().players[0].folded,true);
  await t.send(a,{type:'remove',seat:1});assert.match(a.ws.last('error').error,/离线/);
  b.ws.close(1000,'offline');await t.send(a,{type:'remove',seat:1});
  s=t.room.load();assert.equal(s.phase,'lobby');assert.equal(s.players[1],null);assert.deepEqual(s.board,[]);
  assert.deepEqual(Object.keys(s.records[0]).sort(),['hands','id','name','profit']);assert.equal(s.records[0].profit,10);t.db.close();
});
test('join is idempotent, active-hand new joins denied, full rooms denied',async()=>{
  const t=setup(),a=await t.add(1);for(let i=2;i<=8;i++)await t.add(i);
  assert.equal((await t.room.join({token:a.token},false)).id,a.id);
  await assert.rejects(t.add(9),/房间已满/);await t.send(a,{type:'start'});await assert.rejects(t.add(9),/正在进行/);t.db.close();
});
test('legacy four-seat room upgrades once without changing a running hand or bankroll',async()=>{
 const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'start'});
 const old=t.room.load();old.players.length=4;old.players[0].profit=123;t.room.save(old);
 const expanded=t.room.load();assert.deepEqual(expanded,{...old,version:old.version+1,players:[...old.players,null,null,null,null]});
 assert.deepEqual(t.room.load(),expanded);await t.send(a,{type:'action',action:'call'});assert.equal(t.room.load().turn,1);t.db.close();
});
test('eighth player private cards, reconnect identity and offline removal are supported',async()=>{
 const t=setup(),a=await t.add(1);for(let i=2;i<8;i++)await t.add(i);const h=await t.add(8);
 await t.send(a,{type:'start'});assert.equal(h.ws.last().me,7);assert.equal(h.ws.last().players[7].hole.filter(Number.isInteger).length,2);assert.deepEqual(a.ws.last().players[7].hole,[null,null]);
 assert.equal((await t.room.join({token:h.token},false)).id,h.id);
 while(t.room.load().phase!=='done'){const s=t.room.load();await t.room.webSocketMessage(t.sockets[s.turn],JSON.stringify({type:'action',action:'fold',version:s.version}));}
 h.ws.close(1000,'offline');await t.send(a,{type:'remove',seat:7});assert.equal(t.room.load().players[7],null);t.db.close();
});
test('public routes enforce same-origin, body limits, code format and creation rate limit',async()=>{
  const env={ENTRY_LIMIT:{limit:async()=>({success:false})}};
  const req=(path,body,origin)=>new Request('https://poker.example'+path,{method:'POST',headers:{Origin:origin||'https://poker.example'},body:JSON.stringify(body)});
  assert.equal((await worker.fetch(req('/api/create',{},'https://evil.example'),env)).status,403);
  assert.equal((await worker.fetch(req('/api/create',{}),env)).status,429);
  env.ENTRY_LIMIT.limit=async()=>({success:true});
  assert.equal((await worker.fetch(req('/api/create',{code:'bad'}),env)).status,400);
  assert.equal((await worker.fetch(req('/api/create',{code:'A'.repeat(4096)}),env)).status,400);
  assert.equal((await worker.fetch(req('/api/create',null),env)).status,400);
  assert.equal((await worker.fetch(new Request('https://poker.example/health'),env)).status,200);
});
async function foldToEnd(t){while(t.room.load().phase!=='done'){const s=t.room.load();await t.room.webSocketMessage(t.sockets[s.turn],JSON.stringify({type:'action',action:'fold',version:s.version}));}}
test('six room buy-ins apply to host, guests and all newly filled AI; resume never rebuys',async()=>{
 for(const initialBuyIn of [1000,2000,3000,4000,5000,6000]){
  const t=setup(),a=await t.add(1,{initialBuyIn});await t.add(2);let s=t.room.load();assert.equal(s.initialBuyIn,initialBuyIn);assert.equal(s.players[0].buyin,initialBuyIn);assert.equal(s.players[1].stack,initialBuyIn);
  await assert.rejects(t.add(3,{initialBuyIn:1000}),/不能更改/);
  await t.send(a,{type:'start',fillAI:true});s=t.room.load();assert.equal(s.players.reduce((v,p)=>v+p.stack+p.total,0),initialBuyIn*8);assert(s.players.every(p=>p.buyin===initialBuyIn));
  const before=structuredClone(s);await t.room.join({token:a.token},false);assert.deepEqual(t.room.load(),before);t.db.close();
 }
 for(const initialBuyIn of [0,100,1500,7000,'2000',null,1.1]){const t=setup();await assert.rejects(t.add(1,{initialBuyIn}),/初始筹码/);assert.equal(t.room.load(),null);t.db.close();}
});
test('legacy rooms acquire only default setting; stacks, hand and historical profit survive',async()=>{
 const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'start'});const old=t.room.load();delete old.initialBuyIn;delete old.players[0].topupHand;delete old.players[0].topupUsed;old.players[0].profit=321;t.room.save(old);
 const s=t.room.load();assert.deepEqual(s,{...old,initialBuyIn:1000,version:old.version+1});assert.deepEqual(t.room.load(),s);assert.equal(topupStatus(s,s.players[0]).allowed,false);t.db.close();
});
test('topup accepts positive-stack players up to aggregate 5000 and survives reload/roster changes',async()=>{
 const t=setup(),a=await t.add(1),b=await t.add(2);await t.send(a,{type:'start'});await foldToEnd(t);
 const before=t.room.load(),p=before.players[0];await t.send(a,{type:'rebuy',amount:100});await t.send(a,{type:'rebuy',amount:1900});
 let s=t.room.load();assert.equal(s.players[0].stack,p.stack+2000);assert.equal(s.players[0].buyin,p.buyin+2000);assert.equal(s.players[0].profit,p.profit);assert.equal(a.ws.last().topup.remaining,3000);
 await t.room.join({token:a.token},false);await t.add(3);assert.equal(topupStatus(t.room.load(),t.room.load().players[0]).remaining,3000);
 await t.send(b,{type:'leave'});s=new PokerRoom(t.ctx,{}).load();assert.equal(topupStatus(s,s.players[0]).remaining,3000);
 await t.send(a,{type:'rebuy',amount:3000});s=t.room.load();assert.equal(s.players[0].stack,p.stack+5000);assert.equal(s.players[0].profit,p.profit);assert.equal(a.ws.last().topup.remaining,0);assert.equal(a.ws.last().topup.allowed,false);
 const capped=structuredClone(s);await t.send(a,{type:'rebuy',amount:100});assert.deepEqual(t.room.load(),capped);assert.match(a.ws.last('error').error,/额度/);t.db.close();
});
test('topup rejects initial lobby, active hand, invalid units, missing amount and bots atomically',async()=>{
 const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'rebuy',amount:100});assert.match(a.ws.last('error').error,/结束后/);
 await t.send(a,{type:'start'});const active=t.room.load();await t.send(a,{type:'rebuy',amount:100});assert.deepEqual(t.room.load(),active);await foldToEnd(t);
 const before=t.room.load();for(const amount of [undefined,null,-100,0,50,101,100.5,'100',5100,Number.MAX_SAFE_INTEGER]){await t.send(a,{type:'rebuy',amount});assert.deepEqual(t.room.load(),before);}
 const bot=newPlayer('bot','AI',true);const s=structuredClone(before);s.players[3]=bot;assert.throws(()=>topup(s,3,100));assert.equal(bot.stack,1000);t.db.close();
});
test('zero-stack topup and new-hand allowance do not affect cumulative profit',async()=>{
 const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'start'});await foldToEnd(t);let s=t.room.load();s.players[0].stack=0;s.players[0].profit=-1000;t.room.save(s);
 await t.send(a,{type:'rebuy',amount:5000});s=t.room.load();assert.equal(s.players[0].stack,5000);assert.equal(s.players[0].profit,-1000);
 await t.send(a,{type:'start'});assert.equal(a.ws.last().topup.allowed,false);await foldToEnd(t);assert.equal(a.ws.last().topup.remaining,5000);const prior=t.room.load().players[0].profit;
 await t.send(a,{type:'rebuy',amount:5000});assert.equal(t.room.load().players[0].profit,prior);t.db.close();
});
test('rebuy double-submit and racing start are serialized by version and phase',async()=>{
 for(const first of ['rebuy','start']){
  const t=setup(),a=await t.add(1);await t.add(2);await t.send(a,{type:'start'});await foldToEnd(t);const s=t.room.load(),version=s.version,stack=s.players[0].stack;
  const rebuy=JSON.stringify({type:'rebuy',amount:1000,version}),start=JSON.stringify({type:'start',version});
  await Promise.all([t.room.webSocketMessage(a.ws,first==='rebuy'?rebuy:start),t.room.webSocketMessage(a.ws,first==='rebuy'?start:rebuy)]);
  const after=t.room.load();assert.equal(after.version,version+1);
  if(first==='rebuy'){assert.equal(after.players[0].stack,stack+1000);await t.room.webSocketMessage(a.ws,rebuy);assert.deepEqual(t.room.load(),after);}
  else{assert.equal(after.hand,s.hand+1);assert.equal(after.players[0].buyin,s.players[0].buyin);}
  t.db.close();
 }
});
