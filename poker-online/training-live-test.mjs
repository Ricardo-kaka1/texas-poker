import assert from 'node:assert/strict';
const base=process.argv[2]||'https://ricardo-poker-check-20260915.1473397438.workers.dev';
const count=Number(process.argv[3]||4),code=Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString('hex').toUpperCase(),token=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
async function post(path,body){const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
let ws,state,issue;
async function wait(test,ms=120000){const end=Date.now()+ms;while(Date.now()<end){if(issue)throw Error(issue);if(state&&test(state))return state;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout '+state?.phase);}
async function connect(){state=null;const socket=new WebSocket(base.replace(/^http/,'ws')+'/api/rooms/'+code+'/socket');socket.addEventListener('open',()=>socket.send(JSON.stringify({type:'auth',token})));socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(socket!==ws)return;if(m.type==='state')state=m;else if(m.type==='error'||m.type==='fatal')issue=m.error;});ws=socket;await wait(()=>true,15000);}
async function send(type,extra={}){const version=state.version;ws.send(JSON.stringify({type,version,...extra}));return wait(s=>s.version>version,15000);}
try{
 const created=await post('/api/create',{code,token,name:'训练接口测试',mode:'training',playerCount:count,initialBuyIn:2000});assert.equal(created.status,200);await connect();assert.equal(state.players.length,count);
 const denied=await post('/api/rooms/'+code+'/join',{token:'f'.repeat(64),name:'Other'});assert.equal(denied.status,400);
 await send('start');assert.equal(state.players.filter(p=>p?.bot).length,count-1);
 assert.equal((await post('/api/rooms/'+code+'/review',{token,hand:1})).status,400);
 const hand=state.hand;await connect();assert.equal(state.hand,hand);
 for(let n=0;n<200&&state.phase!=='done';n++){
  const version=state.version;if(state.legal)await send('action',{action:state.legal.canRaise?'raise':state.legal.canCheck?'check':'call',amount:state.legal.max});else await wait(s=>s.version>version);
 }
 assert.equal(state.phase,'done');
 const r=await post('/api/rooms/'+code+'/review',{token,hand:1});assert.equal(r.status,200);assert(r.data.decisions.length>0);
 assert(r.data.decisions.every(d=>d.before.players.every(p=>!p||!('hole' in p))));assert(!JSON.stringify(r.data).includes('hash'));
 const coaching=await post('/api/rooms/'+code+'/explain',{token,hand:1,decision:0});assert.equal(coaching.status,200);assert.equal(coaching.data.status,'disabled');
 const historicalProfit=state.players[state.me].profit;await send('rebuy',{amount:1000});assert.equal(state.players[state.me].profit,historicalProfit);
 await connect();assert.equal(state.topup.remaining,4000);
 console.log(JSON.stringify({ok:true,players:count,decisions:r.data.decisions.length,actions:r.data.actions.length,checks:['private training','fixed seats','reconnect','completed-only reviews','information isolation','free-only gate','topup accounting']}));
}finally{ws?.close();}
