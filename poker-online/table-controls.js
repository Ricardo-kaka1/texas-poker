// Presentation helpers use only the authenticated player's public snapshot.
export function betPreview(state, value) {
  const legal = state?.legal, player = state?.players[state.me];
  if (!legal || !player || !legal.canRaise) return null;
  const total = Number(value), valid = String(value).trim() !== '' && Number.isSafeInteger(total)
    && total <= legal.max && (total >= legal.min || total === legal.max);
  return {valid, total, paid: valid ? total - player.bet : null,
    remaining: valid ? player.stack - (total - player.bet) : null,
    min: Math.min(legal.min, legal.max), max: legal.max, allIn: total === legal.max};
}

export function potRaiseTotal(state, fraction) {
  const legal = state?.legal, player = state?.players[state.me];
  if (!legal?.canRaise || !player || !Number.isFinite(fraction) || fraction <= 0) return null;
  // Raise by a fraction of the pot AFTER calling, expressed as this street's total.
  return Math.min(legal.max, Math.max(legal.min,
    Math.round(player.bet + legal.toCall + (state.pot + legal.toCall) * fraction)));
}

export function createTurnTracker() {
  let lastKey = null;
  return (state, {silent = false, hidden = false, now = Date.now()} = {}) => {
    if (!state?.legal || state.turn !== state.me || !state.deadline) return false;
    const key = [state.code, state.hand, state.phase, state.me, state.deadline].join(':');
    if (key === lastKey) return false;
    lastKey = key;
    // Hydration, reconnect and background events are consumed, never replayed.
    return !silent && !hidden && state.deadline > now;
  };
}

export function createTurnReminder({button, report = () => {},
  storage = () => globalThis.localStorage,
  makeAudio = () => {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) throw Error('浏览器不支持声音提醒，仍会显示轮到你和倒计时。');
    return new Audio();
  }, gestures = globalThis.document} = {}) {
  const track = createTurnTracker();
  let enabled = false, audio = null, generation = 0;
  try { enabled = storage().getItem('poker-turn-sound') === 'on'; } catch {}
  function paint() {
    button.textContent = '声音提醒 · ' + (enabled ? '开' : '关');
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? '轮到你时响一声；重新打开页面后需先点一下页面' : '开启后先试听一声，仅在轮到你时提醒';
  }
  function persist() {
    try { storage().setItem('poker-turn-sound', enabled ? 'on' : 'off'); }
    catch { report('声音偏好无法保存，本次设置仍有效。'); }
  }
  async function unlock() {
    audio ||= makeAudio();
    if (audio.state !== 'running') await audio.resume();
  }
  function chime() {
    if (!enabled || audio?.state !== 'running') return false;
    const tone = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime;
    tone.type = 'sine'; tone.frequency.setValueAtTime(660, at);
    tone.frequency.setValueAtTime(880, at + .12);
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.06, at + .015);
    gain.gain.linearRampToValueAtTime(0, at + .28);
    tone.connect(gain); gain.connect(audio.destination);
    tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    tone.start(at); tone.stop(at + .3); return true;
  }
  button.onclick = async () => {
    enabled = !enabled; const current = ++generation;
    paint(); persist(); if (!enabled) return;
    try {
      await unlock();
      if (current === generation && enabled && !chime()) report('声音暂未就绪，请再次点击声音开关。');
    } catch (error) {
      if (current !== generation) return;
      enabled = false; paint(); persist(); report(error.message || '声音暂不可用，视觉提醒仍有效。');
    }
  };
  const activate = () => { if (enabled && audio?.state !== 'running') unlock().catch(() => {}); };
  gestures?.addEventListener('pointerdown', activate);
  gestures?.addEventListener('keydown', activate);
  paint();
  return {
    update(state, options) {
      if (!track(state, options)) return false;
      try { return chime(); } catch { return false; }
    },
  };
}

// Display-only rotation: server seat indices and clockwise order never change.
export function tableSeatLayout(capacity, me) {
  const anchor=Number.isInteger(me)&&me>=0&&me<capacity?me:0;
  return Array.from({length:capacity},(_,offset)=>{
    const angle=offset*2*Math.PI/capacity,sin=Math.sin(angle),cos=Math.cos(angle);
    const pct=n=>n.toFixed(3)+'%',px=n=>n.toFixed(1)+'px';
    return {seat:(anchor+offset)%capacity,
      'seat-x':pct(50-40*sin),'seat-y':pct(50+37*cos),
      'mobile-x':pct(50-39*sin),'mobile-y':pct(50+39*cos),
      'bet-x':px(90*sin),'bet-y':px(-92*cos),
      'mobile-bet-x':px(48*sin),'mobile-bet-y':px(Math.abs(cos)<0.1?-63:-69*cos)};
  });
}
