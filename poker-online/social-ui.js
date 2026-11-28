const GIFTS={rose:{name:'送玫瑰',icon:'🌹',verb:'送了一朵玫瑰给'},tomato:{name:'扔番茄',icon:'🍅',verb:'扔了一颗番茄给'},cappuccino:{name:'请喝卡布奇诺',icon:'☕',verb:'请喝卡布奇诺：'}};
const make=(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;};

export function createSocialUI({getState,getSocket,getSeat,root}){
  const style=make('style');style.textContent=`
  .social-panel{margin:20px 0;padding:0;overflow:hidden}.social-panel[hidden]{display:none}
  .social-panel summary{padding:17px 20px;cursor:pointer;font-weight:700;color:var(--gold);min-height:54px}
  .social-content{padding:0 20px 20px}.social-meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--muted)}
  .social-meta label{display:flex;align-items:center;gap:6px}.social-meta input{width:auto;min-height:0}
  .social-feed{height:235px;overflow-y:auto;overscroll-behavior:contain;margin:12px 0;border-top:1px solid var(--edge);padding:10px 0;scrollbar-gutter:stable}
  .social-message{padding:8px 12px;margin:6px 0;border-radius:10px;background:#0e1d1980;overflow-wrap:anywhere;white-space:pre-wrap}
  .social-message.mine{border-left:2px solid var(--gold);background:#29443680}.social-message.gift{color:#ecd19a}
  .social-message small{display:block;margin-bottom:3px;font-size:11px}.social-compose{display:flex;gap:8px;align-items:end}
  .social-compose textarea{font:inherit;color:inherit;background:#0e1d19;border:1px solid var(--edge);border-radius:10px;padding:10px;resize:vertical;min-height:48px;max-height:140px;flex:1;min-width:0}
  .social-compose textarea:focus-visible{outline:2px solid var(--gold)}.social-status{min-height:24px;font-size:12px;color:#ffcfad;margin-top:6px}
  .social-seat-button{font-size:12px;padding:4px 10px;margin-top:6px;min-height:36px;color:var(--gold)}
  .social-picker{color:#edf5ef;background:#162321;border:1px solid #ecd19a;border-radius:18px;padding:22px;max-width:calc(100vw - 28px);width:360px}
  .social-picker::backdrop{background:#07120eb0}.social-picker h2{overflow-wrap:anywhere}.social-choices{display:grid;gap:10px;margin:16px 0}.social-choices button{text-align:left}
  .social-fx{position:absolute;left:0;top:0;width:36px;height:36px;z-index:8;pointer-events:none;filter:drop-shadow(0 3px 4px #0005)}
  .social-impact{position:absolute;z-index:8;pointer-events:none;color:#f5ede0;font-size:24px}.social-unread{font-size:12px;color:var(--green);margin-left:12px}
  @media(max-width:600px){.social-content{padding:0 12px 12px}.social-panel summary{padding:14px 12px}.social-feed{height:190px}.social-compose button{padding:10px}.social-meta{font-size:11px}}
  `;document.head.append(style);
  const panel=make('details','panel social-panel');panel.hidden=true;panel.open=!matchMedia('(max-width:600px)').matches;
  const summary=make('summary','','同桌聊天'),badge=make('span','social-unread');summary.append(badge);
  const content=make('div','social-content'),meta=make('div','social-meta'),hint=make('span','','同桌可见 · 最近 100 条 · 互动免费');
  const label=make('label'),disable=make('input');disable.type='checkbox';label.append(disable,document.createTextNode('关闭互动动画'));meta.append(hint,label);
  try{disable.checked=localStorage.getItem('poker-social-motion')==='off';}catch{}
  const feed=make('div','social-feed');feed.setAttribute('role','log');feed.setAttribute('aria-label','同桌聊天记录');feed.setAttribute('aria-live','polite');
  const form=make('form','social-compose'),input=make('textarea');input.rows=1;input.placeholder='和牌友聊两句…';input.setAttribute('aria-label','聊天内容，最多 200 字');
  const send=make('button','primary','发送');send.type='submit';form.append(input,send);
  const status=make('div','social-status');status.setAttribute('role','status');content.append(meta,feed,form,status);panel.append(summary,content);
  document.querySelector('.lower').before(panel);
  const picker=make('dialog','social-picker'),title=make('h2'),choices=make('div','social-choices'),close=make('button','','取消');title.id='social-picker-title';picker.setAttribute('aria-labelledby',title.id);picker.append(title,choices,close);document.body.append(picker);close.onclick=()=>picker.close();
  let code=null,events=[],lastSeq=0,unread=0,ready=false,animationReady=false,targetId=null,offset=0,chatUntil=0,giftUntil=0;
  const pending=new Map(),buttons=new Map(),effects=new Set(),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function feedback(text){status.textContent=text;}
  function cancelEffects(){for(const fx of [...effects])fx.cancel();}
  function isReady(){return ready&&getSocket()?.readyState===1&&getState()?.mode!=='training';}
  function updateControls(){
    const now=Date.now();send.disabled=!isReady()||now<chatUntil||[...pending.values()].some(p=>p.type==='chat_send');input.disabled=!isReady();
    for(const b of buttons.values())b.disabled=!isReady()||now<giftUntil||[...pending.values()].some(p=>p.type==='gift_send');
  }
  function markRead(){if(panel.open&&!document.hidden&&feed.scrollHeight-feed.scrollTop-feed.clientHeight<35){unread=0;badge.textContent='';}}
  feed.onscroll=markRead;panel.ontoggle=()=>{if(panel.open){feed.scrollTop=feed.scrollHeight;unread=0;badge.textContent='';}};
  function draw(scroll=false){
    const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<35,me=getState()?.players[getState()?.me]?.id;
    feed.replaceChildren(...events.map(e=>{
      const own=e.senderId===me,row=make('div','social-message'+(own?' mine':'')+(e.kind==='gift'?' gift':''));
      const time=new Date(e.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      row.append(make('small','',e.senderName+(own?'（你）':'')+' · '+time));
      const text=e.kind==='chat'?e.text:(GIFTS[e.gift]?.icon||'')+' '+(GIFTS[e.gift]?.verb||'送礼给')+' '+e.targetName;
      row.append(document.createTextNode(text));return row;
    }));
    if(!events.length)feed.append(make('p','muted','说声你好，或点击牌手的「互动」送出小惊喜。'));
    if(bottom||scroll)feed.scrollTop=feed.scrollHeight;
    markRead();
  }
  function settle(id,success,error){
    const p=pending.get(id);if(!p)return;clearTimeout(p.timer);pending.delete(id);
    if(success){if(p.type==='chat_send'&&input.value===p.text)input.value='';feedback('已发送');}
    else feedback(error||'发送失败，请重试');updateControls();
  }
  function transmit(type,payload){
    if(!isReady()){feedback('连接中断，请重连后再发送');return;}
    const requestId=String(Math.floor(Date.now()+offset))+':'+crypto.randomUUID();
    const entry={type,...payload,timer:setTimeout(()=>{settle(requestId,false,'未收到发送确认，请先查看记录后再决定是否重发');},8000)};
    pending.set(requestId,entry);feedback('正在发送…');
    try{getSocket().send(JSON.stringify({type,requestId,...payload}));}catch{settle(requestId,false,'连接中断，未能发送');}
    updateControls();
  }
  form.onsubmit=e=>{e.preventDefault();if(send.disabled)return;const text=input.value.trim();if(!text||[...text].length>200){feedback('请输入 1–200 字（支持 emoji）');return;}transmit('chat_send',{text:input.value});};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();form.requestSubmit();}};
  for(const [gift,g]of Object.entries(GIFTS)){const b=make('button','',g.icon+'  '+g.name);b.type='button';b.onclick=()=>{picker.close();transmit('gift_send',{targetId,gift});};choices.append(b);}
  disable.onchange=()=>{try{localStorage.setItem('poker-social-motion',disable.checked?'off':'on');}catch{feedback('动画偏好未能保存，本次仍然有效');}if(disable.checked)cancelEffects();};
  reduced.addEventListener('change',()=>{if(reduced.matches)cancelEffects();});
  function giftSVG(gift){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 48 48');svg.setAttribute('aria-hidden','true');svg.classList.add('social-fx');
    const shapes=gift==='rose'?[
      ['path',{d:'M24 21 Q30 34 20 46 M25 35 Q9 24 13 38 Q19 43 24 38',fill:'#68b987',stroke:'#68b987','stroke-width':3}],
      ['path',{d:'M24 27 C2 23 6 4 19 8 C28 -2 42 9 34 20 Q32 28 24 27Z',fill:'#ed557a'}],
      ['path',{d:'M13 13 Q23 27 32 11 M17 9 Q20 19 29 20',fill:'none',stroke:'#a9264c','stroke-width':2}]
    ]:gift==='tomato'?[
      ['ellipse',{cx:24,cy:27,rx:20,ry:17,fill:'#ef634c'}],['path',{d:'M24 14 L13 7 L20 15 L9 18 L22 19 L30 9 L27 17 L39 18 L29 22Z',fill:'#6aaf64'}],['ellipse',{cx:14,cy:26,rx:3,ry:5,fill:'#ffa18b'}]
    ]:[
      ['ellipse',{cx:23,cy:41,rx:21,ry:4,fill:'#b4c5b5'}],['path',{d:'M35 19 Q49 14 43 29 Q40 33 35 30',fill:'none',stroke:'#f8e6c3','stroke-width':4}],['path',{d:'M6 16 H37 L33 36 Q23 44 11 36Z',fill:'#f8e6c3'}],['ellipse',{cx:22,cy:16,rx:15,ry:6,fill:'#946343'}],['path',{d:'M13 16 Q22 6 29 16 Q22 26 13 16',fill:'#efcc91'}],['path',{d:'M19 10 Q12 5 19 1 M28 10 Q21 5 28 1',fill:'none',stroke:'#f4eddf','stroke-width':2}]
    ];
    for(const[tag,attrs]of shapes){const n=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))n.setAttribute(k,String(v));svg.append(n);}return svg;
  }
  function locate(id){const s=getState(),i=s?.players.findIndex(p=>p?.id===id);return i>=0?getSeat(i)?.label:null;}
  function play(e){
    if(!animationReady||disable.checked||reduced.matches||document.hidden||effects.size>=3||!root.animate)return;
    const from=locate(e.senderId),to=locate(e.targetId);if(!from||!to)return;
    const r=root.getBoundingClientRect(),a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    const x=a.left+a.width/2-r.left-18,y=a.top-r.top-12,dx=b.left+b.width/2-r.left-18,dy=b.top-r.top-12;
    const icon=giftSVG(e.gift);root.append(icon);const animations=[],nodes=[icon];let stopped=false;
    const fx={senderId:e.senderId,targetId:e.targetId,cancel(){if(stopped)return;stopped=true;for(const a of animations)a.cancel();for(const n of nodes)n.remove();effects.delete(fx);}};effects.add(fx);
    const flight=icon.animate([{transform:`translate(${x}px,${y}px) scale(.7)`,opacity:0},{transform:`translate(${(x+dx)/2}px,${Math.min(y,dy)-45}px) rotate(-18deg)`,opacity:.9,offset:.5},{transform:`translate(${dx}px,${dy}px) scale(1)`,opacity:1}],{duration:650,easing:'ease-in-out',fill:'forwards'});animations.push(flight);
    flight.finished.then(()=>{
      if(stopped)return;icon.remove();const impact=make('span','social-impact',e.gift==='rose'?'✿ ✿':e.gift==='tomato'?'●':'♨');impact.setAttribute('aria-hidden','true');impact.style.left=dx+'px';impact.style.top=dy+'px';impact.style.color=e.gift==='tomato'?'#ef634c':e.gift==='rose'?'#ed8ea6':'#f8e6c3';nodes.push(impact);root.append(impact);
      const end=impact.animate([{transform:'scale(.5)',opacity:.9},{transform:e.gift==='cappuccino'?'translateY(-25px) scale(1.3)':'scale(1.7)',opacity:0}],{duration:450,easing:'ease-out'});animations.push(end);end.finished.then(()=>fx.cancel(),()=>fx.cancel());
    },()=>fx.cancel());
  }
  function update(s){
    if(code!==s.code){cancelEffects();for(const p of pending.values())clearTimeout(p.timer);pending.clear();code=s.code;events=[];lastSeq=0;unread=0;chatUntil=giftUntil=0;input.value='';badge.textContent='';feedback('');draw(true);}
    panel.hidden=s.mode==='training';offset=s.now-Date.now();
    for(let i=0;i<s.players.length;i++){
      const node=getSeat(i);if(!node)continue;let b=buttons.get(i);if(!b){b=make('button','social-seat-button','互动');b.type='button';node.body.append(b);buttons.set(i,b);b.onclick=()=>{const p=getState()?.players[i];if(!p)return;targetId=p.id;title.textContent='送给 '+p.name;picker.showModal();};}
      const p=s.players[i];b.hidden=panel.hidden||!p||i===s.me;if(p)b.setAttribute('aria-label','与 '+p.name+' 互动');
    }
    for(const fx of [...effects])if(!locate(fx.targetId)||!locate(fx.senderId))fx.cancel();
    if(picker.open&&!s.players.some(p=>p?.id===targetId))picker.close();updateControls();
  }
  function receive(msg){
    if(!msg.type?.startsWith('social_'))return false;
    if(msg.type==='social_error'){settle(msg.requestId,false,msg.error);feedback(msg.error);return true;}
    if(msg.type==='social_ack'){settle(msg.requestId,true);return true;}
    if(msg.code!==code)return true;
    offset=(msg.now||Date.now()+offset)-Date.now();
    if(msg.type==='social_history'){
      events=msg.events;lastSeq=events.at(-1)?.seq||0;
      for(const e of events)settle(e.requestId,true);
      animationReady=!document.hidden;draw(true);
    }else if(msg.type==='social_event'&&msg.event.seq>lastSeq){
      const e=msg.event;lastSeq=e.seq;events.push(e);events=events.slice(-100);settle(e.requestId,true);
      if(e.senderId===getState()?.players[getState()?.me]?.id){if(e.kind==='chat')chatUntil=e.time-offset+1000;else giftUntil=e.time-offset+3000;}
      else{unread++;badge.textContent=unread+' 条新消息';}
      draw();if(e.kind==='gift'&&Math.abs(Date.now()+offset-e.time)<2500)play(e);
    }
    updateControls();return true;
  }
  document.addEventListener('visibilitychange',()=>{animationReady=false;cancelEffects();if(!document.hidden){markRead();if(isReady())getSocket().send(JSON.stringify({type:'social_sync'}));}});
  setInterval(updateControls,250);
  return {update,receive,connection(value){ready=value;if(!value){animationReady=false;cancelEffects();if(picker.open)picker.close();if(pending.size)feedback('连接中断，正在确认发送结果…');}updateControls();}};
}
