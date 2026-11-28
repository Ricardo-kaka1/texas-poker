import {createHistoryStore} from '/history-store.js';
const streets={preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌'};
const card=c=>String(({11:'J',12:'Q',13:'K',14:'A'})[c%13+2]||c%13+2)+['♣','♦','♥','♠'][Math.floor(c/13)];
const action=a=>({fold:'弃牌',check:'过牌',call:'跟注 ',raise:'加注至 '})[a.type]+(['call','raise'].includes(a.type)?a.amount:'')+(a.source==='timeout'?'（超时）':'');
function el(tag,text='',cls=''){const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;}
function button(text,fn){const b=el('button',text);b.type='button';b.onclick=fn;return b;}
export function createTrainingUI({getSession,getState}){
 const root=document.getElementById('training-review'),historyRoot=document.getElementById('training-history'),notice=document.getElementById('training-notice');
 const store=createHistoryStore();let current=null,index=0,practice=false,answer=null,rows=[],filter=false,activeKey='',loadingKey='',cleared=false,epoch=0;
 const pending=new Set();let queue=Promise.resolve();
 function report(e){notice.textContent='本地训练记录未保存或无法读取：'+e.message+'。请允许网站存储；本次复盘仍可查看。';}
 async function api(operation,body={},code){const s=getSession();if(!s||code&&code!==s.code)throw Error('历史房间未连接，仅查看已保存内容');const response=await fetch('/api/rooms/'+s.code+'/'+operation,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:s.token,...body})});const data=await response.json();if(!response.ok)throw Error(data.error||'复盘读取失败');return data;}
 async function persist(record){if(cleared)return;try{rows=await store.save(record);}catch(e){report(e);}}
 async function list(){try{rows=await store.list();drawHistory();}catch(e){report(e);}}
 function isPlaying(){return ['preflop','flop','turn','river','runout'].includes(getState()?.phase);}
 function drawHistory(){
  historyRoot.replaceChildren(el('h2',filter?'收藏练习':'训练历史'),el('p','仅保存在本浏览器 · 最近 200 手 · 收藏最多 100 手','muted'));
  historyRoot.append(button(filter?'查看全部历史':'只看收藏',()=>{filter=!filter;drawHistory();}),button('清除本地历史',()=>{
   const prompt=el('div','','row');prompt.append(el('span','清除本浏览器的复盘、收藏和练习记录？'),button('确认清除',async()=>{try{await store.clear();rows=[];cleared=true;epoch++;current=null;root.hidden=true;drawHistory();notice.textContent='本地历史已清除。下一手结算后将重新保存。';}catch(e){report(e);}}),button('取消',()=>prompt.remove()));historyRoot.append(prompt);
  }));
  const entries=rows.filter(r=>!filter||r.favorites.length);if(!entries.length)historyRoot.append(el('p','还没有记录。完成一手训练后会自动保存。','muted'));
  for(const row of entries){const r=row.record;const b=button(new Date(r.endedAt).toLocaleString()+' · '+r.playerCount+' 人 · 第 '+r.hand+' 手'+(row.favorites.length?' ★':'')+' · '+(r.outcome.profit>=0?'+':'')+r.outcome.profit,()=>{
   if(isPlaying()){notice.textContent='请先完成当前手牌，再查看复盘。';return;}
   current=structuredClone(r);index=filter?row.favorites[0]:0;practice=filter;answer=null;draw();root.scrollIntoView({block:'start'});
  });b.className='history-entry';historyRoot.append(b);}
 }
 function draw(){
  root.hidden=!current||isPlaying();if(root.hidden)return;
  document.getElementById('game').hidden=!getState()||practice&&!answer;
  if(practice&&!answer)historyRoot.hidden=true;
  root.replaceChildren(el('h2','训练复盘 · 第 '+current.hand+' 手'),el('p','只按当时信息分析 · 启发式教学，不是 GTO 求解器','muted'));
  const nav=el('div','','row');nav.append(button('上一步',()=>{index--;practice=false;answer=null;draw();}),el('span',(index+1)+' / '+current.decisions.length),button('下一步',()=>{index++;practice=false;answer=null;draw();}));nav.children[0].disabled=index<=0;nav.children[2].disabled=index>=current.decisions.length-1;root.append(nav);
  if(!current.decisions.length){root.append(el('p','本手没有需要你行动的决策。'));return;}
  const d=current.decisions[index],a=d.analysis,b=d.before;
  root.append(el('h3',streets[b.phase]+' · '+a.facts.position));
  for(const [label,cards] of [['当时底牌',b.hole],['当时公共牌',b.board]]){root.append(el('p',label));const faces=el('div','','cards');faces.setAttribute('aria-label',label);faces.style.justifyContent='flex-start';if(!cards.length)faces.append(el('span','尚未发出','muted'));for(const c of cards)faces.append(el('span',card(c),'card'+([1,2].includes(Math.floor(c/13))?' red':'')));root.append(faces);}
  root.append(el('p','底池 '+a.facts.pot+' · 需跟注 '+a.facts.toCall+' · 剩余 '+a.facts.stackBB+' BB · '+a.facts.opponents+' 位未弃牌对手','review-facts'));
  const table=el('table'),head=el('tr');['座位','剩余筹码','本街下注','状态'].forEach(t=>head.append(el('th',t)));table.append(head);
  b.players.forEach((p,i)=>{if(!p)return;const tr=el('tr');[String(i+1)+(i===b.seat?'（你）':''),p.stack,p.bet,p.folded?'已弃牌':p.inHand?'在本手':'未参与'].forEach(v=>tr.append(el('td',String(v))));table.append(tr);});root.append(table);
  const history=el('details');history.append(el('summary','查看此前行动（不包含未来动作）'));for(const h of b.history)history.append(el('p',(streets[h.phase]||h.phase)+' · 座位 '+(h.seat+1)+' '+action(h),'muted'));root.append(history);
  const tools=el('div','','row'),id=current.code+':'+current.hand,row=rows.find(r=>r.id===id);
  tools.append(button(row?.favorites.includes(index)?'取消收藏本步':'收藏练习',async()=>{try{rows=await store.favorite(id,index);draw();drawHistory();}catch(e){report(e);}}),button(practice?'退出回练':'重新选择',()=>{practice=!practice;answer=null;draw();}));root.append(tools);
  if(practice&&!answer){
   root.append(el('p','如果回到这一刻，你会怎样行动？原操作、建议和本手结果已隐藏。'));
   const choices=el('div','','row');for(const o of a.options)choices.append(button(o.label,async()=>{answer=o.id;try{rows=await store.attempt(id,index,o.id);}catch(e){report(e);}draw();}));root.append(choices);return;
  }
  if(answer)root.append(el('p','你的重新选择：'+a.options.find(o=>o.id===answer)?.label+'。这是对比练习，不代表其他合法选项必然错误。','message'));
  root.append(el('p','实际操作：'+action(d.action)),el('h3','建议与备选操作'),el('p','优先考虑：'+a.options.find(o=>o.id===a.primary)?.label),el('p','其他合法选项：'+a.options.filter(o=>o.id!==a.primary).map(o=>o.label).join(' / '),'muted'),el('p',a.assessment));
  if(b.legal.toCall)root.append(el('p','忽略未来下注的跟注门槛：'+a.facts.callThresholdPercent+'%（可争夺底池口径，不是你的胜率）'));
  for(const r of a.reasons)root.append(el('p',r.topic+'：'+r.text));root.append(el('p',a.uncertainty,'message'));
  const coach=current.coaching?.[a.version+':'+index];root.append(el('h3','AI 教学整理'),el('p',coach?.message||'正在请求讲解；规则分析已可阅读。','muted'));
  if(coach?.text)root.append(el('p',coach.text,'coach-text'));
  root.append(el('h3','本手学习重点'));current.summary.forEach(t=>root.append(el('p',t)));
  root.append(el('p','结果单独记录：本手 '+(current.outcome.profit>=0?'+':'')+current.outcome.profit+' 筹码；不用于判断上述决策。','muted'));
  if(!coach)requestExplanation(current,index);
 }
 function requestExplanation(record,decision){
  const k=record.code+':'+record.hand+':'+decision,cacheKey=record.version+':'+decision,requestEpoch=epoch;if(pending.has(k))return;
  if(getSession()?.code!==record.code){record.coaching??={};record.coaching[cacheKey]={status:'offline',message:'离线历史：本步没有已保存的 AI 讲解，规则复盘可用。'};draw();return;}
  pending.add(k);
  queue=queue.then(async()=>{
   if(requestEpoch!==epoch||isPlaying())return;
   let result;try{result=await api('explain',{hand:record.hand,decision},record.code);}catch(e){result={status:'fallback',message:e.message+'；已保留规则复盘。'};}
   if(requestEpoch!==epoch)return;
   record.coaching??={};record.coaching[cacheKey]=result;await persist(record);
   if(current?.code===record.code&&current.hand===record.hand){current.coaching??={};current.coaching[cacheKey]=result;draw();}
  }).catch(e=>{notice.textContent='讲解暂不可用：'+e.message;}).finally(()=>pending.delete(k));
 }
 async function update(s){
  if(isPlaying())document.getElementById('game').hidden=false;
  root.hidden=isPlaying()||!current;historyRoot.hidden=isPlaying()||practice&&!answer;
  if(s.mode!=='training')return;
  if(s.phase!=='done'||!s.reviewHand)return;
  const key=s.code+':'+s.reviewHand;if(key===activeKey||key===loadingKey)return;loadingKey=key;const requestEpoch=epoch;
  try{const record=await api('review',{hand:s.reviewHand});if(requestEpoch!==epoch)return;activeKey=key;cleared=false;await persist(record);
   if(getState()?.code===record.code&&getState().hand===record.hand&&!isPlaying()){current=record;index=0;practice=false;answer=null;draw();drawHistory();}
  }catch(e){notice.textContent='复盘读取失败：'+e.message;root.hidden=false;root.replaceChildren(button('重试读取本手复盘',()=>{loadingKey='';update(getState());}));}finally{if(loadingKey===key)loadingKey='';}
 }
 document.getElementById('history-open').onclick=()=>{if(isPlaying()){notice.textContent='请完成当前手牌后再查看历史。';return;}historyRoot.hidden=!historyRoot.hidden;if(!historyRoot.hidden)list();};
 return {update};
}
