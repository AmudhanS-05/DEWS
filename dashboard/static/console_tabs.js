/* Metrics tab (pipeline: throughput and lag from the live view, latency waterfall and fault drills from PostgreSQL; agents: from
   agent_events) and Agents tab (live flow of agentic_ai/graph.py in the style of the pipeline diagram). Read-only. Live and replay always apart. */
(function(){
"use strict";
const $=id=>document.getElementById(id), esc=t=>String(t??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const KEEP=150, hist={};            // about 5 minutes at one sample per 2 s, kept since this page opened
function push(k,v){ (hist[k]=hist[k]||[]).push(v); if(hist[k].length>KEEP) hist[k].shift(); }
function spark(k,unit){
  const a=hist[k]||[]; if(a.length<2) return '<span class="note">collecting…</span>';
  const w=140,h=26,m=Math.max(...a,1e-9), n=KEEP-1, off=n-(a.length-1), xy=a.map((v,i)=>[((i+off)/n*w),h-2-(v/m)*(h-5)]), last=xy[xy.length-1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="last ${a.length} samples, peak ${m.toFixed(2)} ${unit}"><title>peak ${m.toFixed(2)} ${unit}</title><path d="M${xy.map(p=>p[0].toFixed(1)+" "+p[1].toFixed(1)).join("L")}" fill="none" stroke="var(--accent)" stroke-width="1.5"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.2" fill="var(--accent)"/></svg>`;
}
const age=s=>s==null?"no messages":(s<90?Math.round(s)+" s ago":s<5400?Math.round(s/60)+" min ago":(s/3600).toFixed(1)+" h ago");
const num=n=>Number(n||0).toLocaleString();
window.onMetrics=function(m){
  if(!m) return;
  m.topics.forEach(t=>push("t:"+t.name,t.rate)); m.groups.forEach(g=>push("g:"+g.id,g.lag));
  if($("tab-metrics").hidden) return;
  $("mx-topics").innerHTML=m.topics.map(t=>`<tr><td>${esc(t.name)}</td><td class="r">${t.rate.toFixed(1)}</td><td>${spark("t:"+t.name,"msg/s")}</td><td class="r">${num(t.total)}</td><td>${age(t.age_s)}</td></tr>`).join("")||'<tr><td colspan="5" class="note">no topics seen: is Kafka up?</td></tr>';
  $("mx-groups").innerHTML=m.groups.map(g=>`<tr><td>${esc(g.id)}</td><td class="r">${g.members}</td><td>${esc(g.state)}</td><td class="r">${num(g.lag)}</td><td class="r">${num(Math.max(0,...(hist["g:"+g.id]||[0])))}</td><td>${spark("g:"+g.id,"messages behind")}</td></tr>`).join("")||'<tr><td colspan="5" class="note">no consumer groups running</td></tr>';
};
const fmtS=s=>s==null?"":(Math.abs(s)<1?s.toFixed(3)+" s":Math.abs(s)<90?s.toFixed(1)+" s":Math.abs(s)<5400?(s/60).toFixed(1)+" min":Math.abs(s)<172800?(s/3600).toFixed(1)+" h":(s/86400).toFixed(0)+" days");
async function loadMetrics(){
  const box=$("mx-water");
  try{
    const d=await (await fetch("/api/metrics")).json();
    if(!d.ok){ box.innerHTML=`<div class="note">${esc(d.error)}</div>`; return; }
    drawAgentMetrics(d);
    if(!d.waterfall.length){ box.innerHTML='<div class="note">no traces yet: they appear once the forecaster has run</div>'; return; }
    const want=(window.consoleMode==="replay")?"SIMULATION":"LIVE", wf=d.waterfall.filter(w=>w.mode===want);
    if(!wf.length){ box.innerHTML=`<div class="note">no ${want==="LIVE"?"live":"replay"} traces yet</div>`; return; }
    box.innerHTML=wf.map(w=>{
      const vals=w.stages.filter(s=>s.n&&s.median_s>0).map(s=>s.median_s), top=Math.max(...vals,1), lg=v=>Math.log10(1+Math.max(0,v))/Math.log10(1+top)*100;
      return `<h3>${w.mode==="SIMULATION"?"Replay (SIMULATION)":"Live"} <span class="note">median over ${num(w.traces)} readings followed through the pipeline</span></h3><table><thead><tr><th>Stage</th><th>Median, log scale</th><th class="r">Median</th><th class="r">p95</th><th class="r">Traces measured</th></tr></thead><tbody>`+
        w.stages.map(s=>`<tr><td>${esc(s.label)}</td><td>${s.n?`<span class="wbar" style="width:${lg(s.median_s).toFixed(1)}%"></span>`:`<span class="note">${s.applies?"not measured yet":"does not apply to a replay"}</span>`}</td><td class="r">${fmtS(s.median_s)}</td><td class="r">${fmtS(s.p95_s)}</td><td class="r">${num(s.n)}</td></tr>`).join("")+"</tbody></table>";
    }).join("");
  }catch(e){ box.innerHTML='<div class="note">cannot reach the console server</div>'; }
}
function drawAgentMetrics(d){
  const ls=d.langsmith||{};
  $("mx-ls").innerHTML=`Measured from agent_events in PostgreSQL. LangSmith is separate: when tracing is on, it keeps the full trace of each run (prompts, tool calls, tokens) in the cloud; these figures do not depend on it. Tracing is <b>${ls.enabled?"on, project "+esc(ls.project):"off"}</b>${ls.enabled?' · <a href="https://smith.langchain.com" target="_blank" rel="noopener">open LangSmith</a>':""}.`;
  $("mx-drills").innerHTML=(d.drills||[]).map(r=>`<tr><td>${esc(r.scenario)}</td><td class="${r.status==="failed"?"tag-bad":"tag-ok"}">${esc(r.status)}</td><td class="r">${r.recovery_s==null||r.recovery_s<0?"":r.recovery_s.toFixed(1)+" s"}</td><td>${esc(r.data_source)}</td><td>${esc(r.reason||"")}</td><td class="t">${new Date(r.at).toLocaleString([], {hour12:false})}</td></tr>`).join("")||'<tr><td colspan="6" class="note">no drills recorded</td></tr>';
  const wantA=(window.consoleMode==="replay")?"SIMULATION":"LIVE", rows=(d.agents||[]).filter(m=>m.mode===wantA);
  $("mx-agents").innerHTML=rows.length?rows.map(m=>{
    const lab=m.mode==="SIMULATION"?"Replay (SIMULATION)":m.mode==="LIVE"?"Live":"Runs with no alert row (seed or test data)";
    const kv=[["Runs",num(m.runs)],["Duration, median",fmtS(m.median_s)],["Duration, p95",fmtS(m.p95_s)],["Reviewer passed",m.judged?`${m.passed} of ${m.judged}`:"not measured yet"],["Review rounds per run",m.avg_review_rounds==null?"":(+m.avg_review_rounds).toFixed(1)],["Revisions",num(m.revisions)],["Disagreements",num(m.disagreements)],["Tool calls",num(m.tool_calls)],["Tokens per run",m.tokens_per_run==null?"":num(m.tokens_per_run)],["v1 to v2, median",m.v1_to_v2_n?fmtS(m.v1_to_v2_s)+` (${m.v1_to_v2_n})`:"not measured yet"]];
    return `<h3>${lab}</h3><div class="mx-two"><table><tbody>${kv.map(([k,v])=>`<tr><td>${k}</td><td class="r">${v}</td></tr>`).join("")}</tbody></table>`+
      `<table><thead><tr><th>Agent</th><th class="r">Time, median per run</th><th class="r">Tokens, median per run</th><th class="r">Runs</th></tr></thead><tbody>${m.per_agent.map(a=>`<tr><td>${esc(a.agent)}</td><td class="r">${fmtS((a.median_ms||0)/1000)}</td><td class="r">${a.median_tokens?num(a.median_tokens):""}</td><td class="r">${a.runs}</td></tr>`).join("")}</tbody></table></div>`;
  }).join("")+'<div class="note" style="margin-top:6px">v1 to v2 is long while the agents are started by hand after the alert; it means more once the agent consumer runs on its own.</div>':'<div class="note">No agent run recorded yet.</div>';
}
/* the graph in agentic_ai/graph.py, drawn like the pipeline: same nodes, status dots and moving dashes */
const AL={alert:["topic",16,170,132,64,"alerts.flood"],coordinator:["group",176,170,132,64,"Coordinator"],evidence:["group",336,50,132,64,"Evidence"],tools:["info",336,170,132,64,"Tools (MCP)"],context:["group",336,290,132,64,"Context"],
  reconcile:["info",496,170,132,64,"Reconcile"],investigator:["group",496,280,132,64,"Investigator"],writer:["group",656,170,132,64,"Writer"],reviewer:["group",816,170,132,64,"Reviewer"],save:["store",976,90,132,64,"Save advisory"],keep:["store",976,250,132,64,"Keep v1"],
  human:["manual",816,390,132,64,"Human gate"],approved:["topic",656,390,132,64,"alerts.approved"],notifier:["group",496,390,132,64,"Notifier"]};
const AE=[["e_a_c","alert","coordinator","M148 202H176"],["e_c_e","coordinator","evidence","M308 190C322 190 318 82 336 82"],["e_c_x","coordinator","context","M308 214C322 214 318 322 336 322"],
  ["e_e_t","evidence","tools","M402 114V170"],["e_x_t","context","tools","M402 290V234"],["e_e_r","evidence","reconcile","M468 82C482 82 478 190 496 190"],["e_x_r","context","reconcile","M468 322C482 322 478 214 496 214"],
  ["e_r_w","reconcile","writer","M628 202H656"],["e_r_i","reconcile","investigator","M562 234V280"],["e_i_w","investigator","writer","M628 312C642 312 638 214 656 214"],["e_i_t","investigator","tools","M496 296C480 296 484 220 468 220"],["e_w_v","writer","reviewer","M788 202H816"],["e_v_s","reviewer","save","M948 190C962 190 958 122 976 122"],["e_v_k","reviewer","keep","M948 214C962 214 958 282 976 282"],
  ["e_s_h","save","human","M1042 154V170H1108V422H948"],["e_k_h","keep","human","M1042 314V422H948"],["e_h_a","human","approved","M816 422H788"],["e_a_n","approved","notifier","M656 422H628"]];
function agentState(d){
  const by={}; (d.agents||[]).forEach(a=>by[a.agent]=a); const act=!!d.active, st={};
  const set=(id,status,lines)=>{ st[id]={status,lines:lines||[]}; };
  const agentNode=id=>{ const a=by[id]; if(!a){ set(id,"absent",[d.run?"not reached":"waiting for a run"]); return; }
    const running=act&&a.open, bits=[]; if(a.ms) bits.push((a.ms/1000).toFixed(1)+" s"); if(a.tokens) bits.push(num(a.tokens)+" tokens");
    const l2=[]; if(a.starts>1) l2.push(a.starts+" tries"); if(a.tool_calls) l2.push(a.tool_calls+" tool calls"); if(a.verdict) l2.push(a.verdict);
    set(id,running?"run":(a.verdict&&a.verdict!=="pass"?"warn":"ok"),[running?"running…":bits.join(" · ")||"ran",l2.join(" · ")]); };
  ["coordinator","evidence","context","investigator","writer","reviewer"].forEach(agentNode);
  set("alert",d.run?"ok":"absent",d.run?[String(d.run.alert_id).split("|").slice(0,2).join(" "),d.run.mode||""]:["no alert yet"]);
  const calls=(d.agents||[]).reduce((n,a)=>n+(a.tool_calls||0),0); set("tools",calls?"ok":"absent",[calls?num(calls)+" calls this run":"no calls"]);
  const merged=st.evidence.status==="ok"&&st.context.status==="ok"; set("reconcile",merged?"ok":"absent",[merged?"evidence and context":"not reached"]);
  const adv=d.advisory, v2=adv&&adv.version>1, rvDone=st.reviewer.status!=="absent"&&st.reviewer.status!=="run";
  set("save",v2?"ok":"absent",[v2?`v${adv.version} saved`:"not reached"]); set("keep",rvDone&&!v2?"warn":"absent",[rvDone&&!v2?"template stays":"not reached"]);
  const s=adv&&adv.status;
  set("human",s==="draft"||s==="rejected"?"warn":(s==="approved"||s==="sent")?"ok":"absent",[s==="draft"?"waiting for a person":(s==="approved"||s==="sent")?"approved":s?esc(s):"not reached"]);
  set("approved",s==="approved"||s==="sent"?"ok":"absent",[s==="approved"||s==="sent"?"published":"needs approval"]);
  set("notifier",s==="sent"?"ok":"absent",[s==="sent"?"delivered":"not reached"]);
  return st;
}
function edgeClass(st,from,to){ const a=st[from].status, b=st[to].status, seen=x=>x!=="absent"; if(b==="run") return "flow"; if(seen(a)&&b==="warn"&&to==="human"&&(st.human.lines||[])[0]==="waiting for a person") return "flow"; return seen(a)&&seen(b)?"idle":"inactive"; }
function agentGraph(d){
  const st=agentState(d);
  const edges=AE.map(([id,f,t,p])=>`<path d="${p}" class="edge ${edgeClass(st,f,t)}" marker-end="url(#agarr)"/>`).join("");
  const rev=d.revisions||0, back=`<path d="M880 170C880 132 724 132 724 170" class="edge ${rev?(d.active?"flow":"idle"):"inactive"}" marker-end="url(#agarr)"/><text x="802" y="130" text-anchor="middle" class="elabel">revise${rev?" ×"+rev:""}</text>`;
  const nodes=Object.entries(AL).map(([id,[kind,x,y,w,h,title]])=>{ const s=st[id], L=s.lines; return `<g class="node ${kind} ${s.status}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/><circle cx="${x+w-14}" cy="${y+14}" r="5" class="sdot ${s.status}"/><text x="${x+10}" y="${y+22}" class="ttl">${esc(title)}</text>${L.map((l,i)=>l?`<text x="${x+10}" y="${y+38+i*14}" class="ln">${esc(String(l).slice(0,24))}</text>`:"").join("")}</g>`; }).join("");
  return `<svg viewBox="0 0 1120 470" role="img" aria-label="Live agent flow"><defs><marker id="agarr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#52657a"/></marker></defs>${edges}${back}${nodes}</svg>`;
}
const setHtml=(id,h)=>{ const e=$(id); if(e.dataset.h!==h){ e.innerHTML=h; e.dataset.h=h; } };     // an unchanged graph keeps its dashes moving
/* step through a recorded run: the graph as it stood after event i (same counting as agent_run_view in flow_monitor.py) */
function agentsAt(events,i){
  const by={}; let revisions=0, disagreements=0;
  for(const e of events.slice(0,i+1)){ const a=by[e.agent]=by[e.agent]||{agent:e.agent,starts:0,ends:0,ms:0,tool_calls:0,tokens:0,verdict:null}, x=e.detail||{};
    if(e.kind==="start") a.starts++; else if(e.kind==="end"){ a.ends++; a.ms+=x.ms||0; a.tokens+=x.tokens||0; } else if(e.kind==="tool_call") a.tool_calls++; else if(e.kind==="verdict") a.verdict=x.verdict; else if(e.kind==="revision") revisions++; else if(e.kind==="disagreement") disagreements++; }
  const agents=Object.values(by); agents.forEach(a=>a.open=a.starts>a.ends);
  return {agents,revisions,disagreements};
}
let agLast=null, agPick="", agFollow=true;
function drawAgentStep(){
  const d=agLast; if(!d||!d.run) return;
  setHtml("ag-graph",agentGraph(d));
}
$("ag-run").addEventListener("change",e=>{ agPick=e.target.value; agFollow=true; loadAgents(); });
const AG_ROLE={coordinator:"Coordinator · code, no LLM",evidence:"Evidence · code, parallel",context:"Context · code, parallel",reconcile:"Reconcile · rules, no LLM",investigator:"Investigator · LLM chooses MCP tools (at most 4)",
  writer:"Writer · LLM (Groq)",reviewer:"Reviewer · 26 rules + LLM judge (Gemini)",save:"Save · code, via MCP"};
function ioVal(v,depth){
  if(v==null) return '<span class="note">none</span>';
  if(typeof v!=="object") return esc(String(v).length>220?String(v).slice(0,220)+"…":String(v));
  if(Array.isArray(v)) return v.length?(depth>1?esc(JSON.stringify(v).slice(0,160)):'<ul class="io-l">'+v.slice(0,8).map(x=>`<li>${ioVal(x,depth+1)}</li>`).join("")+(v.length>8?`<li class="note">${v.length-8} more</li>`:"")+"</ul>"):'<span class="note">none</span>';
  const ks=Object.keys(v); if(!ks.length) return '<span class="note">none</span>';
  if(depth>1) return esc(JSON.stringify(v).slice(0,200));
  return '<dl class="io-kv">'+ks.slice(0,14).map(k=>`<dt>${esc(k)}</dt><dd>${ioVal(v[k],depth+1)}</dd>`).join("")+"</dl>";
}
function drawAgentIO(rows){
  if(!rows.length){ $("ag-io").innerHTML='<div class="note">no steps recorded for this run</div>'; return; }
  $("ag-io").innerHTML='<table class="io"><thead><tr><th>Step</th><th>Reads (MCP tools)</th><th>Input</th><th>Output</th></tr></thead><tbody>'+rows.map(r=>{
    const o=r.output||{}, text=typeof o==="object"&&o.text?`<pre class="io-pre">${esc(o.text)}</pre>${o.llm===false?'<div class="note">template text (no LLM reply)</div>':""}`:ioVal(o,0);
    const tools=r.tools.length?r.tools.map(t=>`<div><code>${esc(t.tool)}</code> <span class="note">${t.rows??""} rows · ${t.ms??""} ms${t.via&&t.via!=="direct"?" · "+esc(t.via):""}</span></div>`).join(""):'<span class="note">in memory</span>';
    return `<tr><td><b>${esc(AG_ROLE[r.agent]||r.agent)}</b><div class="note">${r.ms!=null?(r.ms/1000).toFixed(1)+" s":""}${r.tokens?" · "+num(r.tokens)+" tokens":""}${r.verdict?" · "+esc(r.verdict):""}</div></td><td>${tools}</td><td>${esc(r.input||"")}</td><td>${text}</td></tr>`; }).join("")+"</tbody></table>";
}
/* ask the database: one question at a time, the agent's tool choices shown under the answer */
(function(){
  const f=$("ask-f"), q=$("ask-q"), out=$("ask-out"), btn=$("ask-b");
  async function ask(text){
    if(!text.trim()) return; btn.disabled=true;
    out.insertAdjacentHTML("afterbegin",`<div class="ask-a glass" id="ask-pending"><b>${esc(text)}</b><div class="note">looking it up…</div></div>`);
    let html;
    try{
      const r=await fetch("/api/ask",{method:"POST",headers:{"Content-Type":"application/json","X-DEWS-Control":"1"},body:JSON.stringify({q:text})}), d=await r.json();
      if(!r.ok) html=`<div class="note">${esc(d.error||"failed")}</div>`;
      else{
        const ans=(d.answer||[]).length?"<ul>"+d.answer.map(x=>`<li>${esc(x)}</li>`).join("")+"</ul>":`<div class="note">${d.stopped==="llm_unavailable"?"the LLM is not reachable: "+esc(d.error||""):d.stopped==="no_database"?"PostgreSQL is not reachable":"no answer"}</div>`;
        const steps=(d.steps||[]).map(s=>`<div class="note">${s.rejected?"rejected ":""}<code>${esc(s.tool)}</code>(${esc(Object.values(s.args||{}).join(", "))})${s.rows!=null?" · "+s.rows+" rows":""}${s.why?" · "+esc(s.why):""}</div>`).join("");
        const rm=(d.removed||[]).length?`<div class="note">${d.removed.length} line${d.removed.length>1?"s":""} left out: ${d.removed.length>1?"their numbers were":"its numbers were"} not in any query result.</div>`:"";
        html=ans+rm+(steps?`<details><summary class="note">${d.steps.length} quer${d.steps.length===1?"y":"ies"} chosen by the agent · ${num(d.tokens||0)} tokens</summary>${steps}</details>`:"");
      }
    }catch(e){ html='<div class="note">cannot reach the console server</div>'; }
    const p=$("ask-pending"); p.removeAttribute("id"); p.querySelector(".note").outerHTML=html; btn.disabled=false;
  }
  f.addEventListener("submit",e=>{ e.preventDefault(); const t=q.value; q.value=""; ask(t); });
  document.querySelector(".ask-chips").addEventListener("click",e=>{ const a=e.target.closest("a[data-q]"); if(a){ e.preventDefault(); ask(a.dataset.q); } });
})();
async function loadAgents(){
  try{
    const d=await (await fetch("/api/agents"+(agPick?"?run="+encodeURIComponent(agPick):""))).json(); agLast=d;
    const sel=$("ag-run"), opts=`<option value="">newest run (follows live)</option>`+(d.runs||[]).map(r=>`<option value="${esc(r.run_id)}">${new Date(r.ended_at).toLocaleString([], {hour12:false})} · ${esc(String(r.alert_id).split("|").slice(0,2).join(" "))}</option>`).join("");
    if(sel.dataset.h!==opts){ sel.innerHTML=opts; sel.dataset.h=opts; sel.value=agPick; }
    if(!d.ok){ $("ag-note").textContent=d.error; setHtml("ag-graph",agentGraph({})); return; }
    const links=[d.langsmith&&d.langsmith.enabled?`<a href="${esc(d.langsmith.url||"https://smith.langchain.com")}" target="_blank" rel="noopener">LangSmith project ${esc(d.langsmith.project)}</a>`:"LangSmith tracing off",
      d.run&&d.run.trace_url?`<a href="${esc(d.run.trace_url)}" target="_blank" rel="noopener">LangSmith trace of this run</a>`:"",
      d.studio?`<a href="${esc(d.studio)}" target="_blank" rel="noopener">LangGraph Studio</a>`:`<span title="start it with: langgraph dev">LangGraph Studio (not running)</span>`].filter(Boolean).join(" · ");
    const ls=`<div class="ag-links">${links}</div>`;
    if(!d.run){ $("ag-note").innerHTML="No agent run recorded yet. A run appears after python -m agentic_ai.run --alert-id &lt;id&gt;."+ls; setHtml("ag-graph",agentGraph({})); $("ag-agents").innerHTML=""; $("ag-events").innerHTML=""; $("ag-io").innerHTML=""; return; }
    const r=d.run;
    const adv=d.advisory?` · advisory v${d.advisory.version} (${esc(d.advisory.status)})`:"";
    $("ag-note").innerHTML=`<div class="ag-head"><b>${d.active?"Running now":"Last run"}</b> · alert <b>${esc(r.alert_id)}</b>${r.mode?" · "+esc(r.mode):""}</div>`
      +`<div>${new Date(r.ended_at).toLocaleString([], {hour12:false})} · ${r.duration_s==null?"":r.duration_s.toFixed(1)+" s"} · review rounds ${r.review_rounds} · verdict ${esc(r.last_verdict||"none")} · disagreements ${d.disagreements}${adv} · run ${esc(r.run_id)}</div>`+ls;
    drawAgentStep();
    drawAgentIO(d.io||[]);
    $("ag-agents").innerHTML=d.agents.map(a=>`<tr><td>${esc(a.agent)}</td><td class="r">${a.starts}</td><td class="r">${a.ms?(a.ms/1000).toFixed(1)+" s":""}</td><td class="r">${a.tool_calls||""}</td><td class="r">${a.tokens?num(a.tokens):""}</td><td>${esc(a.verdict||"")}</td></tr>`).join("");
    $("ag-events").innerHTML=d.events.slice().reverse().map(e=>{ const dt=e.detail||{}, txt=dt.name||dt.tool||(dt.reasons&&dt.reasons.length?dt.reasons.join("; "):"")||dt.verdict||""; return `<tr><td class="t">${new Date(e.ts).toLocaleTimeString([], {hour12:false})}</td><td>${esc(e.agent)}</td><td>${esc(e.kind)}</td><td>${esc(String(txt).slice(0,140))}</td></tr>`; }).join("");
  }catch(e){ $("ag-note").textContent="cannot reach the console server"; }
}
/* demo control: fixed buttons; reset and drills need a second click, like Approve */
const CT_ARMED={};
async function ctAct(action,target,btn,confirm){
  const key=action+"|"+target;
  if(confirm&&!CT_ARMED[key]){ CT_ARMED[key]=true; const was=btn.textContent; btn.textContent="Click again to confirm"; setTimeout(()=>{ CT_ARMED[key]=false; btn.textContent=was; },5000); return; }
  CT_ARMED[key]=false; btn.disabled=true;
  try{
    const r=await fetch("/api/control",{method:"POST",headers:{"Content-Type":"application/json","X-DEWS-Control":"1"},body:JSON.stringify({action,target})}), d=await r.json();
    if(r.ok&&action==="reset"){ for(const k in hist) delete hist[k]; agLast=null; }
    $("ct-note").textContent=r.ok?`${action} ${target}: ${d.label||(d.changed?"done":"no change")}`:`${action} ${target}: ${d.error}`;
  }catch(e){ $("ct-note").textContent="cannot reach the console server"; }
  loadControl();
}
async function loadControl(){
  try{
    const d=await (await fetch("/api/control")).json();
    if(!d.ok){ $("ct-note").textContent=d.error||"not available"; return; }
    const busy=d.job&&d.job.running, j=$("ct-job"); j.hidden=!d.job;
    if(d.job) j.innerHTML=`<b>${esc(d.job.label)}</b> · ${d.job.running?"running":(d.job.ok?"finished":"failed")} · ${d.job.elapsed_s} s · <span class="note">${esc(d.job.log)}</span>${d.job.result?`<div class="note" style="margin-top:4px">${esc(d.job.result)}</div>`:""}`;
    const b=(a,t,txt,conf,dis)=>`<button class="btn ct-btn" data-a="${a}" data-t="${esc(t)}" data-c="${conf?1:""}"${dis?" disabled":""}>${esc(txt)}</button>`;
    setHtml("ct-procs",d.processes.map(p=>`<tr><td>${esc(p.label)}</td><td class="${p.running?"tag-ok":"note"}">${p.running?"running":"stopped"}</td><td class="r">${p.running?b("stop",p.id,"Stop",false):b("start",p.id,"Start",false)}</td></tr>`).join(""));
    setHtml("ct-floods",d.floods.map(f=>`<tr><td>${esc(f.label)}</td><td class="r">${b("replay",f.id,"Replay",false,busy)}${b("reset",f.id,"Reset",true,busy)}</td></tr>`).join(""));
    setHtml("ct-drills",d.drills.map(x=>`<tr><td>${esc(x.label)}</td><td class="r">${b("drill",x.id,"Run drill",true,busy)}</td></tr>`).join(""));
  }catch(e){ $("ct-note").textContent="cannot reach the console server"; }
}
$("tab-control").addEventListener("click",e=>{ const x=e.target.closest("button[data-a]"); if(x) ctAct(x.dataset.a,x.dataset.t,x,!!x.dataset.c); });
document.addEventListener("modechange",()=>{ if(!$("tab-metrics").hidden) loadMetrics(); if(!$("tab-agents").hidden) loadAgents(); });
window.onTabShown=t=>{ if(t==="control") loadControl(); if(t==="metrics"){ loadMetrics(); if(window.lastView) window.onMetrics(window.lastView.metrics); } if(t==="agents") loadAgents(); };
setInterval(()=>{ if(!$("tab-metrics").hidden) loadMetrics(); },8000);
setInterval(()=>{ if(!$("tab-agents").hidden) loadAgents(); },2500);
setInterval(()=>{ if(!$("tab-control").hidden) loadControl(); },5000);
})();
