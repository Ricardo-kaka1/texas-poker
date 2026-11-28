// Pure authoritative poker rules. All cards and randomness stay on the server.
export const HANDS = ['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'];
export const MAX_PLAYERS = 8;
export const BUY_INS = [1000,2000,3000,4000,5000,6000];
export function initialAmount(value=1000) {
  if(!BUY_INS.includes(value))throw Error('初始筹码请选择 1000–6000 的整千档位');
  return value;
}
export function randomInt(n) {
  const a = new Uint32Array(1), limit = 4294967296 - (4294967296 % n);
  do { crypto.getRandomValues(a); } while (a[0] >= limit);
  return a[0] % n;
}
export function shuffled() {
  const d = Array.from({length:52}, (_,i)=>i);
  for(let i=51;i>0;i--) { const j=randomInt(i+1); [d[i],d[j]]=[d[j],d[i]]; }
  return d;
}
export const rank = c => c%13+2;
export function compare(a,b) { for(let i=0;i<Math.max(a.length,b.length);i++) { const d=(a[i]||0)-(b[i]||0); if(d) return d; } return 0; }
function five(cs) {
  const rs=cs.map(rank).sort((a,b)=>b-a), count=new Map();
  rs.forEach(r=>count.set(r,(count.get(r)||0)+1));
  const groups=[...count].sort((a,b)=>b[1]-a[1]||b[0]-a[0]);
  const flush=cs.every(c=>Math.floor(c/13)===Math.floor(cs[0]/13));
  const unique=[...new Set(rs)];
  const straight=unique.length===5 ? (unique[0]-unique[4]===4?unique[0]:unique.join(',')==='14,5,4,3,2'?5:0):0;
  if(flush&&straight) return [8,straight];
  if(groups[0][1]===4) return [7,groups[0][0],groups[1][0]];
  if(groups[0][1]===3&&groups[1][1]===2) return [6,groups[0][0],groups[1][0]];
  if(flush) return [5,...rs];
  if(straight) return [4,straight];
  if(groups[0][1]===3) return [3,...groups.map(g=>g[0])];
  if(groups[0][1]===2&&groups[1][1]===2) return [2,...groups.map(g=>g[0])];
  if(groups[0][1]===2) return [1,...groups.map(g=>g[0])];
  return [0,...rs];
}
export function best(cards) {
  if(cards.length<5) return {score:[0],cards:[],made:[],name:''};
  let out={score:[-1],cards:[]};
  for(let a=0;a<cards.length-4;a++) for(let b=a+1;b<cards.length-3;b++)
  for(let c=b+1;c<cards.length-2;c++) for(let d=c+1;d<cards.length-1;d++)
  for(let e=d+1;e<cards.length;e++) {
    const cs=[cards[a],cards[b],cards[c],cards[d],cards[e]], score=five(cs);
    if(compare(score,out.score)>0) out={score,cards:cs};
  }
  const k=out.score[0];
  out.made=k===0?[]:k===1||k===3||k===7?out.cards.filter(c=>rank(c)===out.score[1]):k===2?out.cards.filter(c=>[out.score[1],out.score[2]].includes(rank(c))):out.cards;
  out.name=HANDS[k]; return out;
}
export function player(id,name,bot=false,style='balanced',buyin=1000) {
  return {id,name,bot,style,stack:buyin,buyin,profit:0,hands:0,topupHand:0,topupUsed:0,hole:[],folded:false,inHand:false,bet:0,total:0,actedAt:null,action:'等待'};
}
export function room(code,initialBuyIn=1000) {return {code,initialBuyIn:initialAmount(initialBuyIn),players:Array(MAX_PLAYERS).fill(null),host:null,phase:'lobby',button:-1,hand:0,version:0,board:[],deck:[],pending:[],turn:-1,currentBet:0,minRaise:20,deadline:0,log:[],result:[],records:[],touched:Date.now(),expires:Date.now()+7*86400000};}
export const live = s => s.players.map((p,i)=>p&&p.inHand&&!p.folded?i:-1).filter(i=>i>=0);
export const funded = s => live(s).filter(i=>s.players[i].stack>0);
export const playing = s => ['preflop','flop','turn','river','runout'].includes(s.phase);
export function topupStatus(s,p) {
  const remaining=p&&!p.bot?Math.max(0,5000-(p.topupHand===s.hand?(p.topupUsed||0):0)):0;
  return {allowed:!!p&&!p.bot&&s.hand>0&&['lobby','done'].includes(s.phase)&&remaining>=100,remaining,step:100};
}
export function topup(s,i,amount) {
  const p=s.players[i],status=topupStatus(s,p);
  if(amount===undefined)throw Error('补码需要选择金额，请刷新页面后重试');
  if(!Number.isSafeInteger(amount)||amount<=0||amount%100!==0)throw Error('补码金额必须为 100 的正整数倍');
  if(!status.allowed)throw Error('请在一整手牌结束后补码，本轮额度用尽时需等待下一手结束');
  if(amount>status.remaining)throw Error('本轮最多还可补 '+status.remaining+' 筹码');
  if(!Number.isSafeInteger(p.stack+amount)||!Number.isSafeInteger(p.buyin+amount))throw Error('筹码数额超出范围');
  if(p.topupHand!==s.hand){p.topupHand=s.hand;p.topupUsed=0;}
  p.topupUsed=(p.topupUsed||0)+amount;p.stack+=amount;p.buyin+=amount;
  note(s,p.name+' 补充 '+amount+' 筹码 · 本轮剩余 '+(5000-p.topupUsed));
}
export function note(s,text) {s.log.unshift(text);s.log=s.log.slice(0,32);}
function next(s,i,ids) {const n=s.players.length;for(let k=1;k<=n;k++)if(ids.includes((i+k+n)%n))return(i+k+n)%n;return -1;}
function pay(p,amount) {const n=Math.min(amount,p.stack);p.stack-=n;p.bet+=n;p.total+=n;return n;}
export function start(s,fillAI=false) {
  if(playing(s)) throw Error('本手尚未结束');
  if(s.mode==='training') {
    if(!s.players.find(p=>p&&!p.bot&&p.stack>0))throw Error('请先补充筹码再开始训练');
    fillAI=true;
    for(const p of s.players)if(p?.bot&&p.stack===0){p.stack=s.initialBuyIn;p.buyin+=s.initialBuyIn;note(s,p.name+' 自动补入 '+s.initialBuyIn);}
  }
  if(fillAI) for(let i=0;i<s.players.length;i++) if(!s.players[i]) {s.players[i]=player('bot-'+i,['Atlas','Blaze','Stone','Orion','Echo','Flint','Sage','Nova'][i],true,['balanced','loose','tight'][i%3],s.initialBuyIn||1000);}
  const ids=s.players.map((p,i)=>p&&p.stack>0?i:-1).filter(i=>i>=0);
  if(ids.length<2) throw Error('至少需要两位有筹码的牌手，可补齐 AI 或补充筹码');
  s.hand++;s.phase='preflop';s.board=[];s.deck=shuffled();s.result=[];s.currentBet=20;s.minRaise=20;
  s.button=next(s,s.button,ids);
  s.players.forEach((p,i)=>{if(p) Object.assign(p,{inHand:ids.includes(i),hole:[],folded:false,bet:0,total:0,actedAt:null,action:ids.includes(i)?'等待':'等待补充筹码',startStack:p.stack});});
  for(let round=0;round<2;round++) {let i=s.button;for(let n=0;n<ids.length;n++){i=next(s,i,ids);s.players[i].hole.push(s.deck.pop());}}
  s.sb=ids.length===2?s.button:next(s,s.button,ids);s.bb=next(s,s.sb,ids);
  const small=pay(s.players[s.sb],10),big=pay(s.players[s.bb],20);
  s.players[s.sb].action='小盲 '+small;s.players[s.bb].action='大盲 '+big;
  s.pending=funded(s);note(s,'第 '+s.hand+' 手 · '+s.players[s.button].name+' 在庄位');
  if(s.mode==='training')s.trainingHand={hand:s.hand,startedAt:Date.now(),actions:[],decisions:[]};
  advance(s,s.bb);
}
export function legal(s,i) {
  const p=s.players[i]; if(!p||s.turn!==i||!playing(s)||s.phase==='runout') return null;
  const toCall=Math.max(0,s.currentBet-p.bet),max=p.bet+p.stack;
  const reopened=p.actedAt===null||s.currentBet-p.actedAt>=s.minRaise;
  return {toCall:Math.min(toCall,p.stack),canCheck:toCall===0,min:s.currentBet+s.minRaise,max,canRaise:reopened&&max>s.currentBet&&funded(s).length>1};
}
export function act(s,i,type,amount,source='manual') {
  const p=s.players[i],l=legal(s,i); if(!l) throw Error('还没轮到你行动');
  const training=s.mode==='training'&&s.trainingHand;
  const before=training&&!p.bot?decisionSnapshot(s,i,l):null;
  const phase=s.phase,betBefore=p.bet,stackBefore=p.stack;
  if(type==='fold') {p.folded=true;p.action='弃牌';}
  else if(type==='call'||type==='check') {
    if(type==='check'&&!l.canCheck) throw Error('当前需要跟注');
    const n=pay(p,l.toCall);p.action=n?'跟注 '+n:'过牌';p.actedAt=s.currentBet;
  } else if(type==='raise') {
    if(!l.canRaise) throw Error('当前不能再次加注');
    if(!Number.isSafeInteger(amount)||amount<=s.currentBet||amount>l.max||(amount<l.min&&amount!==l.max)) throw Error('加注金额不符合最小加注或全下规则');
    const delta=amount-s.currentBet;
    pay(p,amount-p.bet);
    if(delta>=s.minRaise) {s.minRaise=delta;s.pending=funded(s).filter(j=>j!==i);}
    s.currentBet=amount;p.actedAt=amount;p.action='加注至 '+amount;
    for(const j of funded(s)) if(j!==i&&s.players[j].bet<amount&&!s.pending.includes(j)) s.pending.push(j);
  } else throw Error('未知操作');
  if(!p.stack&&!p.folded) p.action+=' · 全下';
  if(training){
    const action={seat:i,phase,type:type==='call'&&l.canCheck?'check':type,amount:type==='raise'?amount:stackBefore-p.stack,paid:stackBefore-p.stack,betBefore,source:p.bot?'bot':source};
    if(before)training.decisions.push({index:training.decisions.length,before,action});
    training.actions.push(action);
  }
  note(s,p.name+' '+p.action);s.pending=s.pending.filter(j=>j!==i);
  advance(s,i);
}
function street(s) {
  s.deck.pop(); // Burn card.
  if(s.board.length===0) {s.board.push(s.deck.pop(),s.deck.pop(),s.deck.pop());s.phase='flop';}
  else {s.board.push(s.deck.pop());s.phase=s.board.length===4?'turn':'river';}
  s.currentBet=0;s.minRaise=20;
  s.players.forEach(p=>{if(p){p.bet=0;p.actedAt=null;}});
  note(s,({flop:'翻牌',turn:'转牌',river:'河牌'})[s.phase]);
}
function advance(s,after) {
  if(live(s).length===1) {settle(s,false);return;}
  s.pending=s.pending.filter(i=>funded(s).includes(i));
  // When only one player has chips, they may still owe an all-in call.
  const fs=funded(s);
  if(fs.length<=1) s.pending=s.pending.filter(i=>s.players[i].bet<s.currentBet);
  if(s.pending.length) {s.turn=next(s,after,s.pending);s.deadline=Date.now()+(s.players[s.turn].bot?1200:30000);return;}
  if(s.board.length===5) {settle(s,true);return;}
  if(fs.length<=1) {s.phase='runout';s.turn=-1;s.deadline=Date.now()+1300;return;}
  street(s);s.pending=funded(s);s.turn=next(s,s.button,s.pending);s.deadline=Date.now()+(s.players[s.turn].bot?1200:30000);
}
export function runout(s) {
  if(s.phase!=='runout') return;
  if(s.board.length===5) {settle(s,true);return;}
  street(s);s.phase='runout';s.turn=-1;s.deadline=Date.now()+1300;
}
export function settle(s,showdown) {
  const entrants=s.players.map((p,i)=>p&&p.inHand?i:-1).filter(i=>i>=0);
  const alive=live(s),scores=new Map(alive.map(i=>[i,best([...s.board,...s.players[i].hole])]));
  const levels=[...new Set(entrants.map(i=>s.players[i].total).filter(x=>x>0))].sort((a,b)=>a-b);
  s.result=[];let prev=0;
  for(const level of levels) {
    const contributors=entrants.filter(i=>s.players[i].total>=level),amount=(level-prev)*contributors.length;
    prev=level;
    let eligible=contributors.filter(i=>alive.includes(i));
    // A sole contributor's unmatched bet is returned, never counted as a win.
    if(contributors.length===1) {s.players[contributors[0]].stack+=amount;continue;}
    if(!eligible.length) throw Error('底池结算状态异常');
    let winners=eligible;
    if(showdown) {let score=[-1];for(const i of eligible) if(compare(scores.get(i).score,score)>0) score=scores.get(i).score;winners=eligible.filter(i=>compare(scores.get(i).score,score)===0);}
    const seats=s.players.length;
    winners.sort((a,b)=>((a-s.button+seats-1)%seats)-((b-s.button+seats-1)%seats));
    const split=Math.floor(amount/winners.length);let extra=amount%winners.length;
    winners.forEach(i=>{const n=split+(extra-->0?1:0);s.players[i].stack+=n;s.result.push({seat:i,amount:n,name:showdown?scores.get(i).name:'其他玩家弃牌',cards:showdown?scores.get(i).cards:[]});});
  }
  for(const i of entrants) {const p=s.players[i];p.profit+=p.stack-p.startStack;p.hands++;p.reveal=showdown&&!p.folded;}
  s.phase='done';s.turn=-1;s.pending=[];s.deadline=0;s.deck=[];
  note(s,'本手结束 · '+[...new Set(s.result.map(r=>s.players[r.seat].name))].join('、')+' 获得底池');
  if(s.mode==='training'&&s.trainingHand){
    const hero=s.players.find(p=>p&&!p.bot);
    const record={...s.trainingHand,code:s.code,initialBuyIn:s.initialBuyIn,playerCount:s.players.length,endedAt:Date.now(),outcome:{board:[...s.board],profit:hero.stack-hero.startStack,payouts:structuredClone(s.result)}};
    s.reviews=[...(s.reviews||[]),record].slice(-50);s.trainingHand=null;
  }
}
// An allowlisted, immutable information set: never copy the deck or opponents' cards.
export function decisionSnapshot(s,i,l=legal(s,i)) {
  const p=s.players[i];
  return {seat:i,phase:s.phase,button:s.button,sb:s.sb,bb:s.bb,hole:[...p.hole],board:[...s.board],pot:s.players.reduce((n,p)=>n+(p?.total||0),0),legal:{...l},
    players:s.players.map(p=>p?{stack:p.stack,bet:p.bet,total:p.total,inHand:p.inHand,folded:p.folded}:null),
    history:structuredClone(s.trainingHand?.actions||[])};
}
// Each bot receives only its own hole cards and public information.
export function botMove(info) {
  const {hole,board,style,legal:l,pot,opponents}=info;
  let strength;
  if(!board.length) {
    const rs=hole.map(rank).sort((a,b)=>b-a);
    strength=(rs[0]+rs[1])/36+(rs[0]===rs[1]?0.28:0)+(Math.floor(hole[0]/13)===Math.floor(hole[1]/13)?0.06:0)-(rs[0]-rs[1]>5?0.12:0);
  } else {
    const own=best([...hole,...board]).score;let wins=0;
    const unseen=Array.from({length:52},(_,i)=>i).filter(c=>!hole.includes(c)&&!board.includes(c));
    // Small Monte Carlo budget; unseen opponents and runouts are freshly sampled.
    for(let k=0;k<24;k++) {
      const pool=unseen.slice(),draw=()=>pool.splice(randomInt(pool.length),1)[0],b=board.slice();
      while(b.length<5)b.push(draw());
      const hero=best([...hole,...b]).score;let result=1;
      for(let j=0;j<opponents;j++){const cmp=compare(hero,best([draw(),draw(),...b]).score);if(cmp<0){result=0;break;}if(cmp===0)result*=0.5;}
      wins+=result;
    }
    strength=wins/24; if(own[0]>=6) strength=Math.max(strength,0.85);
  }
  const roll=randomInt(1000)/1000,bias=style==='loose'?0.12:style==='tight'?-0.10:0;
  const odds=l.toCall/(pot+l.toCall||1);
  if(l.toCall&&strength+bias<odds+0.12&&roll>0.12) return {type:'fold'};
  if(l.canRaise&&((strength+bias>0.64&&roll<0.65)||(style==='loose'&&roll<0.13))) {
    const amount=Math.min(l.max,Math.max(l.min,Math.round(l.min+pot*(style==='loose'?0.7:0.4))));
    return {type:'raise',amount};
  }
  return {type:l.canCheck?'check':'call'};
}
export function botInfo(s,i) {const p=s.players[i];return {hole:p.hole.slice(),board:s.board.slice(),style:p.style,legal:legal(s,i),pot:s.players.reduce((v,p)=>v+(p?.total||0),0),opponents:live(s).length-1};}
export function view(s,id,connected=[]) {
  const me=s.players.findIndex(p=>p?.id===id),p=s.players[me];
  const hand=p&&p.inHand&&!p.folded&&s.board.length>=3?best([...p.hole,...s.board]):null;
  return {type:'state',code:s.code,mode:s.mode||'friends',reviewHand:s.mode==='training'?s.reviews?.at(-1)?.hand||null:null,version:s.version,phase:s.phase,hand:s.hand,initialBuyIn:s.initialBuyIn||1000,topup:topupStatus(s,p),button:s.button,sb:s.sb,bb:s.bb,turn:s.turn,deadline:s.deadline,now:Date.now(),board:s.board,me,host:s.host,hostConnected:connected.includes(s.host),pot:s.players.reduce((v,p)=>v+(p?.total||0),0),legal:legal(s,me),made:hand?{name:hand.name,cards:hand.made}:null,result:s.result,log:s.log,expires:s.expires,
    players:s.players.map(p=>p?{id:p.id,name:p.name,bot:p.bot,style:p.style,stack:p.stack,profit:p.profit,hands:p.hands,bet:p.bet,total:p.total,inHand:p.inHand,folded:p.folded,action:p.action,connected:p.bot||connected.includes(p.id),hole:p.id===id||(s.phase==='done'&&p.reveal)?p.hole:p.hole.map(()=>null)}:null),
    records:s.records.map(r=>({id:r.id,name:r.name,profit:r.profit,hands:r.hands}))};
}
