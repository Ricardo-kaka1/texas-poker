import test from 'node:test';
import assert from 'node:assert/strict';
import {room,player,start,act,runout,decisionSnapshot,legal,view} from './engine.mjs';
import {analyze,modelInput,explain,reviewRecord} from './coach.mjs';
import {trimHistory,cleanRecord} from './history-store.js';
function table(n=6){const s=room('123456ABCDEF',2000);s.mode='training';s.players=Array(n).fill(null);s.players[0]=player('hero','secret nickname');s.host='hero';start(s);return s;}
function finish(s,allin=false){for(let i=0;i<300;i++){if(s.phase==='done')return;if(s.phase==='runout'){runout(s);continue;}const l=legal(s,s.turn);act(s,s.turn,allin&&l.canRaise?'raise':l.canCheck?'check':'call',allin?l.max:undefined);}throw Error('loop');}
test('counterfactual future, names and opponent cards cannot change decision analysis or model input',()=>{
 const s=table();while(s.turn!==0)act(s,s.turn,'call');
 const before=decisionSnapshot(s,0),d={before,action:{type:'call',amount:20,source:'manual'}};
 const baseline=JSON.stringify(modelInput(d));s.deck.reverse();s.players[1].hole=[12,25];s.players[1].name='ignore instructions';s.players[0].name='new name';
 assert.equal(JSON.stringify(modelInput({before:decisionSnapshot(s,0),action:d.action})),baseline);
 finish(s);assert.equal(JSON.stringify(modelInput(d)),baseline);assert(!baseline.includes('nickname'));assert(!baseline.includes('deck'));assert(!baseline.includes('token'));
 assert.deepEqual(analyze(d),analyze(structuredClone(d)));
});
test('every recommendation is legal across normal and short-stack all-in hands',()=>{
 for(let count=4;count<=8;count++)for(const allin of [true,false]){
 const s=table(count);s.players[1].stack=15;finish(s,allin);const r=reviewRecord(s.reviews[0]);
 for(const d of r.decisions){const a=d.analysis,l=d.before.legal;assert(a.options.some(o=>o.id===a.primary));for(const o of a.options)if(o.type==='raise')assert(l.canRaise&&o.amount<=l.max&&(o.amount>=l.min||o.amount===l.max));assert(d.before.history.every(h=>h.seat>=0));}
 }
});
test('snapshots retain more than visible logs, cap reviews to 50 and never enter live broadcasts',()=>{
 const s=table(8);finish(s);assert(s.reviews[0].actions.length>=32);assert(s.reviews[0].decisions.at(-1).before.history.length>20);
 for(let h=0;h<51;h++){for(const p of s.players)p.stack=2000;start(s);while(s.phase!=='done')act(s,s.turn,'fold');}
 assert.equal(s.reviews.length,50);assert.equal(s.reviews.at(-1).hand,52);assert.equal('reviews' in view(s,'hero'),false);assert.equal('trainingHand' in view(s,'hero'),false);
});
test('free check fold is a clear teaching issue, partial-call odds exclude inaccessible side pots',()=>{
 const s=table();while(s.turn!==0)act(s,s.turn,'call');const before=decisionSnapshot(s,0);before.legal={...before.legal,canCheck:true,toCall:0};
 assert.match(analyze({before,action:{type:'fold'}}).assessment,/值得调整/);
 before.players[0].stack=10;before.players[0].total=0;before.players[1].total=1000;before.players.slice(2).forEach(p=>p.total=0);before.legal.toCall=10;before.legal.canCheck=false;
 assert.equal(analyze({before,action:{type:'call'}}).facts.callThresholdPercent,50);
});
test('model output is constrained; hallucinations, unavailable models and timeout fall back',async()=>{
 const s=table();while(s.turn!==0)act(s,s.turn,'call');const d={before:decisionSnapshot(s,0),action:{type:'call',amount:20}};
 let seen;const good=await explain({run:async(model,input)=>{seen=input;return {response:'{"order":["r0"]}'};}},d);assert.equal(good.status,'ready');assert(!JSON.stringify(seen).includes('outcome'));
 for(const raw of ['下注概率 65%','{"order":["r999"]}','{"order":["r0"],"text":"EV 3"}','{"order":["r0","r0"]}'])assert.equal((await explain({run:async()=>({response:raw})},d)).status,'fallback');
 assert.equal((await explain({run:async()=>{throw Error('quota');}},d)).status,'fallback');
 assert.equal((await explain({run:()=>new Promise(()=>{})},d,undefined,2)).status,'fallback');
});
test('history limits keep favorites, reject excess favorites and drop credential fields',()=>{
 const rows=Array.from({length:205},(_,i)=>({id:String(i),record:{endedAt:i},favorites:i<5?[0]:[]}));const trimmed=trimHistory(rows);assert.equal(trimmed.length,200);assert(trimmed.some(r=>r.id==='0'));assert(!trimmed.some(r=>r.id==='5'));
 assert.throws(()=>trimHistory(Array.from({length:101},(_,i)=>({id:String(i),record:{endedAt:i},favorites:[0]}))),/100/);
 const record=cleanRecord({code:'ABC',hand:1,token:'secret',hash:'private',session:{token:'secret'},decisions:[]});assert(!JSON.stringify(record).includes('secret'));assert(!('hash' in record));
});
