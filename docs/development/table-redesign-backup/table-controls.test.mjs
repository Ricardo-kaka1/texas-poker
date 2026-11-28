import test from 'node:test';
import assert from 'node:assert/strict';
import {betPreview, potRaiseTotal, createTurnTracker, createTurnReminder} from './table-controls.js';

const state = (extra = {}) => ({code:'ABC',hand:1,phase:'preflop',me:0,turn:0,deadline:10000,
  pot:200,players:[{bet:20,stack:980}],legal:{toCall:80,min:180,max:1000,canRaise:true},...extra});

test('bet preview distinguishes street total, additional payment and remaining stack', () => {
  const p = betPreview(state(), '500');
  assert.deepEqual(p,{valid:true,total:500,paid:480,remaining:500,min:180,max:1000,allIn:false});
  assert.equal(betPreview(state(),1000).remaining,0);
  for(const invalid of ['', ' ', '179', '1001', '200.5', 'NaN', '-1']) assert.equal(betPreview(state(),invalid).valid,false);
  assert.equal(betPreview(state({legal:null}),500),null);
});

test('short all-in is allowed below minimum raise; unavailable raising stays unavailable', () => {
  const short=state({players:[{bet:20,stack:100}],legal:{toCall:80,min:180,max:120,canRaise:true}});
  assert.deepEqual(betPreview(short,120),{valid:true,total:120,paid:100,remaining:0,min:120,max:120,allIn:true});
  assert.equal(betPreview(short,119).valid,false);
  assert.equal(betPreview(state({legal:{canRaise:false}}),1000),null);
});

test('pot presets include the pending call, clamp to legal bounds and preserve chip totals', () => {
  assert.equal(potRaiseTotal(state(),.5),240); // 20 + 80 + (200 + 80) / 2
  assert.equal(potRaiseTotal(state(),1),380);
  assert.equal(potRaiseTotal(state(),.01),180);
  assert.equal(potRaiseTotal(state(),100),1000);
  assert.equal(potRaiseTotal(state({legal:null}),.5),null);
  const short=state({players:[{bet:20,stack:100}],legal:{toCall:80,min:180,max:120,canRaise:true}});
  assert.equal(potRaiseTotal(short,.5),120);
});

test('turn reminders deduplicate presence broadcasts and consume reconnect, hidden and expired turns', () => {
  const track=createTurnTracker(),options={now:100};
  assert.equal(track(state(),{...options,silent:true}),false);
  assert.equal(track(state({version:2}),options),false);
  assert.equal(track(state({deadline:20000}),options),true);
  assert.equal(track(state({deadline:20000,version:3}),options),false);
  assert.equal(track(state({deadline:30000}),{...options,hidden:true}),false);
  assert.equal(track(state({deadline:30000}),options),false);
  assert.equal(track(state({deadline:50}),options),false);
  assert.equal(track(state({phase:'flop',deadline:40000}),options),true);
  assert.equal(track(state({turn:1}),options),false);
  assert.equal(track(state({code:'OTHER',deadline:40000}),options),true);
});

function soundFixture(saved=null, brokenStorage=false, unsupported=false) {
  const values=new Map(saved?[['poker-turn-sound',saved]]:[]),events={},errors=[],played=[];
  const button={setAttribute(k,v){this[k]=v;}}, audio={state:'suspended',currentTime:0,destination:{},
    async resume(){this.state='running';},
    createOscillator(){return{frequency:{setValueAtTime(){}},connect(){},disconnect(){},start(){played.push(true);},stop(){this.onended();}};},
    createGain(){return{gain:{setValueAtTime(){},linearRampToValueAtTime(){}},connect(){},disconnect(){}};}};
  const reminder=createTurnReminder({button,report:m=>errors.push(m),
    storage:()=>{if(brokenStorage)throw Error('blocked');return{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};},
    makeAudio:()=>{if(unsupported)throw Error('unsupported');return audio;},
    gestures:{addEventListener(k,fn){events[k]=fn;}}});
  return{button,reminder,errors,played,audio,events,values};
}

test('sound is opt-in, previews on enable, alerts once per turn and respects mute', async () => {
  const t=soundFixture();
  assert.equal(t.button['aria-pressed'],'false');
  t.reminder.update(state(),{now:100});assert.equal(t.played.length,0);
  await t.button.onclick();assert.equal(t.played.length,1);assert.equal(t.values.get('poker-turn-sound'),'on');
  t.reminder.update(state({deadline:20000}),{now:100});assert.equal(t.played.length,2);
  t.reminder.update(state({deadline:20000}),{now:100});assert.equal(t.played.length,2);
  await t.button.onclick();t.reminder.update(state({deadline:30000}),{now:100});assert.equal(t.played.length,2);
  assert.equal(t.values.get('poker-turn-sound'),'off');
});

test('saved preference waits for a gesture, and unavailable audio or storage does not break controls', async () => {
  const restored=soundFixture('on');
  assert.equal(restored.button['aria-pressed'],'true');
  restored.reminder.update(state(),{now:100});assert.equal(restored.played.length,0);
  restored.events.pointerdown();await Promise.resolve();
  restored.reminder.update(state({deadline:20000}),{now:100});assert.equal(restored.played.length,1);
  const blocked=soundFixture(null,true);await blocked.button.onclick();assert.equal(blocked.played.length,1);assert.equal(blocked.errors.length,1);
  const unsupported=soundFixture(null,false,true);await unsupported.button.onclick();assert.equal(unsupported.button['aria-pressed'],'false');assert.equal(unsupported.errors.length,1);
});
