import test from 'node:test';
import assert from 'node:assert/strict';
import {describeTransition,createTableMotion} from './table-motion.js';
import {room,player,start,act,view as rawView,playing,runout,topup} from './engine.mjs';
const view=(...args)=>structuredClone(rawView(...args)); // Match snapshots serialized over the wire.
function table(){const s=room('ABCDEF123456');for(let i=0;i<8;i++)s.players[i]=player('p'+i,'P'+i);return s;}
function move(s,type,amount){act(s,s.turn,type,amount);s.version++;}
test('deal order is two actual clockwise rounds, never duplicated by presence or hydration',()=>{
 const s=table(),before=view(s,'p0');start(s);s.version++;const after=view(s,'p0'),fx=describeTransition(before,after);
 assert.deepEqual(fx.deal.map(x=>x.seat),[1,2,3,4,5,6,7,0,1,2,3,4,5,6,7,0]);assert.deepEqual(fx.deal.map(x=>x.card),[...Array(8).fill(0),...Array(8).fill(1)]);
 assert.equal(describeTransition(null,after),null);assert.equal(describeTransition(after,{...after,hostConnected:true}),null);assert.equal(describeTransition(after,before),null);
});
test('last call on a street animates exact added bet and complete collection without resetting cards',()=>{
 const s=table();start(s);s.version++;move(s,'raise',100);for(let i=0;i<6;i++)move(s,'call');
 const before=view(s,'p0');move(s,'call');const after=view(s,'p0'),fx=describeTransition(before,after);
 assert.equal(after.phase,'flop');assert.deepEqual(fx.board,[0,1,2]);assert.deepEqual(fx.bets,[{seat:2,amount:80}]);assert.equal(fx.collect.reduce((n,x)=>n+x.amount,0),800);assert.equal(fx.deal.length,0);
});
test('topups have no betting effects and showdown payouts use server amounts for each winner',()=>{
 const s=table();start(s);s.version++;while(s.phase!=='done'){const before=view(s,'p0');move(s,'fold');if(s.phase==='done'){
  const after=view(s,'p0'),fx=describeTransition(before,after);assert.equal(fx.wins.reduce((n,r)=>n+r.amount,0),s.result.reduce((n,r)=>n+r.amount,0));
  topup(s,0,1000);s.version++;const extra=describeTransition(after,view(s,'p0'));assert.deepEqual(extra.bets,[]);assert.deepEqual(extra.wins,[]);
 }}
});
test('all-in runout identifies each new board and only reveals visible showdown cards',()=>{
 const s=table();start(s);s.version++;while(s.phase!=='runout'){const l=view(s,'p'+s.turn).legal;move(s,l.canRaise?'raise':'call',l.max);}
 let board=0,shown=0;while(playing(s)){const before=view(s,'p0');runout(s);s.version++;const after=view(s,'p0'),fx=describeTransition(before,after);board+=fx.board.length;shown+=fx.reveal.length;}
 assert.equal(board,5);assert.equal(shown,14);
});
test('reduced motion, hidden pages and hydration skip effects; newer states cancel old animations',t=>{
 const media={matches:false,addEventListener(type,fn){this.changed=fn;}};
 const doc={hidden:false};
 for(const [key,value] of Object.entries({matchMedia:()=>media,document:doc})){
  const original=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
 }
 let played=0,cancelled=0;
 const box={animate(){played++;return {finished:new Promise(()=>{}),cancel(){cancelled++;}};}};
 const motion=createTableMotion({root:{},board:{children:[]},pot:{},deck:{},getSeat:()=>({box})});
 const before={code:'ABC',version:1,hand:1,phase:'preflop',turn:0,players:[],board:[],pot:0};
 const after={...before,version:2,turn:1};
 motion.run(null,after);motion.run(before,after,false);doc.hidden=true;motion.run(before,after);doc.hidden=false;
 media.matches=true;motion.run(before,after);assert.equal(played,0);
 media.matches=false;motion.run(before,after);assert.equal(played,1);
 motion.run(before,after);assert.equal(cancelled,1);assert.equal(played,2);
 media.matches=true;media.changed();assert.equal(cancelled,2);
});
