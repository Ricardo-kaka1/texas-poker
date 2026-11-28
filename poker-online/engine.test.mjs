import test from 'node:test';
import assert from 'node:assert/strict';
import { best,room,player,start,act,legal,playing,runout,settle,view,randomInt,shuffled,botInfo,botMove } from './engine.mjs';
const c=(r,s=0)=>s*13+r-2;
function game(stacks=[1000,1000,1000,1000]){const s=room('ABCDEF123456');stacks.forEach((n,i)=>{s.players[i]=player('id'+i,'P'+i);s.players[i].stack=n;s.players[i].buyin=n;});return s;}
const sum=s=>s.players.reduce((n,p)=>n+(p?.stack||0),0);
test('wheel, full house, two pair and exact made-card highlights',()=>{
 assert.deepEqual(best([c(14),c(2,1),c(3,2),c(4,3),c(5),c(9),c(10)]).score,[4,5]);
 assert.deepEqual(best([c(14),c(14,1),c(14,2),c(13),c(13,1),c(13,2),c(2)]).score,[6,14,13]);
 const pair=best([c(9),c(9,1),c(14),c(3),c(4,2)]);assert.equal(pair.made.length,2);assert(pair.made.every(x=>x%13+2===9));
 assert.deepEqual(best([c(10,2),c(11,2),c(12,2),c(13,2),c(14,2),c(2),c(3)]).score,[8,14]);
});
test('heads-up dealer posts small blind and acts first preflop, last postflop',()=>{
 const s=game([1000,1000]);start(s);assert.equal(s.sb,s.button);assert.equal(s.turn,s.button);act(s,s.turn,'call');act(s,s.turn,'check');assert.equal(s.phase,'flop');assert.equal(s.turn,s.bb);
});
test('big blind retains option, illegal raise is atomic, out-of-turn cannot act',()=>{
 const s=game();start(s);for(let n=0;n<3;n++)act(s,s.turn,'call');assert.equal(s.phase,'preflop');assert.equal(s.turn,s.bb);
 const before=JSON.stringify(s);assert.throws(()=>act(s,s.turn,'raise',21));assert.equal(JSON.stringify(s),before);
 assert.throws(()=>act(s,(s.turn+1)%4,'fold'));assert.equal(JSON.stringify(s),before);
 act(s,s.turn,'check');assert.equal(s.phase,'flop');
});
test('short all-in does not reopen a previous full bet',()=>{
 const s=game([1000,1000,1000,150]);start(s); // dealer 0, first 3
 act(s,3,'call');act(s,0,'raise',100);act(s,1,'call');act(s,2,'call');act(s,3,'raise',150);
 assert.equal(s.turn,0);assert.equal(legal(s,0).canRaise,false);assert.equal(legal(s,0).toCall,50);
});
test('multiple cumulative short raises reopen betting at full increment',()=>{
 const s=game([1000,150,200,1000]);start(s);act(s,3,'raise',100);act(s,0,'call');act(s,1,'raise',150);act(s,2,'raise',200);
 assert.equal(s.turn,3);assert.equal(legal(s,3).canRaise,true);
});
test('side pots pay separate winners and return unmatched chips',()=>{
 const s=game([0,0,0]);s.board=[c(2),c(4,1),c(7,2),c(9,3),c(11)];s.button=0;
 const holes=[[c(14),c(14,1)],[c(13),c(13,1)],[c(12),c(12,1)]];
 s.players.filter(Boolean).forEach((p,i)=>Object.assign(p,{inHand:true,total:[100,200,300][i],startStack:[100,200,300][i],hole:holes[i]}));
 settle(s,true);assert.deepEqual(s.players.filter(Boolean).map(p=>p.stack),[300,200,100]);assert.equal(sum(s),600);assert.equal(s.players.reduce((n,p)=>n+(p?.profit||0),0),0);
});
test('odd chip on board tie goes left of dealer and folded hands remain private',()=>{
 const s=game([0,0,0]);s.board=[c(10,3),c(11,3),c(12,3),c(13,3),c(14,3)];s.button=0;
 s.players.filter(Boolean).forEach((p,i)=>Object.assign(p,{inHand:true,total:1,startStack:1,hole:[c(i+2),c(i+5)]}));s.players[2].folded=true;settle(s,true);
 assert.deepEqual(s.players.filter(Boolean).map(p=>p.stack),[1,2,0]);assert.deepEqual(view(s,'id0').players[2].hole,[null,null]);
});
test('snapshots never include deck, session credentials or other hidden cards',()=>{
 const s=game();s.players[1].hash='secret';start(s);const v=view(s,'id0');assert(!('deck' in v));assert(!JSON.stringify(v).includes('secret'));assert.deepEqual(v.players[1].hole,[null,null]);assert.deepEqual(v.players[0].hole,s.players[0].hole);
 const info=botInfo(s,s.turn);assert(!('players' in info));assert.equal(info.hole.length,2);
});
test('one funded player still must call an all-in, then boards run out',()=>{
 const s=game([100,1000]);start(s);act(s,s.turn,'raise',100);assert.equal(s.phase,'preflop');assert.equal(legal(s,s.turn).toCall,80);assert.equal(legal(s,s.turn).canRaise,false);act(s,s.turn,'call');assert.equal(s.phase,'runout');while(playing(s))runout(s);assert.equal(s.board.length,5);assert.equal(sum(s),1100);
});
test('1000 randomized hands: unique deck, bounded termination, exact conservation',()=>{
 for(let trial=0;trial<1000;trial++){
  assert.equal(new Set(shuffled()).size,52);const n=2+randomInt(7),stacks=Array.from({length:n},()=>1+randomInt(2000));const s=game(stacks),total=sum(s);start(s);let steps=0;
  while(playing(s)){
   assert(++steps<400,'hand did not terminate');
   const dealt=[...s.board,...s.players.filter(Boolean).flatMap(p=>p.hole)];assert.equal(new Set(dealt).size,dealt.length);
   if(s.phase==='runout')runout(s);else{const l=legal(s,s.turn),r=randomInt(10);if(r===0)act(s,s.turn,'fold');else if(r<4&&l.canRaise){const amount=r===1?l.max:Math.min(l.max,l.min+randomInt(40));act(s,s.turn,'raise',amount);}else act(s,s.turn,l.canCheck?'check':'call');}
   s.players.filter(Boolean).forEach(p=>assert(Number.isSafeInteger(p.stack)&&p.stack>=0));
   if(s.phase!=='done')assert.equal(sum(s)+s.players.reduce((n,p)=>n+(p?.total||0),0),total);
  }
  assert.equal(sum(s),total);assert.equal(s.players.reduce((n,p)=>n+(p?.profit||0),0),0);
 }
});
test('eight seats act exactly once around the table per checking street',()=>{
 const s=game(Array(8).fill(1000));start(s);assert.equal(new Set(s.players.flatMap(p=>p.hole)).size,16);
 const pre=[];while(s.phase==='preflop'){pre.push(s.turn);act(s,s.turn,'call');}
 assert.deepEqual(pre,[3,4,5,6,7,0,1,2]);
 const flop=[];while(s.phase==='flop'){flop.push(s.turn);act(s,s.turn,'check');}
 assert.deepEqual(flop,[1,2,3,4,5,6,7,0]);
 while(playing(s))act(s,s.turn,'check');assert.equal(sum(s),8000);
 start(s);assert.equal(s.button,1);assert.equal(s.turn,4);
});
test('heads-up across seat 7 and seat 2 skips empty seats and wraps',()=>{
 const s=room('ABCDEF123456');s.players[2]=player('a','A');s.players[7]=player('b','B');s.button=2;
 start(s);assert.equal(s.button,7);assert.equal(s.sb,7);assert.equal(s.bb,2);assert.equal(s.turn,7);
 act(s,7,'call');act(s,2,'check');assert.equal(s.turn,2);
});
test('eight-way all-in pays seven nested pots and returns unmatched eighth bet',()=>{
 const s=game(Array(8).fill(0));s.board=[c(2),c(4,1),c(6,2),c(8,3),c(10)];s.button=7;
 [14,13,12,11,9,7,5,3].forEach((r,i)=>Object.assign(s.players[i],{inHand:true,total:10*(i+1),startStack:10*(i+1),hole:[c(r),c(r,1)]}));
 settle(s,true);assert.deepEqual(s.players.map(p=>p.stack),[80,70,60,50,40,30,20,10]);assert.equal(sum(s),360);
});
test('odd chip across upper seats goes to first winner left of dealer',()=>{
 const s=game(Array(8).fill(0));s.players[0]=null;s.button=6;s.board=[c(10,3),c(11,3),c(12,3),c(13,3),c(14,3)];
 s.players.forEach((p,i)=>{if(p)Object.assign(p,{inHand:true,folded:i<6,total:1,startStack:1,hole:[c(i+2),c(i+2,1)]});});
 settle(s,true);assert.equal(s.players[6].stack,3);assert.equal(s.players[7].stack,4);
});
test('AI fills eight seats with distinct names and legal moves using seven opponents',()=>{
 const s=game([1000]);start(s,true);assert.equal(s.players.length,8);assert.equal(new Set(s.players.map(p=>p.name)).size,8);
 while(s.phase==='preflop')act(s,s.turn,'call');const info=botInfo(s,s.turn);assert.equal(info.opponents,7);
 const move=botMove(info);assert.doesNotThrow(()=>act(s,s.turn,move.type,move.amount));
});
