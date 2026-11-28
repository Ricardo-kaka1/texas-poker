import {best,rank} from './engine.mjs';
export const COACH_VERSION='teaching-v1';
export const COACH_MODEL='@cf/qwen/qwen3-30b-a3b-fp8';
export const CAUTION='启发式教学，不是 GTO 求解结果。未建立对手完整范围，不能据此断言精确胜率、混合频率或 EV。';
const round=n=>Math.round(n*100)/100;
export function position(b){
 const ids=b.players.map((p,i)=>p?.inHand?i:-1).filter(i=>i>=0),ordered=[];
 for(let k=1;k<=b.players.length;k++){const i=(b.button+k)%b.players.length;if(ids.includes(i))ordered.push(i);}
 if(b.seat===b.button)return 'BTN';if(b.seat===b.sb)return 'SB';if(b.seat===b.bb)return 'BB';
 const nonBlind=ordered.filter(i=>i!==b.sb&&i!==b.bb&&i!==b.button),at=nonBlind.indexOf(b.seat);
 if(at===nonBlind.length-1)return 'CO';if(at===nonBlind.length-2)return 'HJ';return at===0?'UTG':'MP';
}
export function candidates(b){
 const l=b.legal,p=b.players[b.seat],out=[{id:'fold',type:'fold',label:'弃牌'}];
 out.push(l.canCheck?{id:'check',type:'check',label:'过牌'}:{id:'call',type:'call',label:'跟注 '+l.toCall});
 if(l.canRaise){
  const previousRaise=b.history.filter(a=>a.phase==='preflop'&&a.type==='raise').at(-1);
  const limpers=b.history.filter(a=>a.phase==='preflop'&&a.type==='call').length;
  const openSize=previousRaise?previousRaise.amount*(['BTN','CO'].includes(position(b))?3:4):50+20*limpers;
  const values=b.board.length?[Math.round(p.bet+l.toCall+(b.pot+l.toCall)/3),Math.round(p.bet+l.toCall+(b.pot+l.toCall)*2/3)]:[Math.max(openSize,l.min)];
  for(const raw of [...values,l.max]){const amount=Math.min(l.max,Math.max(l.min,raw));if(!out.some(x=>x.amount===amount))out.push({id:'raise-'+amount,type:'raise',amount,label:(amount===l.max?'全下至 ':b.legal.canCheck&&p.bet===0?'下注至 ':'加注至 ')+amount});}
 }
 return out;
}
export function analyze(d){
 const b=d.before,p=b.players[b.seat],l=b.legal,pos=position(b),options=candidates(b);
 const opponents=b.players.filter((q,i)=>q&&i!==b.seat&&q.inHand&&!q.folded);
 const effective=opponents.map(q=>Math.min(p.stack,q.stack));
 const cap=p.total+l.toCall,eligible=b.players.reduce((n,q)=>n+(q?Math.min(q.total,cap):0),0);
 const odds=l.toCall?round(l.toCall/(eligible+l.toCall)*100):0;
 const facts={position:pos,pot:b.pot,toCall:l.toCall,callThresholdPercent:odds,stackBB:round(p.stack/20),effectiveBB:effective.map(x=>round(x/20)),spr:b.pot?round(p.stack/b.pot):null,opponents:opponents.length,handName:b.board.length?best([...b.hole,...b.board]).name:'翻前未成牌'};
 const reasons=[],add=(topic,text)=>reasons.push({id:'r'+reasons.length,topic,text});
 add('位置', ['BTN','CO'].includes(pos)?'后位通常可以观察更多对手行动，但不能忽视身后盲位和前面的加注。':'早中位或盲位应更重视位置劣势；没有后位优势时，不要照搬按钮位的宽范围。');
 if(l.toCall)add('底池赔率','跟注门槛按可争夺底池计算，只是忽略未来下注的盈亏平衡条件，不是你的实际胜率；还要考虑范围、后续行动及反向隐含赔率。');
 else add('免费过牌','当前可以免费过牌；弃牌会放弃免费实现牌力的机会。');
 let primary=l.canCheck?'check':'fold',assessment='需要结合范围判断，不能仅凭结果判错。';
 const raise=options.find(o=>o.type==='raise'&&o.amount<l.max);
 if(!b.board.length){
  const [hi,lo]=b.hole.map(rank).sort((a,b)=>b-a),pair=hi===lo,suited=Math.floor(b.hole[0]/13)===Math.floor(b.hole[1]/13);
  const strong=pair&&hi>=11||hi===14&&lo>=13;
  const late=['BTN','CO'].includes(pos);
  const playable=strong||pair||hi>=13&&lo>=10||suited&&hi-lo<=2&&lo>=7||late&&suited&&(hi>=11&&lo>=7||hi===14);
  const raised=b.history.some(a=>a.phase==='preflop'&&a.type==='raise');
  const limpers=b.history.filter(a=>a.phase==='preflop'&&a.type==='call').length;
  add('起手牌','起手牌选择需要结合位置、筹码深度和前序行动；对子、同花与连张有不同的可玩性，不能单用两张牌点数相加判断。');
  if(!raised&&!limpers&&playable&&raise&&!l.canCheck){primary=raise.id;add('主动入池','无人入池时，选定要继续的起手牌通常可以主动加注，而不是默认跛入；这里的尺度是教学参考，不是求解器唯一答案。');}
  else if(l.canCheck)primary='check';
  else if(playable&&(strong||l.toCall<=Math.min(p.stack/5,b.pot/2))){primary=strong&&raise?raise.id:'call';add('范围不确定','这手起手牌有可玩性，但面对加注或多人入池，跟注与再加注取决于对手范围和有效筹码；请同时比较备选动作。');}
  else add('起手牌纪律',suited?'同花会改善部分可玩性，但不自动意味着值得跟注；还应检查连接性、位置、入池成本和被支配风险。':'需要投入筹码时，应检查起手牌的连接性、位置、入池成本和被支配风险；保守规则优先考虑弃牌，不等于证明其他行动错误。');
 }else{
  const made=best([...b.hole,...b.board]),boardOnly=b.board.length===5&&best(b.board).score.join(',')===made.score.join(',');
  const suitCounts=[0,1,2,3].map(s=>[...b.hole,...b.board].filter(c=>Math.floor(c/13)===s).length);
  const flushDraw=b.board.length<5&&suitCounts.some((n,s)=>n===4&&b.hole.some(c=>Math.floor(c/13)===s));
  const unique=new Set([...b.hole,...b.board].map(rank));if(unique.has(14))unique.add(1);
  const straightDraw=b.board.length<5&&made.score[0]<4&&Array.from({length:10},(_,i)=>i+1).some(low=>Array.from({length:5},(_,i)=>low+i).filter(r=>unique.has(r)).length===4);
  const pairedBoard=new Set(b.board.map(rank)).size<b.board.length;
  const strong=!boardOnly&&(made.score[0]>=4||made.score[0]>=2&&!pairedBoard);
  const topPair=made.score[0]===1&&b.hole.some(c=>rank(c)===made.score[1])&&made.score[1]>=Math.max(...b.board.map(rank));
  if(strong&&l.canCheck&&raise){primary=raise.id;add('价值下注','已有较强成牌时，可以考虑从更弱牌获得跟注；下注前明确哪些更弱组合会继续，不能仅因为自己牌型较大就全下。');}
  else if(strong&&!l.canCheck){primary='call';add('控制风险','较强成牌可考虑继续，但不能忽视公共牌上的更强组合、对手下注范围和身后玩家。');}
  else if(l.canCheck){primary='check';add('底池控制','过牌保留摊牌价值并控制底池。若考虑下注，需要区分是在获取更弱牌的跟注，还是让更强牌弃牌。');}
  else if(topPair&&l.toCall<=b.pot/2){primary='call';add('摊牌价值','顶对或超对面对相对较小的下注，可以考虑跟注保留摊牌价值；这依赖对手仍有更弱牌和诈唬，多人底池及强加注时需重新评估。');}
  else {primary='fold';add('面对下注','没有可靠范围或足够强的成牌证据时，保守备选是弃牌；这不是断言跟注错误，需检查对手可能的价值牌和诈唬组合。');}
  if(flushDraw||straightDraw)add('听牌','存在可能的听牌结构，但补牌并不一定干净：对手可能形成更强牌。不要把所有看似有用的牌直接当作稳赢补牌。');
  if(pairedBoard||boardOnly)add('公共牌影响','公共牌配对或共享成牌会夸大表面牌型强度；要区分底牌真正改善了什么，以及对手是否同样拥有这个牌型。');
  add('诈唬与阻断牌','诈唬需要有可解释的价值范围，并考虑阻断对手强牌、保留其弃牌组合；单张阻断牌不足以自动证明应该下注。');
 }
 if(opponents.length>1)add('多人底池','多人底池至少有多位对手可能继续，不能直接套用单挑诈唬频率或防守比例；建议更谨慎地判断薄价值与诈唬。');
 if(facts.stackBB<30)add('筹码深度','浅筹码下小额下注也可能让剩余筹码与底池接近，行动前先考虑后续是否容易被迫全下。');
 if(d.action.type==='raise'&&d.action.amount-p.bet>Math.max(100,b.pot*2)&&primary==='fold')assessment='建议重点复查：这次大额加注的目的是什么？需要明确哪些更弱牌会跟注、哪些更强牌会弃牌；不能只靠阻断牌或希望对手弃牌。';
 if(d.action.type==='fold'&&l.canCheck)assessment='值得调整：当时可以免费过牌，没有必要直接放弃手牌。';
 if(d.action.source==='timeout')assessment='本步由超时触发，先检查是否因断线或未及时操作；不把它当作主动策略选择。';
 return {version:COACH_VERSION,facts,options,primary,assessment,reasons,uncertainty:CAUTION};
}
export function reviewRecord(record){
 const decisions=record.decisions.map(d=>({...d,analysis:analyze(d)}));
 const issues=decisions.filter(d=>/^(值得调整|建议重点复查)/.test(d.analysis.assessment)||d.action.source==='timeout').map(d=>d.analysis.assessment);
 return {...record,version:COACH_VERSION,decisions,summary:issues.length?[...new Set(issues)].slice(0,3):['未发现可以仅凭规则确认的明显问题。建议复查本手的位置、下注目的与多人底池判断；结果好坏不代表决策质量。']};
}
// Model sees one decision only. Names, IDs, future actions and outcomes are absent.
export function modelInput(d){
 const a=analyze(d);
 return {information:d.before,action:d.action,facts:a.facts,primary:a.primary,options:a.options,explanations:a.reasons};
}
export async function explain(ai,d,model=COACH_MODEL,timeoutMs=20000){
 const input=modelInput(d);
 if(JSON.stringify(input).length>18000)return {status:'fallback',message:'记录较长，本步采用完整规则讲解。'};
 // Constrained composition prevents fabricated numbers/action frequencies from reaching users.
 const messages=[{role:'system',content:'你是中文扑克教学编辑。依据这一时点的信息，选择最值得学习的解释，并按教学顺序排列。只返回 JSON {"order":["r0",...] }，选择 explanations 中已有 id，最多五项。不得输出新事实、百分比、自由文本或其他字段。'}, {role:'user',content:JSON.stringify(input)}];
 let timer;
 try{
  const response=await Promise.race([ai.run(model,{messages,max_tokens:300,temperature:0.1,response_format:{type:'json_object'}}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);})]);
  const raw=response.response??response.choices?.[0]?.message?.content;
  const parsed=typeof raw==='string'?JSON.parse(raw):raw;
  if(!parsed||Object.keys(parsed).join(',')!=='order'||!Array.isArray(parsed.order)||parsed.order.length<1||parsed.order.length>5||new Set(parsed.order).size!==parsed.order.length||parsed.order.some(id=>!input.explanations.some(r=>r.id===id)))throw Error('invalid');
  return {status:'ready',model,version:COACH_VERSION,text:parsed.order.map(id=>input.explanations.find(r=>r.id===id).text).join('\n\n'),message:'AI 整理 · 内容受教学规则约束，不是求解结果'};
 }catch{return {status:'fallback',message:'AI 讲解暂不可用，已显示规则复盘。不会自动重试或改用付费服务。'};}
 finally{clearTimeout(timer);}
}
