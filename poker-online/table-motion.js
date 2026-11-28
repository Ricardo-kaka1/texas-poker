// Describe only observed public changes. No hidden cards or client-side game rules.
export function describeTransition(before,after) {
  if(!before||before.code!==after.code||after.version<=before.version)return null;
  const fx={deal:[],board:[],reveal:[],folds:[],bets:[],collect:[],wins:[],turn:-1};
  const n=after.players.length,newHand=after.hand!==before.hand;
  if(newHand&&after.phase==='preflop'){
    for(let round=0;round<2;round++)for(let k=1;k<=n;k++){
      const seat=(after.button+k+n)%n;
      if(after.players[seat]?.inHand)fx.deal.push({seat,card:round});
    }
  }else if(!newHand){
    const advancing=after.board.length>before.board.length;
    const ending=after.phase==='done'&&before.phase!=='done';
    for(let i=0;i<n;i++){
      const a=before.players[i],b=after.players[i];if(!a||!b||a.id!==b.id)continue;
      if(!a.folded&&b.folded)fx.folds.push(i);
      const added=Math.max(0,(b.total||0)-(a.total||0));
      if(added)fx.bets.push({seat:i,amount:added});
      if(advancing||ending){const amount=(a.bet||0)+added;if(amount)fx.collect.push({seat:i,amount});}
      b.hole.forEach((c,j)=>{if(c!==null&&a.hole[j]===null)fx.reveal.push({seat:i,card:j});});
    }
    for(let i=before.board.length;i<after.board.length;i++)fx.board.push(i);
    if(ending){const sums=new Map();for(const r of after.result)sums.set(r.seat,(sums.get(r.seat)||0)+r.amount);fx.wins=[...sums].map(([seat,amount])=>({seat,amount}));}
  }
  if(after.turn>=0&&(newHand||after.turn!==before.turn))fx.turn=after.turn;
  return fx;
}

export function createTableMotion({root,board,pot,deck,getSeat}) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),cleanups=new Set();
  let frame=0;
  function cancel(){for(const cleanup of [...cleanups])cleanup();cleanups.clear();}
  function animate(el,keyframes,options={},temporary=false){
    if(!el||!el.animate)return;
    const animation=el.animate(keyframes,{duration:350,easing:'cubic-bezier(.22,.65,.25,1)',...options});
    const cleanup=()=>{animation.cancel();if(temporary)el.remove();cleanups.delete(cleanup);};
    cleanups.add(cleanup);animation.finished.then(cleanup,()=>{if(temporary)el.remove();cleanups.delete(cleanup);});
  }
  function center(el){if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};}
  function fly(from,to,amount,delay=0){
    const a=center(from),b=center(to),r=root.getBoundingClientRect();if(!a||!b||!amount)return;
    const chip=document.createElement('span');chip.className='flying-chip';chip.textContent=String(amount);chip.setAttribute('aria-hidden','true');
    chip.style.left=(a.x-r.left)+'px';chip.style.top=(a.y-r.top)+'px';root.append(chip);
    animate(chip,[{transform:'translate(-50%,-50%) scale(.65)',opacity:0},{transform:'translate(-50%,-50%) scale(1)',opacity:1,offset:.18},{transform:`translate(calc(-50% + ${b.x-a.x}px),calc(-50% + ${b.y-a.y}px)) scale(.8)`,opacity:0}],{duration:340,delay,fill:'backwards'},true);
  }
  function flip(el,delay=0){
    if(!el)return;
    // Face-down cover exists only during the first half of the turn.
    const cover=document.createElement('span');cover.className='flip-cover';cover.textContent='♠';cover.setAttribute('aria-hidden','true');el.append(cover);
    animate(cover,[{opacity:1},{opacity:1,offset:.49},{opacity:0,offset:.5},{opacity:0}],{duration:420,delay,fill:'backwards'},true);
    animate(el,[{transform:'perspective(450px) rotateY(0deg)'},{transform:'perspective(450px) rotateY(90deg)',offset:.49},{transform:'perspective(450px) rotateY(-90deg)',offset:.5},{transform:'perspective(450px) rotateY(0deg)'}],{duration:420,delay,fill:'backwards'});
  }
  function numbers(changes){
    if(!changes.length)return;
    const begin=performance.now();
    const cleanup=()=>{cancelAnimationFrame(frame);for(const c of changes)c.el.textContent=String(c.to);cleanups.delete(cleanup);};cleanups.add(cleanup);
    function tick(now){const t=Math.min(1,(now-begin)/360),ease=1-(1-t)**3;for(const c of changes)c.el.textContent=String(Math.round(c.from+(c.to-c.from)*ease));if(t<1)frame=requestAnimationFrame(tick);else cleanup();}
    frame=requestAnimationFrame(tick);
  }
  function run(before,after,enabled=true){
    const fx=describeTransition(before,after);if(!fx)return;
    cancel();if(!enabled||reduced.matches||document.hidden)return;
    const changes=[];
    after.players.forEach((p,i)=>{const old=before.players[i],el=getSeat(i)?.chips;if(p&&old?.id===p.id&&el&&old.stack!==p.stack)changes.push({el,from:old.stack,to:p.stack});});
    const oldPot=before.phase==='done'?0:before.pot,newPot=after.phase==='done'?0:after.pot;
    if(oldPot!==newPot)changes.push({el:pot,from:oldPot,to:newPot});numbers(changes);
    fx.deal.forEach(({seat,card},i)=>{
      const el=getSeat(seat)?.cards.children[card],a=center(deck),b=center(el);if(!el||!a||!b)return;
      animate(el,[{transform:`translate(${a.x-b.x}px,${a.y-b.y}px) rotate(-14deg) scale(.65)`,opacity:0},{transform:'translate(0,0) rotate(0deg) scale(1)',opacity:1}],{duration:270,delay:i*38,fill:'backwards'});
    });
    fx.board.forEach((i,j)=>flip(board.children[i],j*65));
    fx.reveal.forEach(({seat,card})=>flip(getSeat(seat)?.cards.children[card]));
    fx.folds.forEach(i=>animate(getSeat(i)?.cards,[{opacity:1,transform:'translateY(0)'},{opacity:.4,transform:'translateY(5px)'}]));
    fx.bets.forEach(({seat,amount})=>fly(getSeat(seat)?.chips,getSeat(seat)?.bet,amount));
    const collectDelay=fx.bets.length?180:0;
    fx.collect.forEach(({seat,amount})=>fly(getSeat(seat)?.bet,pot,amount,collectDelay));
    const winDelay=fx.collect.length?collectDelay+250:0;
    fx.wins.forEach(({seat,amount},i)=>{fly(pot,getSeat(seat)?.chips,amount,winDelay+i*35);animate(getSeat(seat)?.box,[{boxShadow:'0 0 0 0 #ecd19a00'},{boxShadow:'0 0 20px 3px #ecd19a88',offset:.5},{boxShadow:'0 0 0 0 #ecd19a00'}],{duration:500,delay:winDelay});});
    if(fx.turn>=0)animate(getSeat(fx.turn)?.box,[{boxShadow:'0 0 0 2px #ecd19a22'},{boxShadow:'0 0 18px 3px #ecd19a66',offset:.5},{boxShadow:'0 0 0 2px #ecd19a44'}],{duration:450});
  }
  reduced.addEventListener('change',()=>{if(reduced.matches)cancel();});
  return {run,cancel};
}
