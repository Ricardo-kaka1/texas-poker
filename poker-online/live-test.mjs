import assert from 'node:assert/strict';
const base=process.argv[2]||'https://ricardo-poker-online.1473397438.workers.dev';
const initialBuyIn=Number(process.argv[3]||3000);
let totalChips=initialBuyIn*8;
const code=Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString('hex').toUpperCase();
const clients=[];
async function post(path,body){const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)});const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;}
class Client {
  constructor(name){this.name=name;this.token=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');this.state=null;this.error=null;this.messages=[];}
  async connect(){
    this.state=null;this.ws=new WebSocket(base.replace(/^http/,'ws')+'/api/rooms/'+code+'/socket');
    this.ws.addEventListener('open',()=>this.ws.send(JSON.stringify({type:'auth',token:this.token})));
    this.ws.addEventListener('message',e=>{const m=JSON.parse(e.data);this.messages.push(m);if(m.type==='state')this.state=m;else if(m.type==='error'||m.type==='fatal')this.error=m.error;});
    this.ws.addEventListener('error',e=>{this.error=e.message||'WebSocket failed';});
    await this.wait(s=>!!s);
  }
  async wait(predicate,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){if(this.error)throw Error(this.error);if(predicate(this.state))return this.state;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+this.name+' '+this.state?.phase);}
  async send(type,extra={}){const version=this.state.version;this.ws.send(JSON.stringify({type,version,...extra}));return this.wait(s=>s&&s.version>version);}
}
function privacy(c){
  const s=c.state;
  assert.equal('deck' in s,false);assert.equal('hash' in s,false);
  for(let i=0;i<s.players.length;i++){const p=s.players[i];if(!p)continue;assert.equal('hash' in p,false);if(i!==s.me&&(s.phase!=='done'||p.folded))assert(p.hole.every(x=>x===null),'Other hole cards leaked');}
}
async function sync(){const version=Math.max(...clients.filter(c=>c.ws.readyState===1).map(c=>c.state?.version||0));await Promise.all(clients.filter(c=>c.ws.readyState===1).map(c=>c.wait(s=>s&&s.version>=version)));clients.filter(c=>c.ws.readyState===1).forEach(privacy);}
async function finish(allin=false){const seen=new Set();for(let n=0;n<100;n++){
  await sync();const s=clients[0].state;seen.add(s.phase);if(s.phase==='done'){assert.equal(s.players.filter(Boolean).reduce((v,p)=>v+p.stack,0),totalChips);assert.equal(s.players.filter(Boolean).reduce((v,p)=>v+p.profit,0),0);return [...seen];}
  const actor=clients.find(c=>c.ws.readyState===1&&c.state.me===s.turn);
  if(actor){const l=actor.state.legal;await actor.send('action',allin&&l.canRaise?{action:'raise',amount:l.max}:{action:l.canCheck?'check':'call'});}
  else await clients[0].wait(x=>x.version>s.version);
}throw Error('Hand did not terminate');}
try{
  const health=await fetch(base+'/health');assert.deepEqual(await health.json(),{ok:true,version:'online-v5',maxPlayers:8});
  for(let i=0;i<8;i++){const c=new Client('联机测试 '+(i+1));clients.push(c);const data=await post(i?'/api/rooms/'+code+'/join':'/api/create',{code,name:c.name,token:c.token,...(i===0?{initialBuyIn}:{})});c.id=data.id;await c.connect();}
  // Presence broadcasts do not increment the betting version; wait for delivery separately.
  await Promise.all(clients.map(c=>c.wait(s=>s&&s.players.filter(p=>p?.connected).length===8)));await sync();
  assert(clients.every(c=>c.state.initialBuyIn===initialBuyIn&&c.state.players[c.state.me].stack===initialBuyIn));
  const denied=await fetch(base+'/api/rooms/'+code+'/join',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({name:'第九位测试',token:'a'.repeat(64)})});assert.equal(denied.status,400);assert.match((await denied.json()).error,/房间已满/);
  await clients[0].send('start',{fillAI:false});await sync();
  const first=clients[0],hole=first.state.players[first.state.me].hole;
  const replacement=new Client(first.name);replacement.token=first.token;replacement.id=first.id;await replacement.connect();clients[0]=replacement;
  assert.deepEqual(replacement.state.players[replacement.state.me].hole,hole);
  const streets=await finish();assert(streets.includes('flop')&&streets.includes('turn')&&streets.includes('river'));
  for(let i=0;i<clients.length;i++){await sync();const c=clients[i],profit=c.state.players[c.state.me].profit,amount=100*(i+1);await c.send('rebuy',{amount});totalChips+=amount;assert.equal(c.state.topup.remaining,5000-amount);assert.equal(c.state.players[c.state.me].profit,profit);}
  await sync();await clients[0].send('rebuy',{amount:4900});totalChips+=4900;assert.equal(clients[0].state.topup.remaining,0);assert.equal(clients[0].state.topup.allowed,false);
  const original=clients[0],resumed=new Client(original.name);resumed.token=original.token;resumed.id=original.id;await post('/api/rooms/'+code+'/join',{token:resumed.token});await resumed.connect();clients[0]=resumed;
  assert.equal(resumed.state.topup.remaining,0);await sync();
  await clients[0].send('start',{fillAI:false});const allinStreets=await finish(true);
  assert.equal(clients[0].state.topup.remaining,5000);
  console.log(JSON.stringify({ok:true,players:8,initialBuyIn,totalChips,checks:['HTTPS health','real-time sync','ninth player rejected','private hole cards','mid-hand reconnect','flop/turn/river','partial and capped topups','quota survives reconnect','unequal-stack all-in side pots','chip conservation','cumulative profit'],streets,allinStreets}));
}finally{for(const c of clients)c.ws?.close();}
