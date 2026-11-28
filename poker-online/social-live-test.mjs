import assert from 'node:assert/strict';
const base=process.argv[2];if(!base)throw Error('Provide test or production URL');
const clients=[],code=crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(predicate){for(let i=0;i<500;i++){if(predicate())return;await pause(30);}throw Error('Timed out');}
async function post(path,body){const r=await fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;}
async function connect(c){
 c.messages=[];c.ws=new WebSocket(base.replace(/^http/,'ws')+'/api/rooms/'+c.code+'/socket');
 c.ws.onopen=()=>c.ws.send(JSON.stringify({type:'auth',token:c.token}));c.ws.onmessage=e=>{const m=JSON.parse(e.data);c.messages.push(m);if(m.type==='state')c.state=m;};
 await wait(()=>c.state&&c.ws.readyState===1);if(c.mode!=='training')await wait(()=>c.messages.some(m=>m.type==='social_history'));return c;
}
async function add(i,roomCode=code,mode='friends'){
 const c={name:'聊天验收 '+i,token:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),code:roomCode,mode};
 const response=await post(i===1?'/api/create':'/api/rooms/'+roomCode+'/join',{code:roomCode,name:c.name,token:c.token,mode});c.id=response.id;clients.push(c);return connect(c);
}
async function social(c,type,extra={}){
 const requestId=Date.now()+':'+crypto.randomUUID(),msg={type,requestId,...extra};c.ws.send(JSON.stringify(msg));
 await wait(()=>c.messages.some(m=>['social_ack','social_error'].includes(m.type)&&m.requestId===requestId));return {msg,response:c.messages.find(m=>['social_ack','social_error'].includes(m.type)&&m.requestId===requestId)};
}
try{
 const peers=[];for(let i=1;i<=8;i++)peers.push(await add(i));
 await wait(()=>peers.every(c=>c.state.players.filter(p=>p?.connected).length===8));
 const isolated=await add(1,crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase());
 const a=peers[0],v=a.state.version;
 for(const text of ['你好 🌹','<img src=x onerror=alert(1)>']){
  const result=await social(a,'chat_send',{text,senderId:peers[1].id,version:-1});assert.equal(result.response.type,'social_ack');
  await wait(()=>peers.every(c=>c.messages.some(m=>m.type==='social_event'&&m.event.requestId===result.msg.requestId)));
  assert(peers.every(c=>c.messages.find(m=>m.type==='social_event'&&m.event.requestId===result.msg.requestId).event.senderId===a.id));
  a.ws.send(JSON.stringify(result.msg));await pause(150);assert.equal(a.messages.filter(m=>m.type==='social_event'&&m.event.requestId===result.msg.requestId).length,1);
  await pause(1000);
 }
 assert.equal(a.state.version,v);assert.equal(isolated.messages.filter(m=>m.type==='social_event').length,0);
 for(const gift of ['rose','tomato','cappuccino']){const r=await social(a,'gift_send',{targetId:peers[7].id,gift});assert.equal(r.response.type,'social_ack');await wait(()=>peers.every(c=>c.messages.some(m=>m.type==='social_event'&&m.event.requestId===r.msg.requestId)));if(gift!=='cappuccino')await pause(3050);}
 const old=a.ws;a.state=null;await connect(a);old.close();assert.equal(a.messages.find(m=>m.type==='social_history').events.length,5);
 const cooling=await social(a,'gift_send',{targetId:peers[1].id,gift:'rose'});assert.equal(cooling.response.type,'social_error');
 const invalid=await social(a,'chat_send',{text:'x'.repeat(201)});assert.equal(invalid.response.type,'social_error');
 a.ws.send(JSON.stringify({type:'start',version:a.state.version,fillAI:false}));await wait(()=>a.state.phase==='preflop');
 const version=a.state.version,deadline=a.state.deadline,actor=peers.find(c=>c.state.me===a.state.turn);
 const r=await social(peers[1],'chat_send',{text:'下注时聊天'});assert.equal(r.response.type,'social_ack');assert.equal(a.state.deadline,deadline);
 actor.ws.send(JSON.stringify({type:'action',version,action:'call'}));await wait(()=>a.state.version>version);
 const train=await add(1,crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase(),'training');const denied=await social(train,'chat_send',{text:'no'});assert.equal(denied.response.type,'social_error');
 console.log(JSON.stringify({ok:true,checks:['8 independent clients','same room only','server identity','deduplication','three gifts','reconnect history and cooldown','length validation','chat during betting','training rejected']}));
}finally{for(const c of clients)c.ws?.close();}
