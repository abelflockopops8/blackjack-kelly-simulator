'Imported web design'

const $ = id => document.getElementById(id);
let state = null, busy = false, skip = false, warnings = {bet:true, action:true};
let pending = null, tab = 'bankroll', botRunning = false;
const money = x => Number(x).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct = x => (100*x).toFixed(2)+'%';
const signed = x => (x>=0?'+':'')+money(x);
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
function screen(id){for(const name of ['setup','play','results']) $(name).hidden=name!==id;}
function status(s){$('status').textContent=s;}
async function api(path,data={}){
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const answer=await r.json();
    if(!r.ok) throw Error(answer.error||'Server error');
    state=answer;
    return answer;
}
async function execute(fn){
    if(busy)return;
    busy=true;
    document.querySelectorAll('#controls button,#end,#config button').forEach(b=>b.disabled=true);
    try{await fn();}catch(e){status(e.message);}
    finally{busy=false;document.querySelectorAll('#config button').forEach(b=>b.disabled=false);if(state&&!$('play').hidden) render();}
}
$('config').addEventListener('submit',e=>{
    e.preventDefault();
    const data=new FormData(e.target), config=Object.fromEntries(data);
    config.stats=data.getAll('stats');
    execute(async()=>{
        status('ESTIMATING OUTCOMES…');
        await api('/start',config);
        warnings={bet:true,action:true};skip=config.speed==='instant';tab='bankroll';
        screen('play');render();
        if(config.mode==='bot')await runBot();
    });
});
function cards(hand,offset=0){
    return hand.map((c,i)=>{
        const suit=['♠','♥','♣','♦'][(i+offset)%4];
        const rank=({1:'A',11:'J',12:'Q',13:'K'})[c]||c;
        return `<div class="card ${['♥','♦'].includes(suit)?'redcard':''}"><span>${rank}</span><span class="suit">${suit}</span></div>`;
    }).join('');
}
function table(){
    const g=state.game;
    if(!g)return `<div class="seat"><div class="seat-title">DEALER</div><div class="cards"><div class="card back">♠</div></div></div><div class="table-center">EUROPEAN BLACKJACK / 3:2</div><div class="seat"><div class="seat-title">${state.config.mode==='manual'?'PLAYER':'BOT'}</div><div class="cards"><div class="card back">♠</div><div class="card back">♠</div></div></div><div class="table-status">Awaiting first deal</div>`;
    const player=g.hands.map((h,i)=>`<div class="hand ${!g.done&&i===g.index?'active':''}"><div class="cards">${cards(h,i+1)}</div><div class="hand-label">${g.hands.length>1?'HAND '+(i+1)+' · ':''}${g.totals[i]} · ${money(g.bet*g.stakes[i])}</div></div>`).join('');
    const result=g.result===null?'Player decision':g.result>0?'WIN':g.result<0?'LOSS':'PUSH';
    return `<div class="seat"><div class="seat-title">DEALER · ${g.dealer_total}${!g.done?' UP CARD':''}</div><div class="cards">${cards(g.dealer)}${g.done?'':'<div class="card back" title="Not yet drawn">♠</div>'}</div></div><div class="table-center"><span>BLACKJACK PAYS 3:2</span><div class="chip">${money(g.bet)}</div><span>NO HOLE CARD</span></div><div class="seat"><div class="seat-title">${state.config.mode==='manual'?'PLAYER':'BOT'}</div><div class="hands">${player}</div></div><div class="table-status">${result}${g.done?' · '+signed(g.bet*g.result)+' credits':''}</div>`;
}
// Chip stacks are decorative; the numerical ledger is authoritative.
function chipStack(amount){
    const denominations=[1000,100,25,5,1];
    let left=Math.floor(Math.max(0,amount)), html='';
    for(const d of denominations){
        const n=Math.floor(left/d);left-=n*d;
        if(!n)continue;
        html+=`<div class="chip-column"><div class="chip-pile">${Array.from({length:Math.min(n,6)},(_,i)=>`<span class="disc d${d}" style="--i:${i}">${d}</span>`).join('')}</div><small>${n} × ${d}</small></div>`;
    }
    return html||'<span class="report-note">No whole-credit chips</span>';
}
function renderLedger(){
    const {game:g,advice:p,config:c}=state;
    const active=g&&!g.done;
    const committed=active?g.bet*g.stakes.reduce((a,b)=>a+b,0):0;
    const free=Math.max(0,state.bank-committed);
    const recent=state.recent||[], last=recent.at(-1);
    const row=(label,v,cls='')=>`<div class="ledger-row"><span>${label}</span><b class="${cls}">${v}</b></div>`;
    $('ledger').innerHTML=`<div class="eyebrow">PLAYER / CAPITAL</div><div class="ledger-value">${money(free)}</div><div class="report-note">Available virtual credits</div><div class="chip-rack">${chipStack(free)}</div>${row('Starting capital',money(c.bankroll))}${row('Total bankroll',money(state.bank))}${row('Committed',money(committed))}${row('Session P/L',signed(state.bank-c.bankroll))}${row('Last round',last?signed(last.profit):'—')}<div class="ledger-foot">Stakes are reserved until settlement.</div>`;
    const stake=active?committed:g?g.bet*g.stakes.reduce((a,b)=>a+b,0):0;
    $('kelly-ledger').innerHTML=`<div class="eyebrow red">KELLY / EXPOSURE</div><div class="ledger-value red">${money(p.bet)}</div><div class="report-note">${active?'Initial suggested stake':'Next suggested stake'}</div>${row('Estimated edge',pct(p.edge))}${row('Kelly fraction',pct(p.full*c.fraction))}<div class="ledger-divider"></div><div class="eyebrow">${active?'ON THE TABLE':'LAST ROUND STAKE'}</div><div class="ledger-value">${money(stake)}</div><div class="chip-rack">${chipStack(stake)}</div>${row('Initial stakes played',money(state.total_stakes||0))}<div class="ledger-foot">${last?'Previous suggestion: '+money(last.recommended):'No settled rounds yet'}</div>`;
}
function render(){
    const {game:g,advice:p,config:c}=state;
    if(state.complete){showResults();return;}
    $('bank').textContent=money(state.bank);
    $('round').textContent=`${Math.min(state.rounds+1,c.rounds)} / ${c.rounds}`;
    $('progress').style.width=(100*state.rounds/c.rounds)+'%';
    $('table').innerHTML=table();
    renderLedger();
    $('events').textContent=g&&g.events.length?g.events.join('  /  '):'Dealer draws second card after player decisions.';
    const active=g&&!g.done;
    $('end').disabled=active||c.mode==='bot'||busy;
    if(c.mode==='bot'){
        $('controls').innerHTML=`<div class="tip"><small>BOT / BASIC STRATEGY</small><strong>${skip?'Instant calculation':active?g.hint.toUpperCase():'Next round'}</strong><p>${state.rounds} of ${c.rounds} rounds completed</p></div><div class="actions"><button class="quiet" id="skip" ${skip?'disabled':''}>Skip animation →</button></div>`;
        $('skip').onclick=()=>{skip=true;status('INSTANT SIMULATION');render();};
        status(skip?'INSTANT SIMULATION':'BOT RUNNING');return;
    }
    if(active){
        $('controls').innerHTML=`<div class="tip"><small>BASIC STRATEGY SUGGESTION</small><strong>${g.hint.toUpperCase()}</strong><p>Hand ${g.index+1} · total ${g.totals[g.index]}</p></div><div class="actions">${['hit','stand','double','split'].map(a=>`<button class="action ${a===g.hint?'suggested':''}" data-action="${a}" ${busy||!g.legal.includes(a)?'disabled':''}>${a[0].toUpperCase()+a.slice(1)}</button>`).join('')}</div>`;
        document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>chooseAction(b.dataset.action));
        status('YOUR DECISION');
    }else{
        const cap=Math.floor(state.bank/8*100+1e-8)/100;
        $('controls').innerHTML=`<div class="tip"><small>KELLY SUGGESTION / NEXT STAKE</small><strong>${money(p.bet)} credits</strong><p>${p.bet===0?'Zero suggested exposure · observe a round':`Estimated edge ${pct(p.edge)} · ${pct(p.full*c.fraction)} allocation`}</p></div><div class="actions"><label class="report-note">Your stake<br><input id="stake" aria-label="Your virtual stake" type="number" min="0" max="${cap}" step="0.01" value="${p.bet.toFixed(2)}" ${busy?'disabled':''}></label><button class="quiet" id="use-tip" ${busy?'disabled':''}>Use suggestion</button><button class="primary" id="deal" ${busy?'disabled':''}>${g?'Next deal':'Deal'} →</button></div>`;
        $('use-tip').onclick=()=>{$('stake').value=p.bet.toFixed(2);};
        $('deal').onclick=chooseBet;
        status('READY TO DEAL');
    }
}
function checkDecision(kind,title,message,fn){
    if(!warnings[kind]){fn();return;}
    pending={kind,fn};$('confirm-title').textContent=title;$('confirm-text').textContent=message;
    $('dont').checked=false;$('confirm').showModal();
}
$('cancel').onclick=()=>{$('confirm').close();pending=null;};
$('confirm').addEventListener('cancel',()=>{pending=null;});
$('proceed').onclick=()=>{
    if(!pending)return;
    const {kind,fn}=pending;
    if($('dont').checked)warnings[kind]=false;
    $('confirm').close();pending=null;fn();
};
function chooseBet(){
    const input=$('stake');if(!input.reportValidity()||input.value==='')return;
    const bet=Number(input.value),rec=state.advice.bet;
    const fn=()=>execute(async()=>{await api('/deal',{bet});render();});
    if(Math.abs(bet-rec)>.005)checkDecision('bet','Different stake?',`The simulated Kelly suggestion is ${money(rec)} credits. You entered ${money(bet)}. Confirm your choice or return to the table.`,fn);
    else fn();
}
function chooseAction(action){
    const hint=state.game.hint;
    const fn=()=>execute(async()=>{await api('/action',{action});render();});
    if(action!==hint)checkDecision('action','Different action?',`The basic-strategy suggestion is ${hint.toUpperCase()}. You selected ${action.toUpperCase()}. Confirm your choice or return to the table.`,fn);
    else fn();
}
async function runBot(){
    if(botRunning)return;
    botRunning=true;
    try{
        const delay={slow:1200,normal:350,fast:50,instant:0}[state.config.speed];
        while(!state.complete){
            if(skip)await api('/batch',{n:20});else await api('/step');
            if(!state.complete)render();
            if(!skip&&delay)await sleep(delay);
        }
        showResults();
    }finally{botRunning=false;}
}
$('end').onclick=()=>execute(async()=>{await api('/stop');showResults();});
$('again').onclick=()=>{state=null;screen('setup');status('READY');};
function metric(label,v){return `<div class="metric"><small>${label}</small><strong>${v}</strong></div>`;}
function showResults(){
    const h=state.history,c=state.config,n=h.length;
    let peak=c.bankroll,dd=0;
    for(const row of h){peak=Math.max(peak,row.bankroll);dd=Math.max(dd,1-row.bankroll/peak);}
    const avg=key=>n?h.reduce((a,r)=>a+r[key],0)/n:0;
    const stat={roi:['ROI',pct(state.bank/c.bankroll-1)],drawdown:['Max drawdown',pct(dd)],win:['Winning rounds',n?pct(h.filter(r=>r.return>0).length/n):'—'],edge:['Mean estimated edge',n?pct(avg('edge')):'—'],kelly:['Mean Kelly fraction',n?pct(avg('kelly')):'—'],wager:['Initial stakes',money(h.reduce((a,r)=>a+r.bet,0))]};
    $('summary').innerHTML=metric('Final bankroll',money(state.bank))+metric('Net P/L',signed(state.bank-c.bankroll))+metric('Rounds',n)+c.stats.filter(k=>stat[k]).map(k=>metric(...stat[k])).join('');
    screen('results');status('SESSION COMPLETE');renderReport();
}
function chart(series,format){
    const values=series.flatMap(s=>s.values),w=900,h=280,left=72,right=18,top=18,bottom=28;
    let min=Math.min(...values),max=Math.max(...values);if(max===min){min-=1;max+=1;}
    const n=Math.max(...series.map(s=>s.values.length));
    const x=i=>left+i/(Math.max(1,n-1))*(w-left-right),y=v=>top+(max-v)/(max-min)*(h-top-bottom);
    let svg='';
    for(let i=0;i<5;i++){const v=max-i*(max-min)/4,yy=y(v);svg+=`<line x1="${left}" x2="${w-right}" y1="${yy}" y2="${yy}" stroke="#343137"/><text x="${left-8}" y="${yy+4}" text-anchor="end">${format(v)}</text>`;}
    for(let i=0;i<5;i++){const j=Math.round(i*(n-1)/4);svg+=`<text x="${x(j)}" y="${h-5}" text-anchor="middle">${j}</text>`;}
    for(const s of series){const path=s.values.map((v,i)=>`${i?'L':'M'}${x(i)},${y(v)}`).join(' ');svg+=`<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round"/>`;if(s.values.length===1)svg+=`<circle cx="${x(0)}" cy="${y(s.values[0])}" r="4" fill="${s.color}"/>`;}
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Session time series">${svg}</svg><div class="report-note">${series.map(s=>`<span style="color:${s.color}">● ${s.name}</span>`).join('　')}　 /　 Round index (0 = start)</div>`;
}
function renderReport(){
    const h=state.history,c=state.config,p=state.advice;
    document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.tab===tab));
    let html='';
    if(tab==='bankroll')html='<div class="report-title">Bankroll evolution</div>'+chart([{name:'Bankroll',color:'#f0444d',values:[c.bankroll,...h.map(r=>r.bankroll)]}],v=>money(v))+'<div class="report-note">Virtual credits. A profitable sample path does not imply a positive true edge.</div>';
    if(tab==='stakes')html='<div class="report-title">Actual vs suggested stakes (credits)</div>'+chart([{name:'Actual initial stake',color:'#f1eeea',values:[0,...h.map(r=>r.bet)]},{name:'Kelly suggested stake',color:'#f0444d',values:[0,...h.map(r=>r.recommended)]}],money);
    if(tab==='kelly')html='<div class="report-title">Kelly allocation & Monte Carlo estimates</div>'+chart([{name:'Estimated edge',color:'#a9a2aa',values:[0,...h.map(r=>r.edge)]},{name:'Kelly fraction',color:'#f0444d',values:[0,...h.map(r=>r.kelly)]}],pct)+'<div class="report-note">Estimates use shuffled copies of the remaining shoe. Finite samples can create false positive edges. Manual decisions can change the distribution.</div>';
    if(tab==='tree'){
        html='<div class="report-title">Latest pre-deal outcome tree</div>';
        if(p&&h.length){
            html+=`<div class="report-note">One-round distribution · starting bankroll ${money(p.bank)} · suggested stake ${money(p.bet)}</div><div class="branch" style="align-self:center;min-width:190px">ROOT / BANKROLL<br><strong>${money(p.bank)}</strong></div><svg viewBox="0 0 900 48" width="100%" height="48" preserveAspectRatio="none">${p.prob.map((_,i)=>`<path d="M450 0 V15 H${900*(i+.5)/p.prob.length} V48" fill="none" stroke="#8c3a44"/>`).join('')}</svg><div class="tree" style="grid-template-columns:repeat(${p.prob.length},minmax(58px,1fr));overflow:auto">${p.prob.map(([r,q])=>`<div class="branch"><div>${r>0?'+':''}${r}×</div><strong>${pct(q)}</strong><div>${money(p.bank+p.bet*r)}</div></div>`).join('')}</div><div class="report-note">Each branch shows return multiplier, estimated probability and resulting bankroll at the suggested stake. Not a forecast of future rounds.</div>`;
        }else html+='<p>No completed rounds.</p>';
    }
    if(tab==='history')html='<div class="report-title">Round-by-round history</div><table class="history-table"><thead><tr><th>Round</th><th>Bankroll</th><th>Stake</th><th>P/L</th><th>Edge</th><th>Kelly</th></tr></thead><tbody>'+h.map(r=>`<tr><td>${r.round}</td><td>${money(r.bankroll)}</td><td>${money(r.bet)}</td><td>${signed(r.profit)}</td><td>${pct(r.edge)}</td><td>${pct(r.kelly)}</td></tr>`).join('')+'</tbody></table>';
    if(tab==='settings'){
        const fields=[['Mode',c.mode==='manual'?'Manual player':'Autonomous bot'],['Initial bankroll',money(c.bankroll)],['Target rounds',c.rounds],['Decks',c.decks],['Monte Carlo samples',c.samples],['Kelly multiplier',c.fraction],['Seed',c.seed],['Playback selected',c.speed],['Animation skipped',c.mode==='bot'&&skip?'Yes':'No'],['Selected metrics',c.stats.join(', ')||'None']];
        html='<div class="report-title">Original session configuration</div><div class="settings-list">'+fields.map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join('')+'</div><div class="report-note">European no-hole-card · S17 · 3:2 · up to four split hands · no insurance or surrender. Strategy is simplified and not independently validated. Suits are decorative.</div>';
    }
    $('report-body').innerHTML=html;
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;renderReport();});
$('csv').onclick=()=>{
    const keys=['round','bankroll','bet','profit','return','edge','kelly','recommended'];
    const text=keys.join(',')+'\n'+state.history.map(r=>keys.map(k=>r[k]).join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
    const a=document.createElement('a');a.href=url;a.download='blackjack-session.csv';a.click();URL.revokeObjectURL(url);
};
