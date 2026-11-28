import test from 'node:test';
import assert from 'node:assert/strict';
import {createSocialUI} from './social-ui.js';

test('social UI separates history/live effects, caps animations, preserves IME, escapes text and recovers disconnects',()=>{
 const saved=new Map(),all=[],listeners={},timers=[],sent=[],media=[];
 function replace(key,value){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.style={};this.attrs={};this.className='';this.textContent='';this.value='';this.scrollTop=0;this.scrollHeight=0;this.clientHeight=0;this.classList={add:c=>this.className+=' '+c};all.push(this);}
  append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;}}
  before(){}
  remove(){this.removed=true;if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  replaceChildren(...n){this.children=[];this.append(...n);}
  setAttribute(k,v){this.attrs[k]=v;}
  getBoundingClientRect(){return{left:10,top:10,width:100,height:100};}
  showModal(){this.open=true;}
  close(){this.open=false;}
  animate(){return{finished:new Promise(()=>{}),cancel(){}};}
 }
 try{
  const doc={head:new Node('head'),body:new Node('body'),hidden:false,createElement:t=>new Node(t),createElementNS:(n,t)=>new Node(t),createTextNode:text=>Object.assign(new Node('#text'),{textContent:text}),querySelector:()=>new Node('lower'),addEventListener:(type,fn)=>listeners[type]=fn};
  replace('document',doc);replace('matchMedia',query=>{const m={matches:false,addEventListener(type,fn){m.changed=fn;}};media.push(m);return m;});
  replace('localStorage',{getItem:()=>null,setItem(){}});replace('setInterval',()=>0);replace('setTimeout',fn=>(timers.push(fn),timers.length));replace('clearTimeout',()=>{});
  const root=new Node('root'),seats=Array.from({length:4},()=>({label:new Node('label'),body:new Node('body')}));
  let state={code:'TEST',now:Date.now(),mode:'friends',me:0,players:[{id:'me',name:'我'},{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}]};
  const ws={readyState:1,send:m=>sent.push(JSON.parse(m))};
  const ui=createSocialUI({getState:()=>state,getSocket:()=>ws,getSeat:i=>seats[i],root});ui.update(state);ui.connection(true);
  const message=(seq,gift='rose')=>({seq,kind:'gift',gift,time:Date.now(),senderId:'a',senderName:'A',targetId:'me',targetName:'我',requestId:'history-'+seq});
  ui.receive({type:'social_history',code:'TEST',events:[message(1)],now:Date.now()});assert.equal(root.children.length,0);
  for(let seq=2;seq<=5;seq++)ui.receive({type:'social_event',code:'TEST',event:message(seq)});
  assert.equal(root.children.length,3,'max three simultaneous effects');
  ui.receive({type:'social_event',code:'TEST',event:message(5)});assert.equal(root.children.length,3,'duplicate ignored');
  ui.update({...state,now:Date.now()});assert.equal(root.children.length,3,'ordinary table updates preserve gifts');
  state={...state,players:[state.players[0],null,state.players[2],state.players[3]]};ui.update(state);assert.equal(root.children.length,0,'departure cancels effects');
  state.players[1]={id:'a',name:'A'};ui.update(state);media[1].matches=true;
  ui.receive({type:'social_event',code:'TEST',event:message(6)});assert.equal(root.children.length,0,'reduced motion');media[1].matches=false;
  doc.hidden=true;ui.receive({type:'social_event',code:'TEST',event:message(7)});assert.equal(root.children.length,0,'hidden page');doc.hidden=false;listeners.visibilitychange();assert.equal(sent.at(-1).type,'social_sync');
  const disable=all.find(n=>n.tag==='input'&&n.type==='checkbox');disable.checked=true;disable.onchange();ui.receive({type:'social_event',code:'TEST',event:message(8)});assert.equal(root.children.length,0,'local disable');
  const form=all.find(n=>n.tag==='form'),input=all.find(n=>n.tag==='textarea');input.value='你好 <img onerror=alert(1)> 🌹';let submitted=0;form.requestSubmit=()=>submitted++;
  input.onkeydown({key:'Enter',isComposing:true,preventDefault(){}});assert.equal(submitted,0);input.onkeydown({key:'Enter',isComposing:false,preventDefault(){}});assert.equal(submitted,1);
  form.onsubmit({preventDefault(){}});const request=sent.at(-1);assert.equal(request.type,'chat_send');assert.equal('version' in request,false);
  ui.receive({type:'social_event',code:'TEST',event:{seq:9,kind:'chat',time:Date.now(),senderId:'me',senderName:'我',requestId:request.requestId,text:input.value}});
  assert.equal(input.value,'');assert(all.some(n=>n.tag==='#text'&&n.textContent.includes('<img')));assert(!all.some(n=>n.tag==='img'));
  ui.connection(false);assert.equal(input.disabled,true);assert.equal(root.children.length,0);
  ui.connection(true);assert.equal(input.disabled,false);ui.update({...state,mode:'training'});assert.equal(all.find(n=>n.tag==='details').hidden,true);
 }finally{for(const[key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});
