import { DurableObject } from 'cloudflare:workers';
import { createHash, timingSafeEqual } from 'node:crypto';
import { MAX_PLAYERS, room, player, start, act, playing, runout, botMove, botInfo, view, note, topup } from './engine.mjs';
import HTML from './index.html';
import MOTION from './table-motion.js';
import TRAINING_UI from './training-ui.js';
import HISTORY_STORE from './history-store.js';
import SOCIAL_UI from './social-ui.js';
import TABLE_CONTROLS from './table-controls.js';
import {reviewRecord,explain,COACH_VERSION,COACH_MODEL} from './coach.mjs';

const tokenHash = token => createHash('sha256').update(token).digest('hex');
function identify(s,token) {
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) return null;
  const hash=Buffer.from(tokenHash(token),'hex');
  return s.players.find(p=>p&&!p.bot&&p.hash&&timingSafeEqual(Buffer.from(p.hash,'hex'),hash))||null;
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function archive(s,p) {
  const previous=s.records.find(r=>r.id===p.id);
  if(previous){previous.profit+=p.profit;previous.hands+=p.hands;}
  else s.records.push({id:p.id,name:p.name,profit:p.profit,hands:p.hands});
}
function rosterChanged(s) {
  s.phase='lobby';s.board=[];s.result=[];
  for(const p of s.players)if(p)Object.assign(p,{hole:[],inHand:false,reveal:false,bet:0,total:0,action:'等待'});
}
async function smallJSON(request) {
  const reader=request.body?.getReader();if(!reader) throw Error('GAME:缺少请求内容');
  const chunks=[];let length=0;
  try {while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>2048){await reader.cancel();throw Error('GAME:请求太大');}chunks.push(value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('GAME:请求格式错误');return v;
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    try {
      if(request.method==='GET'&&(url.pathname==='/'||url.pathname.startsWith('/room/'))) return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
      if(request.method==='GET'&&url.pathname==='/table-motion.js')return new Response(MOTION,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET'&&['/training-ui.js','/history-store.js'].includes(url.pathname))return new Response(url.pathname==='/training-ui.js'?TRAINING_UI:HISTORY_STORE,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET'&&url.pathname==='/social-ui.js')return new Response(SOCIAL_UI,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET'&&url.pathname==='/table-controls.js')return new Response(TABLE_CONTROLS,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(url.pathname==='/health')return reply({ok:true,version:'online-v5',maxPlayers:MAX_PLAYERS});
      const origin=request.headers.get('Origin');
      if(origin&&origin!==url.origin) return reply({error:'请从牌桌网站发起操作'},403);
      const match=url.pathname.match(/^\/api\/rooms\/([A-F0-9]{12})\/(join|socket|reviews|review|explain)$/);
      if(request.method==='POST'&&url.pathname==='/api/create') {
        if(env.ENTRY_LIMIT&&!(await env.ENTRY_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'})).success)return reply({error:'操作太频繁，请一分钟后再试'},429);
        const data=await smallJSON(request);
        if(!/^[A-F0-9]{12}$/.test(data.code)) return reply({error:'房间码格式不正确'},400);
        return reply(await env.ROOMS.getByName(data.code).join(data,true));
      }
      if(match) {
        const stub=env.ROOMS.getByName(match[1]);
        if(['reviews','review','explain'].includes(match[2])&&request.method==='POST'){
          if(env.ENTRY_LIMIT&&!(await env.ENTRY_LIMIT.limit({key:'coach:'+ (request.headers.get('CF-Connecting-IP')||'unknown')})).success)return reply({error:'复盘请求较多，请稍后再试'},429);
          return reply(await stub.trainingRequest(match[2],await smallJSON(request)));
        }
        if(match[2]==='socket'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket')return stub.fetch(request);
        if(match[2]==='join'&&request.method==='POST') {
          if(env.ENTRY_LIMIT&&!(await env.ENTRY_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'})).success)return reply({error:'操作太频繁，请稍后再试'},429);
          return reply(await stub.join({...await smallJSON(request),code:match[1]},false));
        }
      }
      return reply({error:'页面不存在'},404);
    } catch(e) {
      // Only explicit game errors are returned; internal exceptions are not exposed.
      if(e.message?.startsWith('GAME:'))return reply({error:e.message.slice(5)},400);
      if(e instanceof SyntaxError)return reply({error:'请求格式错误'},400);
      console.error(JSON.stringify({event:'request_failed',path:url.pathname,error:e.name}));
      return reply({error:'暂时无法处理，请稍后重试'},500);
    }
  }
};
export class PokerRoom extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL)');
  }
  load() {
    const rows=this.ctx.storage.sql.exec('SELECT value FROM room_state WHERE id=1').toArray();
    if(!rows.length)return null;
    const s=JSON.parse(rows[0].value);
    // Add empty seats without changing the current hand, identities or accounting.
    let upgraded=false;
    if(s.mode!=='training'&&s.players.length<MAX_PLAYERS){while(s.players.length<MAX_PLAYERS)s.players.push(null);upgraded=true;}
    if(s.initialBuyIn===undefined){s.initialBuyIn=1000;upgraded=true;}
    if(upgraded){s.version++;this.save(s);}
    return s;
  }
  save(s) {this.ctx.storage.sql.exec('INSERT INTO room_state (id,value) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',JSON.stringify(s));}
  connected() {return [...new Set(this.ctx.getWebSockets().filter(w=>w.readyState===1).map(w=>w.deserializeAttachment()?.id).filter(Boolean))];}
  broadcast(s) {const connected=this.connected();for(const w of this.ctx.getWebSockets()){const a=w.deserializeAttachment();if(a?.id){try{w.send(JSON.stringify(view(s,a.id,connected)));}catch{try{w.close(1011,'Reconnect');}catch{}}}}}
  socialHistory(ws,s) {
    if(s.mode==='training')return;
    ws.send(JSON.stringify({type:'social_history',code:s.code,events:s.social?.events||[],now:Date.now()}));
  }
  socialSend(ws,s,p,msg) {
    const now=Date.now();
    if(s.mode==='training'||p.bot)throw Error('聊天与互动仅在朋友局开放');
    if(typeof msg.requestId!=='string'||!/^\d{13}:[a-f0-9-]{36}$/.test(msg.requestId))throw Error('消息编号无效，请刷新页面');
    const issued=Number(msg.requestId.split(':')[0]);
    const social=s.social||{seq:0,events:[],senders:{}};
    const sender=social.senders[p.id]||{requests:[]};
    const previous=sender.requests.find(r=>r.id===msg.requestId);
    if(previous){ws.send(JSON.stringify({type:'social_ack',requestId:msg.requestId,seq:previous.seq}));return;}
    // Expired IDs cannot be replayed even after the bounded deduplication window is pruned.
    if(issued<now-60000||issued>now+10000)throw Error('消息已过期，请重新发送');
    const kind=msg.type==='chat_send'?'chat':'gift';
    let payload;
    if(kind==='chat'){
      if(typeof msg.text!=='string')throw Error('请输入聊天内容');
      const text=msg.text.trim();
      if(!text||[...text].length>200||/[\x00-\x08\x0b-\x1f\x7f]/.test(text))throw Error('消息须为 1–200 字，不能包含控制字符');
      payload={text};
    }else{
      if(!['rose','tomato','cappuccino'].includes(msg.gift))throw Error('未知礼物');
      const target=s.players.find(q=>q?.id===msg.targetId);
      if(!target||target.id===p.id)throw Error('请选择其他在座牌手');
      payload={gift:msg.gift,targetId:target.id,targetName:target.name};
    }
    const cooldown=kind==='chat'?1000:3000;
    if(now-(sender[kind]||0)<cooldown)throw Error(kind==='chat'?'请稍等 1 秒再发言':'请稍等 3 秒再送礼');
    const event={seq:social.seq+1,time:now,kind,senderId:p.id,senderName:p.name,requestId:msg.requestId,...payload};
    sender[kind]=now;sender.requests=sender.requests.filter(r=>r.time>=now-120000);
    sender.requests.push({id:msg.requestId,seq:event.seq,time:now});
    social.senders[p.id]=sender;social.seq=event.seq;social.events.push(event);social.events=social.events.slice(-100);
    for(const id of Object.keys(social.senders))if(!s.players.some(q=>q?.id===id))delete social.senders[id];
    s.social=social;s.touched=now;s.expires=now+7*86400000;this.save(s);
    for(const socket of this.ctx.getWebSockets()){
      const id=socket.deserializeAttachment()?.id;
      if(socket.readyState===1&&s.players.some(q=>q?.id===id))try{socket.send(JSON.stringify({type:'social_event',code:s.code,event}));}catch{}
    }
    ws.send(JSON.stringify({type:'social_ack',requestId:msg.requestId,seq:event.seq}));
  }
  async schedule(s) {
    const authTimes=this.ctx.getWebSockets().filter(w=>w.readyState===1).map(w=>w.deserializeAttachment()).filter(a=>!a?.id).map(a=>a?.expires||Date.now()+10000);
    await this.ctx.storage.setAlarm(Math.max(Date.now()+50,Math.min(s.expires,s.deadline||Infinity,...authTimes)));
  }
  async join(data,create) {
    try {
      if(typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token))throw Error('浏览器身份无效，请刷新重试');
      let s=this.load();
      if(s&&s.expires<Date.now())throw Error('房间已过期，请创建新房间');
      if(!s) {
        if(!create)throw Error('房间不存在，请检查邀请链接');s=room(data.code,data.initialBuyIn);
        if(data.mode!==undefined&&!['friends','training'].includes(data.mode))throw Error('房间模式不正确');
        if(data.mode==='training'){
          const n=data.playerCount??6;if(!Number.isInteger(n)||n<4||n>8)throw Error('训练人数请选择 4–8 人');
          s.mode='training';s.players=Array(n).fill(null);s.reviews=[];
        }
      }
      if(!create&&data.initialBuyIn!==undefined)throw Error('初始筹码由房主统一设置，加入时不能更改');
      const returning=identify(s,data.token);
      if(returning)return {code:s.code,id:returning.id};
      if(s.mode==='training'&&s.host)throw Error('训练桌仅限创建者本人使用');
      if(create&&s.host)throw Error('房间码已被使用，请重新创建');
      if(playing(s))throw Error('这手牌正在进行，请等本手结束后加入');
      const name=typeof data.name==='string'?data.name.trim().replace(/[\x00-\x1f\x7f]/g,''):'';
      if(!name||[...name].length>16)throw Error('请输入 1–16 字的昵称');
      if(s.players.some(p=>p&&!p.bot&&p.name===name))throw Error('这个昵称已在房间中，请换一个');
      if(s.records.length>=40)throw Error('本房间加入人数已达上限，请创建新房间');
      let seat=s.players.findIndex(p=>!p);if(seat<0)seat=s.players.findIndex(p=>p?.bot);
      if(seat<0)throw Error('房间已满，最多 '+MAX_PLAYERS+' 位真人');
      if(s.players[seat])archive(s,s.players[seat]);
      const p=player(crypto.randomUUID(),name,false,'balanced',s.initialBuyIn);p.hash=tokenHash(data.token);s.players[seat]=p;
      rosterChanged(s);
      if(!s.host)s.host=p.id;s.version++;s.touched=Date.now();s.expires=s.touched+7*86400000;
      note(s,name+' 加入房间');this.save(s);this.broadcast(s);await this.schedule(s);
      return {code:s.code,id:p.id};
    }catch(e){throw Error('GAME:'+e.message);}
  }
  async fetch(request) {
    const s=this.load();if(!s||s.expires<Date.now())return reply({error:'房间不存在或已过期'},404);
    if(this.ctx.getWebSockets().filter(w=>w.readyState===1).length>=MAX_PLAYERS*3)return reply({error:'连接过多，请关闭多余标签页'},429);
    const pair=new WebSocketPair(),[client,server]=Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({id:null,expires:Date.now()+10000,count:0,window:Date.now()});
    await this.schedule(s);
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,message) {
    let socialMessage=false,requestId;
    try {
      if(typeof message!=='string'||message.length>2048){ws.close(1009,'Message too large');return;}
      const a=ws.deserializeAttachment();if(!a)return;
      if(Date.now()-a.window>10000){a.window=Date.now();a.count=0;}
      a.count++;ws.serializeAttachment(a);if(a.count>40){ws.close(1008,'Too many messages');return;}
      const msg=JSON.parse(message),s=this.load();if(!s||s.expires<Date.now()){ws.close(1008,'Room expired');return;}
      if(!msg||typeof msg!=='object'||Array.isArray(msg))throw Error('消息格式错误');
      socialMessage=['chat_send','gift_send','social_sync'].includes(msg.type);requestId=msg.requestId;
      if(msg.type==='auth') {
        const p=identify(s,msg.token);if(!p){ws.send(JSON.stringify({type:'fatal',error:'座位身份已失效，请重新加入'}));ws.close(1008,'Unauthorized');return;}
        // One live connection per seat. A refresh replaces the old connection.
        for(const other of this.ctx.getWebSockets())if(other!==ws&&other.deserializeAttachment()?.id===p.id){other.serializeAttachment({id:null,expires:Date.now()});other.send(JSON.stringify({type:'replaced',error:'座位已在另一个标签页打开'}));other.close(4001,'Replaced');}
        a.id=p.id;ws.serializeAttachment(a);
        this.broadcast(s);this.socialHistory(ws,s);await this.schedule(s);return;
      }
      if(!a.id)throw Error('请先连接房间');
      const i=s.players.findIndex(p=>p?.id===a.id);if(i<0){ws.close(1008,'Seat removed');return;}
      if(msg.type==='ping'){ws.send(JSON.stringify({type:'pong'}));return;}
      if(msg.type==='social_sync'){this.socialHistory(ws,s);return;}
      if(msg.type==='chat_send'||msg.type==='gift_send'){
        this.socialSend(ws,s,s.players[i],msg);await this.schedule(s);return;
      }
      if(msg.version!==s.version){ws.send(JSON.stringify(view(s,a.id,this.connected())));throw Error('牌桌已更新，请重新操作');}
      const p=s.players[i],connected=this.connected();
      const host=a.id===s.host||!connected.includes(s.host);
      if(msg.type==='start') {if(!host)throw Error('请等待房主开牌');s.host=a.id;start(s,msg.fillAI===true);}
      else if(msg.type==='action')act(s,i,msg.action,msg.amount);
      else if(msg.type==='rebuy') {
        topup(s,i,msg.amount);
      } else if(msg.type==='remove') {
        if(s.mode==='training')throw Error('训练桌不能移除 AI');
        if(!host||playing(s))throw Error('房主只能在两手之间移除空闲座位');
        if(!Number.isInteger(msg.seat)||msg.seat<0||msg.seat>=s.players.length)throw Error('座位编号无效');
        const target=s.players[msg.seat];if(!target||(!target.bot&&connected.includes(target.id)))throw Error('只能移除 AI 或离线牌手');
        archive(s,target);s.players[msg.seat]=null;rosterChanged(s);
      } else if(msg.type==='leave') {
        if(playing(s))throw Error('请在本手结束后离桌；直接关闭页面会自动超时行动');
        archive(s,p);s.players[i]=null;rosterChanged(s);
        if(s.host===p.id)s.host=s.players.find(q=>q&&!q.bot)?.id||null;
      } else throw Error('未知操作');
      s.version++;s.touched=Date.now();s.expires=s.touched+7*86400000;
      this.save(s);
      if(msg.type==='leave'){ws.send(JSON.stringify({type:'left'}));ws.serializeAttachment({id:null,expires:Date.now()});ws.close(1000,'Left');}
      this.broadcast(s);await this.schedule(s);
    }catch(e){try{ws.send(JSON.stringify({type:socialMessage?'social_error':'error',requestId,error:e instanceof SyntaxError?'消息格式错误':e.message}));}catch{}}
  }
  async alarm() {
    const s=this.load();if(!s)return;
    const now=Date.now();
    for(const ws of this.ctx.getWebSockets()){const a=ws.deserializeAttachment();if(!a?.id&&a?.expires<=now){try{ws.close(1008,'Authentication timeout');}catch{}}}
    if(s.expires<=now){for(const ws of this.ctx.getWebSockets())ws.close(1000,'Room expired');await this.ctx.storage.deleteAll();return;}
    if(s.deadline&&s.deadline<=now&&playing(s)) {
      if(s.phase==='runout')runout(s);
      else {
        const p=s.players[s.turn];
        if(p.bot){const move=botMove(botInfo(s,s.turn));act(s,s.turn,move.type,move.amount);}
        else{note(s,p.name+' 操作超时');act(s,s.turn,s.currentBet===p.bet?'check':'fold',undefined,'timeout');}
      }
      s.version++;this.save(s);this.broadcast(s);
    }
    await this.schedule(s);
  }
  async webSocketClose(ws,code,reason) {try{ws.close(code,reason);}catch{}const s=this.load();if(s)this.broadcast(s);}
  async webSocketError(ws) {try{ws.close(1011,'Reconnect');}catch{}const s=this.load();if(s)this.broadcast(s);}
  async trainingRequest(operation,data) {
    const s=this.load(),owner=s&&identify(s,data.token);
    if(!s||s.expires<Date.now()||s.mode!=='training'||!owner||owner.id!==s.host)throw Error('GAME:没有权限访问训练复盘');
    if(operation==='reviews')return {hands:(s.reviews||[]).map(r=>({hand:r.hand,endedAt:r.endedAt,profit:r.outcome.profit})),coachEnabled:this.env.COACH_FREE_VERIFIED==='true'&&!!this.env.AI};
    if(!Number.isInteger(data.hand))throw Error('GAME:手牌编号无效');
    const record=s.reviews?.find(r=>r.hand===data.hand);if(!record)throw Error('GAME:本手尚未结算或复盘已过期');
    if(operation==='review')return reviewRecord(record);
    if(operation!=='explain'||!Number.isInteger(data.decision)||!record.decisions[data.decision])throw Error('GAME:决策编号无效');
    if(this.env.COACH_FREE_VERIFIED!=='true'||!this.env.AI)return {status:'disabled',message:'尚未确认模型零超额费用，AI 讲解保持关闭；规则复盘正常可用。'};
    const key=COACH_VERSION+':'+data.decision;
    record.coaching??={};const cached=record.coaching[key];
    if(cached?.status!=='pending'&&cached)return cached;
    if(this.coachFlight?.key===data.hand+':'+key)return this.coachFlight.promise;
    if(cached)return {status:'fallback',message:'上次讲解未完成，本步保留规则分析，不重复调用。'};
    if(this.coachFlight)return {status:'busy',message:'正在整理上一条讲解，请稍后查看本步。'};
    const day=new Date().toISOString().slice(0,10);if(s.coachDay!==day){s.coachDay=day;s.coachCount=0;}
    if((s.coachCount||0)>=40)return {status:'limited',message:'本训练房今日讲解额度已用完，规则复盘仍可使用。'};
    s.coachCount=(s.coachCount||0)+1;record.coaching[key]={status:'pending'};this.save(s);
    const decision=structuredClone(record.decisions[data.decision]);
    const promise=(async()=>{
      const result=await explain(this.env.AI,decision,this.env.COACH_MODEL||COACH_MODEL);
      // Model I/O may interleave with play. Never write the pre-inference room snapshot.
      const latest=this.load(),r=latest?.reviews?.find(r=>r.hand===data.hand);
      if(r&&latest.expires>Date.now()){r.coaching??={};r.coaching[key]=result;this.save(latest);}
      return result;
    })();
    this.coachFlight={key:data.hand+':'+key,promise};
    try{return await promise;}finally{this.coachFlight=null;}
  }
}
