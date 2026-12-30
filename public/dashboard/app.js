const state={reportPage:1,reportTotal:0,reportPages:1,permissionCatalogue:[],period:'weekly',charts:{},permissions:new Set(),me:null,memberPage:1,memberTotal:0,memberTotalPages:1,eventPage:1,eventTotal:0,attendancePage:1,attendanceTotal:0,attendanceTotalPages:1,leavePage:1,leaveTotal:0,removalPage:1,removalTotal:0,blacklistEntries:[]};
const $=id=>document.getElementById(id);
const num=v=>Number(v||0).toLocaleString('en-IN');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unwrap=r=>r?.data??{};
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2800)}
async function api(path,options={}){const headers={Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})};const r=await fetch('/api/dashboard'+path,{...options,credentials:'same-origin',cache:'no-store',headers});const b=await r.json().catch(()=>({}));if(!r.ok)throw new Error(b.error?.message||b.message||'Request failed ('+r.status+')');return unwrap(b)}
function statusBadge(value){const s=String(value||'UNKNOWN').toUpperCase();const cls=({ACTIVE:'success',APPROVED:'success',PAID:'success',COMPLETED:'success',RECOVERED:'success',PENDING:'warning',PARTIAL:'warning',INACTIVE:'neutral',EXPIRED:'neutral',DISMISSED:'neutral',CANCELLED:'neutral',REJECTED:'danger',SUSPENDED:'danger',FAILED:'danger',OVERDUE:'danger'})[s]||'neutral';return '<span class="status-badge '+cls+'">'+esc(s.replaceAll('_',' '))+'</span>'}
function dateFmt(v){if(!v)return '—';const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'})}
function chart(id,type,data,extra={}){if(!window.Chart)return;state.charts[id]?.destroy();state.charts[id]=new Chart($(id),{type,data,options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#aaa6af',boxWidth:9,font:{size:10},padding:15}}},...extra}})}
function table(id,rows,empty,render){$(id).innerHTML=rows?.length?rows.map(render).join(''):'<tr><td colspan="3" class="empty-cell">'+empty+'</td></tr>'}
function renderPersonal(d){const s=d.stats||{},a=s.activity||{},str=s.strikes||{},att=d.attendance||{};const user=s.user||{};$('welcomeName').textContent=(state.me.discord.globalName||state.me.discord.username||'member')+'.';$('welcomeSub').textContent='Your verified member profile · '+(user.robloxUsername||'Roblox account not linked');$('personalRank').textContent=[state.me.member?.robloxRankName,...(state.me.roles||[]).map(r=>r.name)].filter(Boolean).join(' · ')||'Member record';$('myAttended').textContent=num(a.totalEventsAttended);$('myHosted').textContent=num(a.totalEventsHosted);$('myStrikes').textContent=num(str.active);$('myStrikeCaption').textContent=num(str.lifetime)+' lifetime · '+num(str.recovered)+' recovered';$('myCategory').textContent=user.quotaCategory||'NONE';$('myQuotaStatus').textContent=user.quotaExempt?'Quota exempt':'Current quota category';$('myAttendanceCount').textContent=num(att.total);$('myLeave').textContent=s.activeLeave?'On leave':'Not on leave';$('myLeaveCaption').textContent=s.activeLeave?(dateFmt(s.activeLeave.start_at)+' – '+dateFmt(s.activeLeave.end_at)):'No current approved leave';const quota=s.recentQuotaResults||[];table('myQuotaHistory',quota,'No quota results recorded.',x=>'<tr><td>'+esc(x.periodKey)+'</td><td>'+num(x.required)+' / '+num(x.actual)+'</td><td>'+esc(x.status)+'</td></tr>');const leaves=d.leaves?.items||[];table('myLeaveHistory',leaves,'No leave requests recorded.',x=>'<tr><td>'+dateFmt(x.start_at)+' – '+dateFmt(x.end_at)+'</td><td>'+esc(x.reason||'—')+'</td><td>'+esc(x.status||'—')+'</td></tr>');const strikes=d.strikes||[];table('myStrikeHistory',strikes,'No strike history recorded.',x=>'<tr><td>'+dateFmt(x.issued_at)+'</td><td>'+esc(x.reason||x.description||'—')+'</td><td>'+esc(x.status||'—')+'</td></tr>');const rows=(d.history?.events||[]).slice(0,12);table('myActivity',rows,'No recent activity.',e=>{const kind=(e.kind||'activity').replaceAll('_',' ');const data=e.data||{};return '<tr><td>'+dateFmt(e.at)+'</td><td>'+esc(kind)+'</td><td>'+esc(data.reason||data.event_type_name||data.role_name||data.status||'Recorded')+'</td></tr>'})}
function renderOverview(d){const s=d.stats||{},v=s.summary||{};$('kpiEvents').textContent=num(v.totalEvents);$('kpiAttendance').textContent=num(v.totalAttendance);$('kpiQuota').textContent=num(v.quotaMet);$('kpiStrikes').textContent=num(v.newStrikes);$('kpiLeaves').textContent=num(v.activeLeaves);$('kpiRemovals').textContent=num(v.pendingRemovals);const q=(v.quotaMet||0)+(v.quotaMissed||0);$('quotaCaption').textContent=num(v.quotaMissed)+' missed · '+num(q)+' evaluated';$('quotaRate').textContent=q?Math.round(v.quotaMet/q*100)+'% compliance':'No quota evaluations';const types=s.eventsByType||{};const labels=Array.isArray(types)?types.map(x=>x.type||x.eventType||'Other'):Object.keys(types);const values=Array.isArray(types)?types.map(x=>+x.count||0):Object.values(types).map(Number);$('eventEmpty').style.display=labels.length?'none':'grid';chart('eventChart','doughnut',{labels:labels.length?labels:['No event data'],datasets:[{data:labels.length?values:[1],backgroundColor:labels.length?['#a62b35','#c99d68','#6d8db7','#6aab8d','#8a718e']:['#34323a'],borderWidth:0}]},{cutout:'70%'});$('quotaEmpty').style.display=q?'none':'grid';chart('quotaChart','doughnut',{labels:['Met','Missed'],datasets:[{data:q?[v.quotaMet||0,v.quotaMissed||0]:[1],backgroundColor:q?['#68ad8e','#a52d37']:['#34323a'],borderWidth:0}]},{cutout:'70%'});const member=d.members||{},st=member.byStatus||{},active=+(st.ACTIVE??st.active??0),inactive=+(st.INACTIVE??st.inactive??0),total=Object.values(st).reduce((a,b)=>a+(+b||0),0);$('memberTotal').textContent=num(total);$('activeMembers').textContent=num(active);$('inactiveMembers').textContent=num(inactive);$('memberEmpty').style.display=total?'none':'grid';chart('memberChart','doughnut',{labels:['Active','Inactive'],datasets:[{data:total?[active,inactive]:[1],backgroundColor:total?['#68ad8e','#a52d37']:['#34323a'],borderWidth:0}]},{cutout:'70%',plugins:{legend:{position:'bottom'}}});const cats=Object.entries(member.byQuotaCategory||{}).sort((a,b)=>b[1]-a[1]);$('quotaCategories').innerHTML=cats.length?cats.map(([k,n])=>'<div class="rank-item"><span>'+esc(k)+'</span><b>'+num(n)+'</b><div class="rank-track"><span style="width:'+Math.min(100,total?n/total*100:0)+'%"></span></div></div>').join(''):'<div class="empty-cell">No quota category data.</div>';const ranks=member.byRobloxRank||[],max=Math.max(1,...ranks.map(x=>+x.count||0));$('rankBars').innerHTML=ranks.length?ranks.slice(0,10).map(x=>'<div class="rank-bar"><strong>'+num(x.count)+'</strong><span>'+esc(x.rankName||'Unranked')+'</span><i style="width:'+Math.max(4,x.count/max*100)+'%"></i></div>').join(''):'<div class="empty-cell">No rank data.</div>';const host=s.topHosts||[],att=s.topAttendees||[];table('hostsTable',host,'No host data.',(x,i)=>'<tr><td class="rank-number">#'+(i+1)+'</td><td>'+esc(x.discordUsername||x.robloxUsername||x.discordId||'Member')+'</td><td class="right">'+num(x.count)+'</td></tr>');table('attendeesTable',att,'No attendance data.',(x,i)=>'<tr><td class="rank-number">#'+(i+1)+'</td><td>'+esc(x.discordUsername||x.robloxUsername||x.discordId||'Member')+'</td><td class="right">'+num(x.count)+'</td></tr>');$('periodLabel').textContent=state.period[0].toUpperCase()+state.period.slice(1)+' · '+dateFmt(s.startAt)+' – '+dateFmt(s.endAt)}



async function loadLeaves(page=state.leavePage){
  const q=new URLSearchParams({page:String(page),pageSize:'15',status:$('leaveStatusFilter').value});
  const discordId=$('leaveDiscordFilter')?.value.trim();if(discordId)q.set('discordId',discordId);
  const d=await api('/leaves?'+q.toString()),rows=d.items||[];
  state.leavePage=d.page||page;state.leaveTotal=d.total||0;
  $('leaveRows').innerHTML=rows.length?rows.map(x=>{
    const actions=[];
    if(x.status==='PENDING'&&state.permissions.has('leave.approve'))actions.push('<button class="btn btn-primary btn-small" data-leave-approve="'+esc(x.id)+'">Approve</button>');
    if(x.status==='PENDING'&&state.permissions.has('leave.reject'))actions.push('<button class="btn btn-danger btn-small" data-leave-reject="'+esc(x.id)+'">Reject</button>');
    if(x.status==='APPROVED'&&state.permissions.has('leave.manage'))actions.push('<button class="btn btn-quiet btn-small" data-leave-end="'+esc(x.id)+'">End leave</button>');
    const period=dateTimeFmt(x.start_at)+' <span class="leave-period-separator">to</span> '+dateTimeFmt(x.end_at);
    const submitted=x.created_at?dateTimeFmt(x.created_at):'—';
    return '<tr><td><strong class="record-primary">'+esc(x.discord_id||'—')+'</strong></td><td class="leave-period-cell">'+period+'</td><td class="leave-reason-cell">'+esc(x.reason||'—')+(x.review_reason?'<small>Review: '+esc(x.review_reason)+'</small>':'')+'</td><td>'+submitted+'</td><td>'+statusBadge(x.status)+'</td><td><div class="record-actions">'+(actions.join('')||'<span class="muted-dash">—</span>')+'</div></td></tr>';
  }).join(''):'<tr><td colspan="6" class="empty-cell">No leave requests match this view.</td></tr>';
  const pages=Math.max(1,Math.ceil(state.leaveTotal/15));$('leaveCount').textContent=state.leaveTotal.toLocaleString('en-IN')+' requests · Page '+state.leavePage+' of '+pages;
  $('leavePrev').disabled=state.leavePage<=1;$('leaveNext').disabled=state.leavePage>=pages;
}
function dateTimeFmt(value){if(!value)return '—';const d=new Date(value);return Number.isNaN(d.getTime())?'—':d.toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}
async function submitLeave(event){
  event.preventDefault();
  const start=$('leaveStart').value,end=$('leaveEnd').value,reason=$('leaveReason').value.trim();
  if(!start||!end){$('leaveRequestStatus').textContent='Select both the start and end date/time.';return}
  if(new Date(end)<=new Date(start)){$('leaveRequestStatus').textContent='The end must be later than the start.';return}
  $('leaveRequestStatus').textContent='Submitting request…';
  try{
    await api('/leaves',{method:'POST',body:JSON.stringify({startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),reason})});
    $('leaveRequestStatus').textContent='Request submitted. It will appear in your leave history once reviewed.';
    $('leaveRequestForm').reset();
    if(state.permissions.has('leave.view'))await loadLeaves(1);
  }catch(error){$('leaveRequestStatus').textContent=error.message}
}
async function performLeaveAction(action,id){
  let reason=null;
  if(action==='reject'){reason=window.prompt('Reason for rejecting this leave request:');if(reason===null)return;if(reason.trim().length<3){toast('A rejection reason of at least 3 characters is required.');return}}
  if(action==='approve'){reason=window.prompt('Approval note (optional):');if(reason===null)return}
  if(action==='end'){reason=window.prompt('Reason for ending this approved leave early (optional):');if(reason===null)return}
  const suffix=action==='end'?'end':action;
  await api('/leaves/'+encodeURIComponent(id)+'/'+suffix,{method:'POST',body:JSON.stringify({reason})});
  toast(action==='approve'?'Leave approved.':action==='reject'?'Leave request rejected.':'Approved leave ended.');
  await loadLeaves(state.leavePage);
}
async function loadEventOptions(search=''){
  const query=new URLSearchParams();if(search.trim())query.set('search',search.trim());
  const data=await api('/events/options'+(query.size?'?'+query.toString():''));
  const types=data.eventTypes||[],cohosts=data.cohosts||[];
  $('eventCreateType').innerHTML='<option value="">Select an event type</option>'+types.map(t=>'<option value="'+esc(t.key)+'">'+esc(t.name)+'</option>').join('');
  const selected=$('eventCreateCohost').value;
  $('eventCreateCohost').innerHTML='<option value="">No co-host</option>'+cohosts.map(u=>'<option value="'+esc(u.discord_id)+'">'+esc(u.roblox_display_name||u.roblox_username||u.discord_username||u.discord_id)+' · '+esc(u.discord_id)+'</option>').join('');
  if(selected&&cohosts.some(u=>u.discord_id===selected))$('eventCreateCohost').value=selected;
}
async function submitEventCreation(e){
  e.preventDefault();
  const raw=$('eventCreateAttendees').value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean);
  const attendees=raw.map(value=>value.startsWith('@')?{robloxUsername:value.slice(1).trim()}:{discordId:value});
  if(!attendees.length){$('eventCreateStatus').textContent='Add at least one attendee.';return}
  const eventTypeKey=$('eventCreateType').value,proofUrl=$('eventCreateProof').value.trim();
  if(!eventTypeKey||!proofUrl){$('eventCreateStatus').textContent='Select an event type and provide a proof URL.';return}
  const cohostId=$('eventCreateCohost').value;
  const payload={eventTypeKey,attendees,cohost:cohostId?{discordId:cohostId}:null,proofUrl,notes:$('eventCreateNotes').value.trim()};
  const submit=$('eventCreateSubmit');submit.disabled=true;submit.textContent='Submitting…';$('eventCreateStatus').textContent='Validating and submitting event…';
  try{
    const created=await api('/events',{method:'POST',body:JSON.stringify(payload)});
    $('eventCreateForm').reset();$('eventCreatePanel').hidden=true;
    $('eventStatusFilter').value='ANY';document.querySelectorAll('[data-event-status]').forEach(x=>x.classList.toggle('active',x.dataset.eventStatus==='ANY'));
    await loadEvents(1);toast('Event submitted successfully. Status: '+(created.status||created.event?.status||'submitted')+'.');
    if(created.id)await openEventDetail(created.id);else if(created.event?.id)await openEventDetail(created.event.id);
  }catch(err){$('eventCreateStatus').textContent=err.message;toast(err.message)}
  finally{submit.disabled=false;submit.textContent='Submit event'}
}
function eventCan(action){return state.permissions.has('events.'+action)}
function renderEventRows(rows){
  $('eventsRows').innerHTML=rows.length?rows.map(e=>{
    const host=e.host_roblox_username||e.host_discord_username||e.host_discord_id||'Unknown host';
    const actions=['<button type="button" class="btn btn-quiet btn-small" data-event-view="'+esc(e.id)+'">View record</button>'];
    if(e.status==='PENDING'&&eventCan('approve'))actions.push('<button type="button" class="btn btn-primary btn-small" data-event-approve="'+esc(e.id)+'">Approve</button>');
    if(e.status==='PENDING'&&eventCan('reject'))actions.push('<button type="button" class="btn btn-danger btn-small" data-event-reject="'+esc(e.id)+'">Reject</button>');
    return '<tr><td>'+dateFmt(e.created_at)+'</td><td><strong>'+esc(e.event_type_key||'—')+'</strong></td><td>'+esc(host)+'</td><td>'+num(e.attendeeEntries?.length||0)+'</td><td>'+statusBadge(e.status)+'</td><td class="event-row-actions">'+actions.join('')+'</td></tr>';
  }).join(''):'<tr><td colspan="6" class="empty-cell">No events match the selected view and filters.</td></tr>';
}
async function loadEvents(page=state.eventPage){
  $('eventCreateToggle').hidden=!eventCan('create');
  const query=new URLSearchParams({page:String(page),pageSize:'15',status:$('eventStatusFilter').value});
  const host=$('eventHostFilter').value.trim(),from=$('eventFromFilter').value,to=$('eventToFilter').value;
  if(host)query.set('hostDiscordId',host);
  if(from)query.set('from',new Date(from+'T00:00:00').toISOString());
  if(to)query.set('to',new Date(new Date(to+'T00:00:00').getTime()+86400000).toISOString());
  $('eventsRows').innerHTML='<tr><td colspan="6" class="empty-cell">Loading event records…</td></tr>';
  try{
    const d=await api('/events?'+query.toString()),rows=d.items||[];
    state.eventPage=d.page||page;state.eventTotal=d.total||0;renderEventRows(rows);
    const pages=d.totalPages||Math.max(1,Math.ceil(state.eventTotal/15));
    $('eventsCount').textContent=state.eventTotal.toLocaleString('en-IN')+' matching events';
    $('eventsPageInfo').textContent='Page '+state.eventPage+' of '+pages;
    $('eventViewHint').textContent=$('eventStatusFilter').value==='ANY'?'Showing all event records':'Showing '+$('eventStatusFilter').value.toLowerCase()+' events';
    $('eventsPrev').disabled=state.eventPage<=1;$('eventsNext').disabled=state.eventPage>=pages;
  }catch(err){
    $('eventsRows').innerHTML='<tr><td colspan="6" class="empty-cell">'+esc(err.message)+'</td></tr>';
    $('eventsCount').textContent='Unable to load events';$('eventViewHint').textContent='Check access or connection';
    $('eventsPageInfo').textContent='Page —';$('eventsPrev').disabled=true;$('eventsNext').disabled=true;
  }
}
async function openEventDetail(id){
  $('eventDetailPanel').hidden=false;$('eventDetailTitle').textContent='Loading event…';
  $('eventDetailSubtitle').textContent='Retrieving the full event record.';
  $('eventDecisionArea').innerHTML='';$('eventAttendeeList').innerHTML='<span class="empty-cell">Loading attendees…</span>';
  try{
    const e=await api('/events/'+encodeURIComponent(id));
    $('eventDetailTitle').textContent=(e.event_type_key||'Event')+' · #'+e.id;
    $('eventDetailSubtitle').textContent='Submitted '+dateFmt(e.created_at);
    $('eventDetailStatus').innerHTML=statusBadge(e.status);
    $('eventDetailHost').textContent=[e.host_roblox_username,e.host_discord_username,e.host_discord_id].filter(Boolean).join(' · ')||'Unknown';
    $('eventDetailCohost').textContent=[e.cohost_discord_username,e.cohost_discord_id].filter(Boolean).join(' · ')||'—';
    $('eventDetailDate').textContent=dateFmt(e.created_at);$('eventDetailNotes').textContent=e.notes||'No notes supplied.';
    const proof=$('eventDetailProof');
    if(e.proof_url){proof.href=e.proof_url;proof.textContent=e.proof_url;proof.hidden=false}
    else{proof.removeAttribute('href');proof.textContent='No evidence link supplied'}
    const attendees=e.attendeeEntries||[];
    $('eventAttendeeCount').textContent=attendees.length+' attendee'+(attendees.length===1?'':'s');
    $('eventAttendeeList').innerHTML=attendees.length?attendees.map((a,i)=>'<div class="event-attendee"><span class="event-attendee-number">'+String(i+1).padStart(2,'0')+'</span><span><strong>'+esc(a.robloxUsername||a.discordId||'Unknown member')+'</strong><small>'+esc(a.discordId||'No Discord ID')+'</small></span><span class="event-verified '+(a.isVerified?'verified':'unverified')+'">'+(a.isVerified?'Verified':'Unverified')+'</span></div>').join(''):'<span class="empty-cell">No attendees listed.</span>';
    const controls=[];
    if(e.status==='PENDING'&&eventCan('approve'))controls.push('<button class="btn btn-primary" data-event-approve="'+esc(e.id)+'">Approve event</button>');
    if(e.status==='PENDING'&&eventCan('reject'))controls.push('<button class="btn btn-danger" data-event-reject="'+esc(e.id)+'">Reject event</button>');
    if((e.status==='PENDING'||e.status==='APPROVED')&&eventCan('cancel'))controls.push('<button class="btn btn-quiet" data-event-cancel="'+esc(e.id)+'">Cancel event</button>');
    $('eventDecisionArea').innerHTML=controls.length?'<span>AVAILABLE ACTIONS</span><div>'+controls.join('')+'</div>':'<span>No further actions available for your permissions or this event status.</span>';
    $('eventDetailPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }catch(err){$('eventDetailTitle').textContent='Unable to load event';$('eventDetailSubtitle').textContent=err.message}
}
async function performEventAction(action,id){
  if(action==='approve'&&!confirm('Approve this event? Attendance will be credited to verified attendees.'))return;
  let reason=null;
  if(action==='reject'){reason=prompt('Enter the reason for rejecting this event:');if(reason===null)return;if(reason.trim().length<3){toast('A rejection reason of at least 3 characters is required.');return}}
  if(action==='cancel'){reason=prompt('Reason for cancelling this event (optional):');if(reason===null)return;if(!confirm('Cancel this event? Approved attendance will be reversed.'))return}
  try{
    await api('/events/'+encodeURIComponent(id)+'/'+action,{method:'POST',...(reason!==null?{body:JSON.stringify({reason:reason.trim()})}:{})});
    toast('Event '+(action==='approve'?'approved':action==='reject'?'rejected':'cancelled')+' successfully.');
    $('eventDetailPanel').hidden=true;await loadEvents(state.eventPage);
  }catch(err){toast(err.message)}
}
function localDateInput(date){const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,'0'),d=String(date.getDate()).padStart(2,'0');return y+'-'+m+'-'+d}
function attendanceAnalyticsRange(){
  const from=$('attendanceAnalyticsFrom').value,to=$('attendanceAnalyticsTo').value;
  if(from&&to&&from>to)throw new Error('Analytics start date must be on or before the end date.');
  const params=new URLSearchParams();
  if(from)params.set('from',new Date(from+'T00:00:00').toISOString());
  if(to){const end=new Date(to+'T00:00:00');end.setDate(end.getDate()+1);params.set('to',end.toISOString())}
  return params.toString();
}
async function loadAttendanceInsights(){
  const range=attendanceAnalyticsRange(),suffix=range?'&'+range:'';
  const [total,leaders,types,weeks]=await Promise.all([
    api('/attendance/stats?mode=total'+suffix),
    api('/attendance/stats?mode=byUser&limit=8'+suffix),
    api('/attendance/stats?mode=byType'+suffix),
    api('/attendance/stats?mode=byWeek&limit=12'+suffix)
  ]);
  const top=(leaders.rows||[]),byType=(types.rows||[]),trend=(weeks.rows||[]);
  $('attendanceInsightTotal').textContent=num(total.total);
  const leader=top[0];$('attendanceInsightLeader').textContent=leader?.discordId||'—';$('attendanceInsightLeaderCount').textContent=leader?num(leader.count)+' active records':'No attendance in this range';
  const leadingType=[...byType].sort((a,b)=>Number(b.count)-Number(a.count))[0];
  $('attendanceInsightType').textContent=leadingType?String(leadingType._id||'Unknown').replaceAll('_',' '):'—';$('attendanceInsightTypeCount').textContent=leadingType?num(leadingType.count)+' active records':'No event type data';
  $('attendanceTopMembers').innerHTML=top.length?top.map((x,i)=>'<tr><td><strong>#'+(i+1)+'</strong></td><td>'+esc(x.discordId||'—')+'</td><td class="right"><strong>'+num(x.count)+'</strong></td></tr>').join(''):'<tr><td colspan="3" class="empty-cell">No attendance found in this date range.</td></tr>';
  const orderedWeeks=[...trend].reverse();
  $('attendanceTrendEmpty').style.display=orderedWeeks.length?'none':'grid';
  if(orderedWeeks.length)chart('attendanceTrendChart','line',{labels:orderedWeeks.map(x=>'W'+String(x._id?.week??'').padStart(2,'0')+' '+String(x._id?.year??'')),datasets:[{label:'Attendance',data:orderedWeeks.map(x=>Number(x.count)||0),borderColor:'#c65b62',backgroundColor:'rgba(198,91,98,.14)',fill:true,tension:.32,pointRadius:3}]},{scales:{x:{ticks:{color:'#aaa6af'},grid:{color:'rgba(255,255,255,.04)'}},y:{beginAtZero:true,ticks:{precision:0,color:'#aaa6af'},grid:{color:'rgba(255,255,255,.06)'}}}});
  else{state.charts.attendanceTrendChart?.destroy();delete state.charts.attendanceTrendChart}
  $('attendanceTypeEmpty').style.display=byType.length?'none':'grid';
  if(byType.length)chart('attendanceTypeChart','bar',{labels:byType.map(x=>String(x._id||'Unknown').replaceAll('_',' ')),datasets:[{label:'Attendance',data:byType.map(x=>Number(x.count)||0),backgroundColor:'rgba(166,55,64,.78)',borderColor:'#c65b62',borderWidth:1,borderRadius:5}]},{indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,ticks:{precision:0,color:'#aaa6af'},grid:{color:'rgba(255,255,255,.06)'}},y:{ticks:{color:'#d5d0d4'},grid:{display:false}}}});
  else{state.charts.attendanceTypeChart?.destroy();delete state.charts.attendanceTypeChart}
}
async function loadAttendance(page=state.attendancePage){
  const query=new URLSearchParams({page:String(page),pageSize:'15'});
  const search=$('attendanceSearch').value.trim(),type=$('attendanceEventType').value.trim(),from=$('attendanceFrom').value,to=$('attendanceTo').value;
  if(search)query.set('userDiscordId',search);if(type)query.set('eventTypeKey',type);if(from)query.set('from',from);if(to)query.set('to',to);
  const view=$('attendanceStatusFilter').value;
  if(view==='ACTIVE')query.set('active','true');else if(view==='INACTIVE')query.set('active','false');else query.set('includeInactive','true');
  $('attendanceRows').innerHTML='<tr><td colspan="6" class="empty-cell">Loading attendance records…</td></tr>';
  try{
    const d=await api('/attendance?'+query.toString()),rows=d.items||[];
    state.attendancePage=Number(d.page||page);state.attendanceTotal=Number(d.total||0);state.attendanceTotalPages=Number(d.totalPages||Math.max(1,Math.ceil(state.attendanceTotal/15)));
    $('attendanceRows').innerHTML=rows.length?rows.map(a=>{
      const active=a.active===true,source=a.status==='MANUAL_ADDED'?'Manual addition':a.status==='MANUAL_REMOVED'?'Manual removal':'Event attendance';
      const note=a.reason||'—',actor=active?(a.added_by?'Added by '+a.added_by:'—'):(a.removed_by?'Removed by '+a.removed_by:'—');
      return '<tr><td><strong>'+dateTimeFmt(a.event_at)+'</strong><small class="attendance-subline">Record #'+esc(a.id)+'</small></td><td><strong>'+esc(a.discord_id||'—')+'</strong></td><td>'+esc(a.event_type_key||'—')+'</td><td>'+statusBadge(active?'ACTIVE':(a.status||'INACTIVE'))+'</td><td><span class="attendance-source">'+esc(source)+'</span><small class="attendance-subline">'+esc(actor)+'</small></td><td class="attendance-note">'+esc(note)+'</td></tr>';
    }).join(''):'<tr><td colspan="6" class="empty-cell">No attendance records match these filters.</td></tr>';
    $('attendanceCount').textContent=state.attendanceTotal.toLocaleString('en-IN')+' records · Page '+state.attendancePage+' of '+state.attendanceTotalPages;
    $('attendanceResultTotal').textContent=state.attendanceTotal.toLocaleString('en-IN');$('attendancePagePosition').textContent=state.attendancePage+' / '+state.attendanceTotalPages;
    $('attendanceViewLabel').textContent=view==='ANY'?'All records':view==='ACTIVE'?'Active':'Removed';$('attendanceFilterCaption').textContent=[search?'Member filtered':'All members',type?'Event type filtered':'All event types',from||to?'Date range applied':'All dates'].join(' · ');
    $('attendancePrev').disabled=state.attendancePage<=1;$('attendanceNext').disabled=state.attendancePage>=state.attendanceTotalPages;
  }catch(err){$('attendanceRows').innerHTML='<tr><td colspan="6" class="empty-cell">'+esc(err.message)+'</td></tr>';throw err}
}

async function loadMembers(page=state.memberPage){
  const query=new URLSearchParams({page:String(page),pageSize:'15',status:$('memberStatus').value});
  const search=$('memberSearch').value.trim();if(search)query.set('search',search);
  const quota=$('memberQuota').value,role=$('memberRole').value.trim(),strikes=$('memberStrikes').value,leave=$('memberLeave').value;
  if(quota)query.set('quotaCategory',quota);if(role)query.set('roleKey',role);
  if(strikes!=='')query.set('hasStrikes',strikes);if(leave!=='')query.set('onLeave',leave);
  $('memberDirectoryRows').innerHTML='<tr><td colspan="7" class="empty-cell">Loading personnel records…</td></tr>';
  try{
    const body=await api('/members?'+query.toString()),rows=body.items||[];
    state.memberPage=Number(body.page||page);state.memberTotal=Number(body.total||0);state.memberTotalPages=Number(body.totalPages||Math.max(1,Math.ceil(state.memberTotal/15)));
    $('memberDirectoryRows').innerHTML=rows.length?rows.map(u=>{
      const roles=(u.roles||[]).map(r=>r.name||r.key).join(', ')||'No roles';
      const name=u.roblox_display_name||u.roblox_username||'Not linked';
      const discord=u.discord_username||u.discord_id||'—';
      return '<tr><td><strong class="member-name">'+esc(name)+'</strong><small class="member-subline">'+(u.roblox_username?'@'+esc(u.roblox_username):'Roblox not linked')+'</small></td><td><strong>'+esc(discord)+'</strong><small class="member-subline">'+esc(u.discord_id||'')+'</small></td><td>'+esc(u.roblox_rank_name||'Unranked')+'</td><td><div class="member-role-list">'+(u.roles||[]).slice(0,3).map(r=>'<span>'+esc(r.name||r.key)+'</span>').join('')+((u.roles||[]).length>3?'<span>+'+((u.roles||[]).length-3)+'</span>':'')+(!(u.roles||[]).length?'<span class="muted-dash">No roles</span>':'')+'</div></td><td>'+esc(u.quota_category||'NONE')+(u.quota_exempt?'<small class="member-subline">Exempt</small>':'')+'</td><td>'+statusBadge(u.status)+'</td><td><button class="btn btn-quiet btn-small" data-member-view="'+esc(u.discord_id)+'">View file</button></td></tr>';
    }).join(''):'<tr><td colspan="7" class="empty-cell">No members match these filters. Try widening the search or resetting filters.</td></tr>';
    $('memberDirectoryCount').textContent=state.memberTotal.toLocaleString('en-IN')+' members · Page '+state.memberPage+' of '+state.memberTotalPages;
    $('memberResultTotal').textContent=state.memberTotal.toLocaleString('en-IN');$('memberPagePosition').textContent=state.memberPage+' / '+state.memberTotalPages;
    const active=[$('memberStatus').value!=='ANY',!!quota,!!role,strikes!=='',leave!=='' ,!!search].filter(Boolean).length;
    $('memberActiveFilters').textContent=String(active);$('memberFilterCaption').textContent=active? 'Filters applied to roster':'All personnel';
    $('memberPrev').disabled=state.memberPage<=1;$('memberNext').disabled=state.memberPage>=state.memberTotalPages;
  }catch(err){$('memberDirectoryRows').innerHTML='<tr><td colspan="7" class="empty-cell">'+esc(err.message)+'</td></tr>';throw err}
}
async function openMemberProfile(discordId){
  $('memberProfilePanel').hidden=false;$('memberProfileTitle').textContent='Loading personnel file…';$('memberProfileSubtitle').textContent=discordId;$('memberProfileBody').innerHTML='<div class="empty-cell">Loading profile and service history…</div>';
  $('memberProfilePanel').scrollIntoView({behavior:'smooth',block:'start'});
  try{
    const [profile,history]=await Promise.all([api('/members/'+encodeURIComponent(discordId)),api('/members/'+encodeURIComponent(discordId)+'/history?limit=30')]);
    const u=profile.user||{},events=history.events||[];
    $('memberProfileTitle').textContent=u.roblox_display_name||u.roblox_username||u.discord_username||discordId;
    $('memberProfileSubtitle').textContent='Discord ID '+(u.discord_id||discordId)+' · '+(u.roblox_username?'@'+u.roblox_username:'Roblox account not linked');
    const roles=(profile.roles||[]).map(r=>'<span class="member-profile-chip">'+esc(r.name||r.key)+'</span>').join('')||'<span class="muted-dash">No assigned database roles</span>';
    const metrics=[['ACTIVE STRIKES',profile.activeStrikes||0],['ACTIVE NOTICES',(profile.activeNotices||[]).length],['LEAVE STATUS',profile.activeLeave?'On leave':'Available'],['QUOTA CATEGORY',u.quota_category||'NONE']];
    const metricHtml=metrics.map(([label,value])=>'<div class="member-profile-metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>').join('');
    const timeline=events.length?events.map(e=>{const d=e.data||{};const desc=d.reason||d.event_type_name||d.eventTypeName||d.rank_name||d.roblox_rank_name||d.status||'Record updated';return '<div class="member-timeline-item"><i></i><div><strong>'+esc(String(e.kind||'activity').replaceAll('_',' '))+'</strong><p>'+esc(desc)+'</p><small>'+esc(dateTimeFmt(e.at))+'</small></div></div>'}).join(''):'<div class="empty-cell">No historical activity is available.</div>';
    $('memberProfileBody').innerHTML='<div class="member-profile-metrics">'+metricHtml+'</div><div class="member-profile-section"><h4>Database roles</h4><div class="member-profile-chips">'+roles+'</div></div><div class="member-profile-columns"><section class="member-profile-section"><h4>Account details</h4><dl class="member-profile-details"><dt>Discord username</dt><dd>'+esc(u.discord_username||'—')+'</dd><dt>Discord ID</dt><dd>'+esc(u.discord_id||'—')+'</dd><dt>Roblox username</dt><dd>'+esc(u.roblox_username||'—')+'</dd><dt>Roblox rank</dt><dd>'+esc(u.roblox_rank_name||'—')+'</dd><dt>Member status</dt><dd>'+statusBadge(u.status)+'</dd><dt>Joined</dt><dd>'+esc(dateTimeFmt(u.joined_at))+'</dd><dt>Quota exemption</dt><dd>'+esc(u.quota_exempt?'Yes':'No')+'</dd><dt>Exemption reason</dt><dd>'+esc(u.quota_exempt_reason||'—')+'</dd></dl></section><section class="member-profile-section"><h4>Service history</h4><div class="member-timeline">'+timeline+'</div></section></div>';
  }catch(err){$('memberProfileBody').innerHTML='<div class="empty-cell">'+esc(err.message)+'</div>'}
}




async function loadRemovals(page=1){
  state.removalPage=page;
  const params=new URLSearchParams({page:String(page),pageSize:'20'});
  const d=await api('/removals?'+params.toString());
  const rows=d.items||[];
  state.removalTotal=Number(d.total||0);
  $('removalRows').innerHTML=rows.length?rows.map(r=>'<tr><td>'+esc(r.discord_id||'—')+'</td><td>'+esc(r.reason||'—')+'</td><td>'+esc(r.description||'—')+'</td><td>'+num(r.strike_count)+' / '+num(r.strike_threshold)+'</td><td>'+dateFmt(r.created_at)+'</td><td>'+statusBadge(r.status||'PENDING')+'</td><td>'+(state.permissions.has('removal.approve')?'<button class="btn btn-primary btn-small" data-approve-removal="'+esc(r.id)+'">Approve</button> ':'')+(state.permissions.has('removal.dismiss')?'<button class="btn btn-quiet btn-small" data-dismiss-removal="'+esc(r.id)+'">Dismiss</button>':'')+'</td></tr>').join(''):'<tr><td colspan="7" class="empty-cell">No pending removal requests.</td></tr>';
  const pages=Math.max(1,Number(d.totalPages||1));
  $('removalCount').textContent=state.removalTotal+' pending request(s)';
  $('removalPrev').disabled=state.removalPage<=1;
  $('removalNext').disabled=state.removalPage>=pages;
}

async function submitCreateRole(e){
 e.preventDefault();$('roleCreateStatus').textContent='Creating role…';
 const permissions=selectedPermissions('newRolePermissionPicker');
 try{await api('/roles',{method:'POST',body:JSON.stringify({key:$('newRoleKey').value.trim(),name:$('newRoleName').value.trim(),description:$('newRoleDescription').value.trim(),priority:Number($('newRolePriority').value),quotaCategory:$('newRoleQuota').value,permissions})});$('roleCreateStatus').textContent='Role created.';$('roleCreateForm').reset();if(state.permissions.has('roles.view'))await loadRoles()}
 catch(err){$('roleCreateStatus').textContent=err.message}
}
async function submitEditRole(e){
 e.preventDefault();$('roleEditStatus').textContent='Saving role…';
 const body={};if($('editRoleName').value.trim())body.name=$('editRoleName').value.trim();if($('editRoleDescription').value.trim())body.description=$('editRoleDescription').value.trim();if($('editRolePriority').value!=='')body.priority=Number($('editRolePriority').value);if($('editRoleQuota').value)body.quotaCategory=$('editRoleQuota').value;const activeChoice=$('editRoleActive').value;if(activeChoice!=='')body.active=activeChoice==='true';if($('replaceRolePermissions').checked)body.permissions=selectedPermissions('editRolePermissionPicker');
 try{await api('/roles/'+encodeURIComponent($('editRoleKey').value.trim()),{method:'PATCH',body:JSON.stringify(body)});$('roleEditStatus').textContent='Role updated.';if(state.permissions.has('roles.view'))await loadRoles()}
 catch(err){$('roleEditStatus').textContent=err.message}
}

function setRoleWorkspaceTab(tab){
 const allowed={
  catalogue:state.permissions.has('roles.view'),
  create:state.permissions.has('roles.create'),
  edit:state.permissions.has('roles.edit'),
  assign:state.permissions.has('roles.assign'),
  permissions:state.permissions.has('roles.view')||state.permissions.has('roles.create')||state.permissions.has('roles.edit')
 };
 const target=allowed[tab]?tab:(Object.keys(allowed).find(key=>allowed[key])||'catalogue');
 document.querySelectorAll('[data-role-panel]').forEach(panel=>{panel.style.display=panel.dataset.rolePanel===target?'block':'none'});
 document.querySelectorAll('[data-role-tab]').forEach(button=>{const active=button.dataset.roleTab===target;button.classList.toggle('active',active);button.setAttribute('aria-selected',active?'true':'false')});
}
function selectedPermissions(id){return [...document.querySelectorAll('#'+id+' input[data-permission]:checked')].map(x=>x.dataset.permission)}
function updatePermissionPicker(id){const root=$(id);if(!root)return;const n=selectedPermissions(id).length;root.querySelector('.picker-count').textContent=n+' selected';root.querySelector('.permission-picker-trigger').firstChild.textContent=n?n+' permissions selected':'Choose permissions '}
function renderPermissionPicker(id){const root=$(id);if(!root)return;const selected=new Set(selectedPermissions(id));const groups={};state.permissionCatalogue.forEach(p=>(groups[p.category||'Other']??=[]).push(p));root.querySelector('.permission-options').innerHTML=Object.entries(groups).map(([cat,items])=>'<div class="permission-option-group"><strong>'+esc(cat)+'</strong>'+items.map(p=>'<label class="permission-option"><input type="checkbox" data-permission="'+esc(p.key)+'" '+(selected.has(p.key)?'checked':'')+'><span><b>'+esc(p.label||p.key)+'</b><code>'+esc(p.key)+'</code></span></label>').join('')+'</div>').join('');updatePermissionPicker(id)}
function renderPermissionCatalogue(){const groups={};state.permissionCatalogue.forEach(p=>(groups[p.category||'Other']??=[]).push(p));$('permissionGroups').innerHTML=Object.entries(groups).map(([category,items])=>'<div class="permission-group"><strong>'+esc(category)+'</strong><div>'+items.map(p=>'<span title="'+esc(p.description||'')+'"><code>'+esc(p.key)+'</code></span>').join('')+'</div></div>').join('')}
async function loadPermissionCatalogue(){const d=await api('/permissions');state.permissionCatalogue=d.permissions||[];renderPermissionPicker('newRolePermissionPicker');renderPermissionPicker('editRolePermissionPicker');renderPermissionCatalogue()}
async function loadRoles(){
  const d=await api('/roles');const roles=d.items||[],permissions=state.permissionCatalogue.length?state.permissionCatalogue:(d.permissions||[]);
  $('roleTabCount').textContent=String(roles.length);$('roleRows').innerHTML=roles.length?roles.map(r=>'<tr><td>'+esc(r.name)+'</td><td><code>'+esc(r.key)+'</code></td><td>'+num(r.priority)+'</td><td>'+esc(r.quota_category||r.quotaCategory||'NONE')+'</td><td>'+(r.is_permanent?'Permanent':r.is_deletable?'Custom':'Protected')+'</td><td>'+esc((r.permissions||[]).join(', ')||'—')+'</td></tr>').join(''):'<tr><td colspan="6" class="empty-cell">No roles configured.</td></tr>';
  if(!state.permissionCatalogue.length)state.permissionCatalogue=permissions;renderPermissionCatalogue();
}
async function submitRoleAction(remove=false){
  $('roleActionStatus').textContent=remove?'Removing role…':'Assigning role…';
  const body={discordId:$('roleTarget').value.trim(),roleKey:$('roleKey').value.trim(),reason:$('roleReason').value.trim()||null};
  try{const result=await api(remove?'/roles/remove':'/roles/assign',{method:'POST',body:JSON.stringify(body)});$('roleActionStatus').textContent=remove?(result.removed?'Role removed.':'No active assignment was found.'):(result.assigned?'Role assigned.':'Role was already assigned.')}
  catch(err){$('roleActionStatus').textContent=err.message}
}

async function loadNotices(page=state.noticePage||1){
  const q=new URLSearchParams({page:String(page),pageSize:'15',status:$('noticeStatusFilter').value});
  const discordId=$('noticeDiscordFilter').value.trim(),type=$('noticeTypeFilter').value;
  if(discordId)q.set('discordId',discordId);if(type)q.set('type',type);
  const d=await api('/notices?'+q.toString()),rows=d.items||[];state.noticePage=d.page||page;state.noticeTotal=d.total||0;
  $('noticeRows').innerHTML=rows.length?rows.map(n=>{
    const validity=dateTimeFmt(n.start_at)+' <span class="leave-period-separator">to</span> '+(n.end_at?dateTimeFmt(n.end_at):'No end date');
    const detail=esc(n.reason||'—')+(n.notes?'<small>'+esc(n.notes)+'</small>':'');
    const action=n.status==='ACTIVE'&&state.permissions.has('notice.manage')?'<button class="btn btn-quiet btn-small" data-cancel-notice="'+esc(n.id)+'">Cancel notice</button>':'<span class="muted-dash">—</span>';
    return '<tr><td><strong class="record-primary">'+esc(n.discord_id||'—')+'</strong></td><td>'+esc((n.type||'—').replaceAll('_',' '))+'</td><td class="leave-reason-cell">'+detail+'</td><td class="leave-period-cell">'+validity+'</td><td>'+(n.grants_quota_exemption?'<span class="exemption-yes">Granted</span>':'No')+'</td><td>'+statusBadge(n.status)+'</td><td>'+action+'</td></tr>';
  }).join(''):'<tr><td colspan="7" class="empty-cell">No notices match these filters.</td></tr>';
  const pages=Math.max(1,Math.ceil(state.noticeTotal/15));$('noticeCount').textContent=state.noticeTotal.toLocaleString('en-IN')+' notices · Page '+state.noticePage+' of '+pages;$('noticePrev').disabled=state.noticePage<=1;$('noticeNext').disabled=state.noticePage>=pages;
}
async function submitNotice(e){
  e.preventDefault();
  const start=$('noticeStart').value,end=$('noticeEnd').value;
  if(start&&end&&new Date(end)<=new Date(start)){$('noticeCreateStatus').textContent='The end date must be later than the effective date.';return}
  $('noticeCreateStatus').textContent='Issuing notice…';
  try{
    const body={targetDiscordId:$('noticeTarget').value.trim(),type:$('noticeType').value,reason:$('noticeReason').value.trim(),grantsQuotaExemption:$('noticeExemption').checked,notes:$('noticeNotes').value.trim()};
    if(start)body.startAt=new Date(start).toISOString();if(end)body.endAt=new Date(end).toISOString();
    await api('/notices',{method:'POST',body:JSON.stringify(body)});
    $('noticeCreateStatus').textContent='Notice issued and added to the register.';
    $('noticeCreateForm').reset();$('noticeCreatePanel').style.display='none';
    if(state.permissions.has('notice.view'))await loadNotices(1);
  }catch(err){$('noticeCreateStatus').textContent=err.message}
}
function setStrikeWorkspaceTab(tab){
  const canLookup=state.permissions.has('strikes.view'),canIssue=state.permissions.has('strikes.issue');
  const selected=(tab==='issue'&&canIssue)?'issue':(canLookup?'lookup':'issue');
  document.querySelectorAll('[data-strike-tab]').forEach(button=>button.classList.toggle('active',button.dataset.strikeTab===selected));
  $('strikeLookupPanel').style.display=selected==='lookup'&&canLookup?'block':'none';
  $('strikeIssuePanel').style.display=selected==='issue'&&canIssue?'block':'none';
}
function setStrikeRecordTab(tab){
  document.querySelectorAll('[data-strike-record-tab]').forEach(button=>button.classList.toggle('active',button.dataset.strikeRecordTab===tab));
  document.querySelectorAll('[data-strike-record-panel]').forEach(panel=>{const active=panel.dataset.strikeRecordPanel===tab;panel.hidden=!active;panel.classList.toggle('active',active)});
}
async function loadStrikes(){
  const discordId=$('strikeDiscordFilter').value.trim();if(!discordId){toast('Enter a Discord ID first.');return}
  try{const [active,history]=await Promise.all([api('/strikes/'+encodeURIComponent(discordId)),api('/strikes/'+encodeURIComponent(discordId)+'/history?limit=50')]);
    $('activeStrikeRows').innerHTML=active.length?active.map(s=>'<tr><td>'+dateFmt(s.issued_at)+'</td><td>'+esc(s.type||'—')+'</td><td>'+esc(s.reason||'—')+'</td><td>'+statusBadge(s.status||'ACTIVE')+'</td><td>'+(state.permissions.has('strikes.remove')?'<button class="btn btn-quiet btn-small" data-remove-strike="'+esc(s.id)+'">Remove</button>':'—')+(state.permissions.has('strikes.manage')?' <button class="btn btn-quiet btn-small" data-recover-strike="'+esc(s.id)+'">Recover</button>':'')+'</td></tr>').join(''):'<tr><td colspan="5" class="empty-cell">No active strikes.</td></tr>';
    $('strikeHistoryRows').innerHTML=history.length?history.map(s=>'<tr><td>'+dateFmt(s.issued_at)+'</td><td>'+esc(s.type||'—')+'</td><td>'+esc(s.reason||'—')+'</td><td>'+esc(s.status||'—')+'</td><td>'+esc(s.resolution_reason||'—')+'</td></tr>').join(''):'<tr><td colspan="5" class="empty-cell">No strike history.</td></tr>';
  }catch(err){$('activeStrikeRows').innerHTML='<tr><td colspan="5" class="empty-cell">'+esc(err.message)+'</td></tr>'}
}
async function submitStrike(e){e.preventDefault();$('strikeIssueStatus').textContent='Issuing strike…';try{await api('/strikes/issue',{method:'POST',body:JSON.stringify({targetDiscordId:$('strikeTarget').value.trim(),reason:$('strikeReason').value.trim()})});$('strikeIssueStatus').textContent='Strike issued.';$('strikeIssueForm').reset();if($('strikeDiscordFilter').value.trim()===$('strikeTarget').value.trim())await loadStrikes()}catch(err){$('strikeIssueStatus').textContent=err.message}}

async function loadAudit(){try{const d=await api('/audit?page=1&pageSize=8');const rows=d.items||[];$('auditTable').innerHTML=rows.length?rows.map(x=>'<tr><td>'+dateFmt(x.created_at)+'</td><td>'+esc(x.actor_id||'System')+'</td><td>'+esc(x.action||'—')+'</td><td>'+esc(x.category||'—')+'</td></tr>').join(''):'<tr><td colspan="4" class="empty-cell">No audit activity.</td></tr>'}catch(e){$('auditTable').innerHTML='<tr><td colspan="4" class="empty-cell">'+esc(e.message)+'</td></tr>'}}
async function loadReports(page=state.reportPage||1){
  const q=new URLSearchParams({page:String(page),pageSize:'10'});const kind=$('reportKindFilter').value;if(kind)q.set('kind',kind);
  try{const d=await api('/reports?'+q.toString()),rows=d.items||[];state.reportPage=d.page||page;state.reportTotal=d.total||0;state.reportPages=d.totalPages||1;
    $('reportsTable').innerHTML=rows.length?rows.map(x=>'<tr><td><strong>'+esc(x.label||((x.kind||'').toLowerCase()+' report'))+'</strong><small class="report-subline">'+esc(x.kind||'REPORT')+'</small></td><td>'+dateFmt(x.period_start)+' – '+dateFmt(x.period_end)+'</td><td>'+dateFmt(x.generated_at)+'</td><td>'+esc(x.generated_by||'System')+'</td><td>'+statusBadge('GENERATED')+'</td><td><button class="btn btn-primary btn-small" data-report-view="'+esc(x.id)+'">View report</button></td></tr>').join(''):'<tr><td colspan="6" class="empty-cell">No saved reports for this filter.</td></tr>';
    $('reportsCount').textContent=state.reportTotal.toLocaleString('en-IN')+' saved reports';$('reportsPageLabel').textContent='Page '+state.reportPage+' of '+state.reportPages;$('reportsPrev').disabled=state.reportPage<=1;$('reportsNext').disabled=state.reportPage>=state.reportPages;
  }catch(e){$('reportsTable').innerHTML='<tr><td colspan="6" class="empty-cell">'+esc(e.message)+'</td></tr>';$('reportsCount').textContent='Unable to load reports'}
}
function reportMetric(label,value){return '<div class="report-metric"><span>'+esc(label)+'</span><strong>'+num(value)+'</strong></div>'}
function renderReportDetail(r){
  state.currentReport=r;
  const memberCounts=(r.sync_summary_json||{}).memberCounts||{};
  const summary=[['Total members',memberCounts.totalMemberCount??r.active_members],['Staff',memberCounts.staffCount],['Personnel',memberCounts.personnelCount],['Events',r.total_events],['Attendance',r.total_attendance],['New strikes',r.new_strikes],['Recovered strikes',r.recovered_strikes],['Pending removals',r.pending_removals],['Active leaves',r.active_leaves],['Active notices',r.active_notices]];
  const byType=Array.isArray(r.events_by_type_json)?r.events_by_type_json:[];
  const hosts=Array.isArray(r.top_hosts_json)?r.top_hosts_json:[];
  const attendees=Array.isArray(r.top_attendees_json)?r.top_attendees_json:[];
  const sync=r.sync_summary_json||{};
  const quota=[['Staff completed',r.staff_completed],['Staff missed',r.staff_missed],['Low-rank completed',r.low_rank_completed],['Low-rank missed',r.low_rank_missed]];
  const rankTable=(items,title)=>'<section class="report-detail-section"><h3>'+title+'</h3>'+(items.length?'<div class="table-wrap"><table><thead><tr><th>RANK</th><th>MEMBER</th><th>COUNT</th></tr></thead><tbody>'+items.map((x,i)=>'<tr><td>#'+(i+1)+'</td><td>'+esc(x.discordId||x.discord_id||x.robloxUsername||'Unknown member')+'</td><td>'+num(x.count)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="report-empty">No ranked activity was recorded in this report.</p>')+'</section>';
  $('reportDetailTitle').textContent=r.label||((r.kind||'').toLowerCase()+' report');
  $('reportDetailSubtitle').textContent=(r.kind||'Report')+' · '+dateFmt(r.period_start)+' to '+dateFmt(r.period_end)+' · Generated '+dateFmt(r.generated_at);
  $('reportDetailBody').innerHTML='<section class="report-detail-section"><h3>Performance snapshot</h3><div class="report-metric-grid">'+summary.map(x=>reportMetric(x[0],x[1])).join('')+'</div></section>'+
    '<section class="report-detail-section"><h3>Quota results</h3><div class="report-metric-grid report-metric-grid-four">'+quota.map(x=>reportMetric(x[0],x[1])).join('')+'</div></section>'+
    '<section class="report-detail-section"><h3>Events by type</h3>'+(byType.length?'<div class="report-type-list">'+byType.map(x=>'<div><span>'+esc(x.typeKey||x._id||x.type||'Other')+'</span><strong>'+num(x.count)+'</strong></div>').join('')+'</div>':'<p class="report-empty">No event type breakdown was stored.</p>')+'</section>'+
    rankTable(hosts,'Top event hosts')+rankTable(attendees,'Top attendees')+
    '<section class="report-detail-section"><h3>Member synchronisation</h3><div class="report-metric-grid">'+[['Sync runs',sync.syncCount],['Members fetched',sync.membersFetched],['Members created',sync.membersCreated],['Members updated',sync.membersUpdated],['Rank changes',sync.rankChanges],['Members removed',sync.membersRemoved]].map(x=>reportMetric(x[0],x[1])).join('')+'</div></section>'+
    '<section class="report-detail-section"><h3>Report metadata</h3><dl class="report-metadata"><div><dt>Report ID</dt><dd>'+esc(r.id)+'</dd></div><div><dt>Generated by</dt><dd>'+esc(r.generated_by||'System')+'</dd></div><div><dt>Report key</dt><dd>'+esc(r.report_key||'Manual report')+'</dd></div><div><dt>Posted to Discord</dt><dd>'+((r.message_id&&r.channel_id)?'Yes':'No')+'</dd></div><div><dt>Discord channel</dt><dd>'+esc(r.channel_id||'—')+'</dd></div><div><dt>Discord message</dt><dd>'+esc(r.message_id||'—')+'</dd></div></dl></section>'+
    (r.rendered_payload_json?'<details class="report-payload"><summary>View stored Discord report payload</summary><pre>'+esc(JSON.stringify(r.rendered_payload_json,null,2))+'</pre></details>':'');
}
async function openReportDetail(id){
  $('reportDetailBackdrop').hidden=false;$('reportDetailBody').innerHTML='<div class="empty-cell">Loading full report…</div>';
  try{const r=await api('/reports/'+encodeURIComponent(id));renderReportDetail(r)}
  catch(e){$('reportDetailBody').innerHTML='<div class="empty-cell">'+esc(e.message)+'</div>'}
}

async function loadBlacklist(){
  const data=await api('/blacklist');
  state.blacklistEntries=Array.isArray(data)?data:(data.items||[]);
  renderBlacklist();
}
function renderBlacklist(){
  const q=($('blacklistSearch').value||'').trim().toLowerCase();
  const rows=state.blacklistEntries.filter(x=>[x.discord_id,x.discord_username,x.reason,x.added_by].some(v=>String(v||'').toLowerCase().includes(q)));
  $('blacklistTotal').textContent=num(state.blacklistEntries.length);
  $('blacklistUpdated').textContent=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
  $('blacklistCount').textContent=rows.length+' matching entries · '+state.blacklistEntries.length+' active total';
  $('blacklistRows').innerHTML=rows.length?rows.map(x=>'<tr><td><strong class="record-primary">'+esc(x.discord_username||'Unknown user')+'</strong></td><td><code>'+esc(x.discord_id)+'</code></td><td>'+esc(x.reason||'—')+'</td><td>'+dateTimeFmt(x.created_at)+'</td><td><code>'+esc(x.added_by||'—')+'</code></td><td><button class="btn btn-danger btn-small" data-blacklist-remove="'+esc(x.discord_id)+'">Remove</button></td></tr>').join(''):'<tr><td colspan="6" class="empty-cell">'+(state.blacklistEntries.length?'No entries match this search.':'There are no active blacklist entries.')+'</td></tr>';
}
async function submitBlacklistEntry(e){
  e.preventDefault();
  const discordId=$('blacklistDiscordId').value.trim(),reason=$('blacklistReason').value.trim();
  if(!/^\d{17,20}$/.test(discordId)){ $('blacklistFormStatus').textContent='Enter a valid 17–20 digit Discord ID.';return; }
  $('blacklistAddSubmit').disabled=true;$('blacklistFormStatus').textContent='Adding blacklist entry…';
  try{
    await api('/blacklist',{method:'POST',body:JSON.stringify({discordId,discordUsername:$('blacklistUsername').value.trim()||null,reason})});
    $('blacklistAddForm').reset();$('blacklistAddForm').hidden=true;$('blacklistFormStatus').textContent='';
    await loadBlacklist();toast('Blacklist entry added.');
  }catch(err){$('blacklistFormStatus').textContent=err.message;toast(err.message)}
  finally{$('blacklistAddSubmit').disabled=false}
}
async function removeBlacklistEntry(discordId){
  if(!window.confirm('Remove the active blacklist restriction for '+discordId+'?'))return;
  const reason=window.prompt('Reason for removing this blacklist entry (optional):');
  if(reason===null)return;
  try{await api('/blacklist/'+encodeURIComponent(discordId),{method:'DELETE',body:JSON.stringify({reason})});await loadBlacklist();toast('Blacklist entry removed.')}
  catch(err){toast(err.message)}
}

async function refresh(){if(!state.me)return;try{const tasks=[];if(state.permissions.has('statistics.view'))tasks.push(api('/overview?period='+state.period+'&asOf='+encodeURIComponent($('asOfDate').value)).then(renderOverview));else document.querySelectorAll('#activity,#members,#reports').forEach(x=>x.style.display='none');if(state.permissions.has('reports.view'))tasks.push(loadReports());else $('reports').style.display='none';if(state.permissions.has('audit.view'))tasks.push(loadAudit());else $('auditSection').style.display='none';await Promise.all(tasks);$('lastUpdated').textContent='Updated '+new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});$('dataStatus').innerHTML='<i></i> Authenticated data';$('connectionLabel').textContent='Discord connected'}catch(e){toast(e.message);$('dataStatus').classList.add('error')}}
function settingValueText(value){if(value===null||value===undefined)return 'Not set';if(typeof value==='boolean')return value?'Enabled':'Disabled';if(Array.isArray(value)||typeof value==='object')return JSON.stringify(value);return String(value)}
function renderBotSettings(payload){
 const groups=payload.groups||[],items=payload.settings||[],canEdit=state.permissions.has('settings.manage');
 $('botSettingsCount').textContent=String(items.length);$('botSettingsGroups').textContent=String(groups.length);$('botSettingsAccess').textContent=canEdit?'View + edit':'View only';
 $('botSettingsGroupNav').innerHTML=groups.map((g,i)=>'<button type="button" class="bot-settings-group'+(i===0?' active':'')+'" data-settings-group="'+esc(g.key)+'"><span>'+esc(g.label)+'</span><small>'+items.filter(x=>x.group===g.key).length+' settings</small></button>').join('');
 $('botSettingsContent').innerHTML=groups.map((g,i)=>{const rows=items.filter(x=>x.group===g.key);if(!rows.length)return '';return '<section class="panel bot-settings-group-panel'+(i===0?' active':'')+'" data-settings-panel="'+esc(g.key)+'"><header class="bot-settings-panel-head"><div><div class="eyebrow">BOT CONFIGURATION</div><h3>'+esc(g.label)+'</h3><p>'+rows.length+' configurable items</p></div><span class="panel-tag">'+esc(g.key.toUpperCase())+'</span></header><div class="bot-setting-list">'+rows.map(x=>{const fmt=x.format||'string',v=x.value;let control;if(fmt==='boolean')control='<label class="bot-setting-switch"><input type="checkbox" data-setting-input="'+esc(x.path)+'" '+(v?'checked':'')+' '+(canEdit?'':'disabled')+'><span></span><b>'+(v?'Enabled':'Disabled')+'</b></label>';else{const type=fmt.startsWith('number:')||fmt==='weekday'?'number':'text';control='<input class="bot-setting-input" type="'+type+'" data-setting-input="'+esc(x.path)+'" value="'+esc(v??'')+'" '+(type==='number'?'min="0" step="1"':'')+' '+(canEdit?'':'disabled')+'>'}return '<article class="bot-setting-row"><div class="bot-setting-description"><strong>'+esc(x.label)+'</strong><p>'+esc(x.description||'')+'</p><code>'+esc(x.path)+'</code><small class="bot-setting-current">Current: '+esc(settingValueText(v))+'</small></div><div class="bot-setting-control">'+control+(canEdit?'<div class="bot-setting-actions"><button type="button" class="btn btn-primary btn-small" data-setting-save="'+esc(x.path)+'">Save</button><button type="button" class="btn btn-quiet btn-small" data-setting-reset="'+esc(x.path)+'">Reset</button></div>':'')+'</div></article>'}).join('')+'</div></section>'}).join('');
 $('botSettingsNotice').textContent=canEdit?'Changes update the bot configuration and are recorded in the audit log.':'You have read-only access to bot settings.';
}
async function loadBotSettings(){ $('botSettingsNotice').textContent='Loading bot configuration…';try{renderBotSettings(await api('/settings'))}catch(e){$('botSettingsNotice').textContent='Unable to load bot settings: '+e.message;$('botSettingsContent').innerHTML='<div class="panel settings-empty"><h3>Settings could not be loaded</h3><p>'+esc(e.message)+'</p></div>'}}
function readBotSetting(path){const input=[...document.querySelectorAll('[data-setting-input]')].find(x=>x.dataset.settingInput===path);if(!input)throw new Error('Setting input not found');if(input.type==='checkbox')return input.checked;if(input.type==='number'){const n=Number(input.value);if(!Number.isInteger(n)||n<0)throw new Error('Enter a non-negative whole number');if(path==='quotas.weekStartsOn'&&n>6)throw new Error('Week start must be between 0 and 6');return n}const value=input.value.trim();if(!value&&(path.startsWith('channels.')||path==='reports.cronOverride'))return null;return value}
async function saveBotSetting(path){try{$('botSettingsNotice').textContent='Saving '+path+'…';await api('/settings',{method:'PATCH',body:JSON.stringify({patch:{[path]:readBotSetting(path)}})});toast('Bot setting saved');await loadBotSettings()}catch(e){$('botSettingsNotice').textContent='Could not save setting: '+e.message;toast(e.message)}}
async function resetBotSetting(path){if(!confirm('Reset '+path+' to its default value?'))return;try{await api('/settings/reset',{method:'POST',body:JSON.stringify({path})});toast('Setting reset to default');await loadBotSettings()}catch(e){$('botSettingsNotice').textContent=e.message;toast(e.message)}}
async function start(){const params=new URLSearchParams(location.search);if(params.has('authError')){$('loginError').textContent=params.get('authError');history.replaceState({},'',location.pathname)}try{const r=await fetch('/auth/me',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Cache-Control':'no-cache'}});if(r.status===401){$('loginModal').classList.remove('hidden');$('dataStatus').classList.add('error');$('connectionLabel').textContent='Sign in required';return}if(!r.ok)throw new Error('Session check failed ('+r.status+')');const body=await r.json();if(!body?.authenticated||!body?.data)throw new Error('The server returned an invalid session response.');state.me=body.data;state.permissions=new Set(body.data.permissions||[]);document.querySelector('a[href="#activity"]').style.display=state.permissions.has('statistics.view')?'flex':'none';document.querySelector('a[href="#members"]').style.display=state.permissions.has('statistics.view')?'flex':'none';document.querySelector('a[href="#reports"]').style.display=state.permissions.has('reports.view')?'flex':'none';$('auditNav').style.display=state.permissions.has('audit.view')?'flex':'none';$('settingsNav').style.display=(state.permissions.has('settings.view')||state.permissions.has('settings.manage'))?'flex':'none';$('settings').style.display=(state.permissions.has('settings.view')||state.permissions.has('settings.manage'))?'block':'none';$('memberDirectoryNav').style.display=state.permissions.has('users.view')?'flex':'none';$('blacklistNav').style.display=state.permissions.has('blacklist.manage')?'flex':'none';$('blacklistManagement').style.display=state.permissions.has('blacklist.manage')?'block':'none';$('memberDirectory').style.display=state.permissions.has('users.view')?'block':'none';$('eventsNav').style.display=state.permissions.has('events.view')?'flex':'none';$('eventManagement').style.display=state.permissions.has('events.view')?'block':'none';$('attendanceNav').style.display=state.permissions.has('attendance.view')?'flex':'none';$('attendanceManagement').style.display=state.permissions.has('attendance.view')?'block':'none';$('leaveNav').style.display=(state.permissions.has('leave.view')||state.permissions.has('leave.create'))?'flex':'none';$('leaveManagement').style.display=(state.permissions.has('leave.view')||state.permissions.has('leave.create'))?'block':'none';$('leaveRequestPanel').style.display=state.permissions.has('leave.create')?'block':'none';$('leaveQueuePanel').style.display=state.permissions.has('leave.view')?'block':'none';$('noticesNav').style.display=(state.permissions.has('notice.view')||state.permissions.has('notice.create'))?'flex':'none';$('noticeManagement').style.display=(state.permissions.has('notice.view')||state.permissions.has('notice.create'))?'block':'none';$('noticeCreatePanel').style.display='none';$('noticeCreateToolbar').style.display=state.permissions.has('notice.create')?'flex':'none';$('noticeListPanel').style.display=state.permissions.has('notice.view')?'block':'none';$('strikesNav').style.display=(state.permissions.has('strikes.view')||state.permissions.has('strikes.issue'))?'flex':'none';$('strikeManagement').style.display=(state.permissions.has('strikes.view')||state.permissions.has('strikes.issue'))?'block':'none';$('strikeIssuePanel').style.display=state.permissions.has('strikes.issue')?'block':'none';$('removalsNav').style.display=(state.permissions.has('removal.view')||state.permissions.has('removal.approve')||state.permissions.has('removal.dismiss'))?'flex':'none';$('removalManagement').style.display=(state.permissions.has('removal.view')||state.permissions.has('removal.approve')||state.permissions.has('removal.dismiss'))?'block':'none';$('removalQueuePanel').style.display=state.permissions.has('removal.view')?'block':'none';$('rolesNav').style.display=(state.permissions.has('roles.view')||state.permissions.has('roles.assign')||state.permissions.has('roles.create')||state.permissions.has('roles.edit'))?'flex':'none';$('roleManagement').style.display=(state.permissions.has('roles.view')||state.permissions.has('roles.assign')||state.permissions.has('roles.create')||state.permissions.has('roles.edit'))?'block':'none';$('roleCreateTab').style.display=state.permissions.has('roles.create')?'':'none';$('roleEditTab').style.display=state.permissions.has('roles.edit')?'':'none';$('roleAssignTab').style.display=state.permissions.has('roles.assign')?'':'none';$('rolePermissionsTab').style.display=(state.permissions.has('roles.view')||state.permissions.has('roles.create')||state.permissions.has('roles.edit'))?'':'none';$('roleCatalogPanel').style.display=state.permissions.has('roles.view')?'block':'none';setRoleWorkspaceTab(state.permissions.has('roles.view')?'catalogue':state.permissions.has('roles.assign')?'assign':state.permissions.has('roles.create')?'create':'edit');$('strikeLookupTab').style.display=state.permissions.has('strikes.view')?'flex':'none';$('strikeIssueTab').style.display=state.permissions.has('strikes.issue')?'flex':'none';setStrikeWorkspaceTab(state.permissions.has('strikes.view')?'lookup':'issue');$('loginModal').classList.add('hidden');$('lastUpdated').textContent='Signed in as '+(body.data.discord.globalName||body.data.discord.username);$('footerYear').textContent=new Date().getFullYear();const now=new Date();$('asOfDate').value=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');const personal=await api('/me');renderPersonal(personal);if(state.permissions.has('statistics.view')){await refresh()}else{document.querySelectorAll('#activity,#members').forEach(x=>x.style.display='none');if(state.permissions.has('reports.view'))await loadReports();else $('reports').style.display='none';if(state.permissions.has('audit.view'))await loadAudit();else $('auditSection').style.display='none';$('dataStatus').innerHTML='<i></i> Personal data loaded'}const logout=document.createElement('button');logout.className='btn btn-quiet';logout.textContent='Sign out';logout.onclick=async()=>{await fetch('/auth/logout',{method:'POST',credentials:'same-origin'});location.reload()};document.querySelector('.top-actions').prepend(logout)}catch(e){$('dataStatus').classList.add('error');if(state.me){$('loginModal').classList.add('hidden');$('connectionLabel').textContent='Dashboard data error';$('dataStatus').textContent='Signed in, but dashboard data failed to load: '+e.message}else{$('loginError').textContent='Unable to verify your session: '+e.message+'. Check that the server is running, then reload this page.';$('loginModal').classList.remove('hidden');$('connectionLabel').textContent='Connection error'}}}

const dashboardPages={
  overview:{title:'Command dashboard',selectors:['.hero','#personal','.toolbar','.main > .kpi-grid']},
  activity:{title:'Activity overview',selectors:['#activity']},
  members:{title:'Member intelligence',selectors:['#members']},
  memberDirectory:{title:'Member directory',selectors:['#memberDirectory'],permission:'users.view'},
  blacklistManagement:{title:'Blacklists',selectors:['#blacklistManagement'],permission:'blacklist.manage'},
  eventManagement:{title:'Events',selectors:['#eventManagement'],permission:'events.view'},
  attendanceManagement:{title:'Attendance records',selectors:['#attendanceManagement'],permission:'attendance.view'},
  leaveManagement:{title:'Leave management',selectors:['#leaveManagement'],anyPermission:['leave.view','leave.create']},
  removalManagement:{title:'Removal requests',selectors:['#removalManagement'],anyPermission:['removal.view','removal.approve','removal.dismiss']},
  roleManagement:{title:'Roles & permissions',selectors:['#roleManagement'],anyPermission:['roles.view','roles.assign','roles.create','roles.edit']},
  noticeManagement:{title:'Notice management',selectors:['#noticeManagement'],anyPermission:['notice.view','notice.create']},
  strikeManagement:{title:'Strike management',selectors:['#strikeManagement'],anyPermission:['strikes.view','strikes.issue']},
  reports:{title:'Reports archive',selectors:['#reports'],permission:'reports.view'},
  auditSection:{title:'Audit activity',selectors:['#auditSection'],permission:'audit.view'},
  settings:{title:'Bot settings',selectors:['#settings'],anyPermission:['settings.view','settings.manage']}
};
function navigateToPage(){
  const requested=location.hash.replace(/^#/,'')||'overview';
  const page=dashboardPages[requested]||dashboardPages.overview;
  const allowed=page.permission?state.permissions.has(page.permission):page.anyPermission?page.anyPermission.some(p=>state.permissions.has(p)):requested==='activity'||requested==='members'?state.permissions.has('statistics.view'):true;
  const key=allowed?requested:'overview';
  const active=dashboardPages[key];
  const allSelectors=[...new Set(Object.values(dashboardPages).flatMap(p=>p.selectors))];
  allSelectors.forEach(selector=>document.querySelectorAll(selector).forEach(el=>el.classList.add('page-hidden')));
  active.selectors.forEach(selector=>document.querySelectorAll(selector).forEach(el=>el.classList.remove('page-hidden')));
  document.querySelectorAll('.nav').forEach(link=>link.classList.toggle('active',link.getAttribute('href')==='#'+key));
  const heading=document.querySelector('.topbar h1');if(heading)heading.textContent=active.title;
  if(!allowed&&location.hash!=='#overview')history.replaceState(null,'','#overview');
  window.scrollTo({top:0,behavior:'instant'});
}

document.addEventListener('DOMContentLoaded',()=>{
  const bind=(id,event,handler)=>{const el=$(id);if(el)el.addEventListener(event,handler)};
  const setText=(id,value)=>{const el=$(id);if(el)el.textContent=value};
  setText('footerYear',new Date().getFullYear());
  bind('refreshBtn','click',refresh);
  bind('reportCopyJson','click',async()=>{const payload=state.currentReport?.rendered_payload_json;if(!payload){toast('No JSON payload is available for this report.');return}try{await navigator.clipboard.writeText(JSON.stringify(payload,null,2));toast('Report JSON copied.')}catch(e){toast('Clipboard access failed. Select and copy the stored JSON instead.')}});
  bind('reportsRefresh','click',()=>loadReports(1));bind('reportKindFilter','change',()=>loadReports(1));bind('reportsPrev','click',()=>loadReports(Math.max(1,(state.reportPage||1)-1)));bind('reportsNext','click',()=>loadReports((state.reportPage||1)+1));bind('reportDetailClose','click',()=>{$('reportDetailBackdrop').hidden=true});bind('reportDetailBackdrop','click',e=>{if(e.target===$('reportDetailBackdrop'))$('reportDetailBackdrop').hidden=true});bind('reportDetailBody','click',()=>{});$('reportsTable').addEventListener('click',e=>{const button=e.target.closest('[data-report-view]');if(button)openReportDetail(button.dataset.reportView)});
  bind('removalReload','click',()=>loadRemovals(1).catch(e=>toast(e.message)));bind('removalPrev','click',()=>loadRemovals(Math.max(1,state.removalPage-1)));bind('removalNext','click',()=>loadRemovals(state.removalPage+1));
  bind('roleCreateForm','submit',submitCreateRole);document.querySelectorAll('[data-role-tab]').forEach(button=>button.addEventListener('click',()=>setRoleWorkspaceTab(button.dataset.roleTab)));bind('roleEditForm','submit',submitEditRole);bind('roleAssignForm','submit',e=>{e.preventDefault();submitRoleAction(false)});bind('roleRemoveBtn','click',()=>submitRoleAction(true));bind('rolesReload','click',()=>loadRoles().catch(e=>toast(e.message)));
  $('noticeExemption').checked=true;bind('noticeCreateForm','submit',submitNotice);bind('noticeCreateToggle','click',()=>{$('noticeCreatePanel').style.display=$('noticeCreatePanel').style.display==='none'?'block':'none'});bind('noticeCreateClose','click',()=>{$('noticeCreatePanel').style.display='none'});bind('noticeType','change',()=>{if($('noticeType').value==='INACTIVITY')$('noticeExemption').checked=true});bind('noticesReload','click',()=>loadNotices(1));bind('noticeApplyFilters','click',()=>loadNotices(1));bind('noticeClearFilters','click',()=>{$('noticeDiscordFilter').value='';$('noticeTypeFilter').value='';loadNotices(1)});bind('noticeDiscordFilter','keydown',e=>{if(e.key==='Enter')loadNotices(1)});bind('noticePrev','click',()=>loadNotices(Math.max(1,(state.noticePage||1)-1)));bind('noticeNext','click',()=>loadNotices((state.noticePage||1)+1));document.querySelectorAll('[data-notice-status]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-notice-status]').forEach(x=>x.classList.toggle('active',x===b));$('noticeStatusFilter').value=b.dataset.noticeStatus;loadNotices(1)}));
  bind('strikeIssueForm','submit',submitStrike);document.querySelectorAll('[data-strike-tab]').forEach(button=>button.addEventListener('click',()=>setStrikeWorkspaceTab(button.dataset.strikeTab)));document.querySelectorAll('[data-strike-record-tab]').forEach(button=>button.addEventListener('click',()=>setStrikeRecordTab(button.dataset.strikeRecordTab)));bind('strikeLookupBtn','click',loadStrikes);bind('strikeDiscordFilter','keydown',e=>{if(e.key==='Enter')loadStrikes()});
  document.addEventListener('input',e=>{if(e.target.matches('.permission-search')){const q=e.target.value.toLowerCase();e.target.closest('.permission-picker').querySelectorAll('.permission-option').forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(q))}});document.addEventListener('change',e=>{const p=e.target.closest('.permission-picker');if(p&&e.target.matches('input[data-permission]'))updatePermissionPicker(p.id)});document.addEventListener('click',async e=>{const trigger=e.target.closest('.permission-picker-trigger');if(trigger){const root=trigger.closest('.permission-picker');document.querySelectorAll('.permission-picker.open').forEach(x=>{if(x!==root)x.classList.remove('open')});root.classList.toggle('open');trigger.setAttribute('aria-expanded',root.classList.contains('open')?'true':'false');return}const approveRemoval=e.target.closest('[data-approve-removal]');const dismissRemoval=e.target.closest('[data-dismiss-removal]');const cancel=e.target.closest('[data-cancel-notice]');const remove=e.target.closest('[data-remove-strike]');const recover=e.target.closest('[data-recover-strike]');try{if(approveRemoval){const reason=window.prompt('Approval note (optional):')??null;if(reason===null)return;await api('/removals/'+encodeURIComponent(approveRemoval.dataset.approveRemoval)+'/approve',{method:'POST',body:JSON.stringify({reason})});await loadRemovals(state.removalPage)}else if(dismissRemoval){const reason=window.prompt('Reason for dismissal (optional):')??null;if(reason===null)return;await api('/removals/'+encodeURIComponent(dismissRemoval.dataset.dismissRemoval)+'/dismiss',{method:'POST',body:JSON.stringify({reason})});await loadRemovals(state.removalPage)}else if(cancel){const reason=window.prompt('Reason for cancelling this notice (optional):')??null;if(reason===null)return;await api('/notices/'+encodeURIComponent(cancel.dataset.cancelNotice)+'/cancel',{method:'POST',body:JSON.stringify({reason})});toast('Notice cancelled.');await loadNotices(state.noticePage||1)}else if(remove){const reason=window.prompt('Reason for removing this strike (optional):')??null;if(reason===null)return;await api('/strikes/'+encodeURIComponent(remove.dataset.removeStrike)+'/remove',{method:'POST',body:JSON.stringify({reason})});await loadStrikes()}else if(recover){const reason=window.prompt('Reason for recovering this strike (optional):')??null;if(reason===null)return;await api('/strikes/'+encodeURIComponent(recover.dataset.recoverStrike)+'/recover',{method:'POST',body:JSON.stringify({reason})});await loadStrikes()}}catch(err){toast(err.message)}});
  bind('blacklistAddForm','submit',submitBlacklistEntry);bind('blacklistAddToggle','click',()=>{$('blacklistAddForm').hidden=!$('blacklistAddForm').hidden});bind('blacklistAddCancel','click',()=>{$('blacklistAddForm').hidden=true;$('blacklistFormStatus').textContent=''});bind('blacklistReload','click',()=>loadBlacklist().catch(e=>toast(e.message)));bind('blacklistSearchBtn','click',renderBlacklist);bind('blacklistSearch','keydown',e=>{if(e.key==='Enter'){e.preventDefault();renderBlacklist()}});bind('blacklistRows','click',e=>{const b=e.target.closest('[data-blacklist-remove]');if(b)removeBlacklistEntry(b.dataset.blacklistRemove)});
   bind('memberSearchBtn','click',()=>loadMembers(1).catch(e=>toast(e.message)));
  bind('memberApplyFilters','click',()=>loadMembers(1).catch(e=>toast(e.message)));
  bind('memberReload','click',()=>loadMembers(state.memberPage).catch(e=>toast(e.message)));
  bind('memberClearFilters','click',()=>{$('memberSearch').value='';$('memberStatus').value='ANY';$('memberQuota').value='';$('memberStrikes').value='';$('memberLeave').value='';$('memberRole').value='';loadMembers(1).catch(e=>toast(e.message))});
  bind('memberFiltersToggle','click',()=>{const grid=$('memberFilterGrid'),hide=!grid.hidden;grid.hidden=hide;$('memberFiltersToggle').textContent=hide?'Show filters':'Hide filters';$('memberFiltersToggle').setAttribute('aria-expanded',String(!hide))});
  bind('memberProfileClose','click',()=>{$('memberProfilePanel').hidden=true});
  $('memberDirectoryRows').addEventListener('click',e=>{const button=e.target.closest('[data-member-view]');if(button)openMemberProfile(button.dataset.memberView)});
  bind('eventsReload','click',()=>loadEvents(1));
  bind('eventCreateToggle','click',async()=>{ $('eventCreatePanel').hidden=!$('eventCreatePanel').hidden;if(!$('eventCreatePanel').hidden){try{await loadEventOptions('')}catch(err){$('eventCreateStatus').textContent=err.message}} });
  bind('eventCreateClose','click',()=>{$('eventCreatePanel').hidden=true});
  bind('eventCreateForm','submit',submitEventCreation);
  bind('eventCohostSearchBtn','click',async()=>{try{await loadEventOptions($('eventCohostSearch').value)}catch(err){$('eventCreateStatus').textContent=err.message}});
  bind('eventCohostSearch','keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('eventCohostSearchBtn').click()}});

  bind('eventApplyFilters','click',()=>loadEvents(1));
  bind('eventClearFilters','click',()=>{$('eventHostFilter').value='';$('eventFromFilter').value='';$('eventToFilter').value='';loadEvents(1)});
  bind('eventStatusFilter','change',()=>loadEvents(1));
  bind('eventDetailClose','click',()=>{$('eventDetailPanel').hidden=true});
  document.querySelectorAll('[data-event-status]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-event-status]').forEach(x=>x.classList.toggle('active',x===button));$('eventStatusFilter').value=button.dataset.eventStatus;loadEvents(1)}));
  $('eventsRows').addEventListener('click',async e=>{const view=e.target.closest('[data-event-view]'),approve=e.target.closest('[data-event-approve]'),reject=e.target.closest('[data-event-reject]');if(view)await openEventDetail(view.dataset.eventView);else if(approve)await performEventAction('approve',approve.dataset.eventApprove);else if(reject)await performEventAction('reject',reject.dataset.eventReject)});
  $('eventDecisionArea').addEventListener('click',async e=>{const button=e.target.closest('[data-event-approve],[data-event-reject],[data-event-cancel]');if(!button)return;const action=button.hasAttribute('data-event-approve')?'approve':button.hasAttribute('data-event-reject')?'reject':'cancel';const id=button.dataset.eventApprove||button.dataset.eventReject||button.dataset.eventCancel;await performEventAction(action,id)});
  bind('eventsPrev','click',()=>loadEvents(Math.max(1,state.eventPage-1)));
  bind('eventsNext','click',()=>loadEvents(state.eventPage+1));
  bind('attendanceReload','click',()=>loadAttendance(state.attendancePage).catch(e=>toast(e.message)));
  bind('attendanceAnalyticsApply','click',()=>loadAttendanceInsights().catch(e=>toast(e.message)));
  bind('attendanceApplyFilters','click',()=>loadAttendance(1).catch(e=>toast(e.message)));
  bind('attendanceClearFilters','click',()=>{$('attendanceSearch').value='';$('attendanceEventType').value='';$('attendanceFrom').value='';$('attendanceTo').value='';$('attendanceStatusFilter').value='ACTIVE';document.querySelectorAll('[data-attendance-status]').forEach(x=>x.classList.toggle('active',x.dataset.attendanceStatus==='ACTIVE'));loadAttendance(1).catch(e=>toast(e.message))});
  document.querySelectorAll('[data-attendance-status]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-attendance-status]').forEach(x=>x.classList.toggle('active',x===button));$('attendanceStatusFilter').value=button.dataset.attendanceStatus;loadAttendance(1).catch(e=>toast(e.message))}));
  bind('leaveRequestForm','submit',submitLeave);
  bind('leaveReload','click',()=>loadLeaves(1));
  bind('leaveApplyFilters','click',()=>loadLeaves(1));
  bind('leaveClearFilters','click',()=>{$('leaveDiscordFilter').value='';loadLeaves(1)});
  bind('leaveDiscordFilter','keydown',e=>{if(e.key==='Enter')loadLeaves(1)});
  document.querySelectorAll('[data-leave-status]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-leave-status]').forEach(x=>x.classList.toggle('active',x===b));$('leaveStatusFilter').value=b.dataset.leaveStatus;loadLeaves(1)}));
  bind('leavePrev','click',()=>loadLeaves(Math.max(1,state.leavePage-1)));
  bind('leaveNext','click',()=>loadLeaves(state.leavePage+1));
  $('leaveRows').addEventListener('click',async e=>{const approve=e.target.closest('[data-leave-approve]'),reject=e.target.closest('[data-leave-reject]'),end=e.target.closest('[data-leave-end]');try{if(approve)await performLeaveAction('approve',approve.dataset.leaveApprove);else if(reject)await performLeaveAction('reject',reject.dataset.leaveReject);else if(end)await performLeaveAction('end',end.dataset.leaveEnd)}catch(err){toast(err.message)}});
  bind('attendanceSearch','keydown',e=>{if(e.key==='Enter')loadAttendance(1).catch(err=>toast(err.message))});
  bind('attendancePrev','click',()=>loadAttendance(Math.max(1,state.attendancePage-1)).catch(e=>toast(e.message)));
  bind('attendanceNext','click',()=>loadAttendance(state.attendancePage+1).catch(e=>toast(e.message)));
  bind('memberSearch','keydown',e=>{if(e.key==='Enter')loadMembers(1).catch(err=>toast(err.message))});
  bind('memberStatus','change',()=>loadMembers(1).catch(e=>toast(e.message)));
  bind('memberPrev','click',()=>loadMembers(Math.max(1,state.memberPage-1)).catch(e=>toast(e.message)));
  bind('memberNext','click',()=>loadMembers(state.memberPage+1).catch(e=>toast(e.message)));
  bind('printBtn','click',()=>window.print());
  bind('asOfDate','change',refresh);
  document.querySelectorAll('.period').forEach(b=>b.addEventListener('click',()=>{
    document.querySelectorAll('.period').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');state.period=b.dataset.period;refresh();
  }));
  bind('settingsCompactMode','change',e=>{const enabled=e.target.checked;localStorage.setItem('24gr_dashboard_compact',String(enabled));document.body.classList.toggle('settings-compact',enabled);$('settingsPreferenceStatus').textContent=enabled?'Compact table spacing enabled.':'Standard table spacing enabled.';});
  bind('settingsSignOut','click',async()=>{const button=$('settingsSignOut');button.disabled=true;button.textContent='Signing out…';try{const response=await fetch('/auth/logout',{method:'POST',credentials:'same-origin'});if(!response.ok)throw new Error('Unable to end the session.');location.href='/dashboard/';}catch(error){button.disabled=false;button.textContent='Sign out';toast(error.message);}});
  bind('botSettingsReload','click',loadBotSettings);
  bind('botSettingsGroupNav','click',e=>{const b=e.target.closest('[data-settings-group]');if(!b)return;document.querySelectorAll('[data-settings-group]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-settings-panel]').forEach(x=>x.classList.toggle('active',x.dataset.settingsPanel===b.dataset.settingsPanel||x.dataset.settingsPanel===b.dataset.settingsGroup));});
  bind('botSettingsContent','click',e=>{const s=e.target.closest('[data-setting-save]'),r=e.target.closest('[data-setting-reset]');if(s)saveBotSetting(s.dataset.settingSave);if(r)resetBotSetting(r.dataset.settingReset)});
  bind('botSettingsContent','change',e=>{const input=e.target.closest('[data-setting-input]');if(input?.type==='checkbox'){const label=input.closest('.bot-setting-switch')?.querySelector('b');if(label)label.textContent=input.checked?'Enabled':'Disabled'}});
  bind('menuBtn','click',()=> $('sidebar')?.classList.toggle('open'));
  document.querySelectorAll('.nav').forEach(a=>a.addEventListener('click',()=>{$('sidebar')?.classList.remove('open')}));
  window.addEventListener('hashchange',navigateToPage);
  start().then(()=>{if(state.permissions.has('settings.view')||state.permissions.has('settings.manage'))loadBotSettings();if(state.permissions.has('users.view'))loadMembers(1).catch(e=>toast(e.message));if(state.permissions.has('blacklist.manage'))loadBlacklist().catch(e=>toast(e.message));if(state.permissions.has('events.view'))loadEvents(1).catch(e=>toast(e.message));if(state.permissions.has('attendance.view'))loadAttendance(1).catch(e=>toast(e.message));if(state.permissions.has('attendance.view'))loadAttendanceInsights().catch(e=>toast(e.message));if(state.permissions.has('leave.view'))loadLeaves(1).catch(e=>toast(e.message));if(state.permissions.has('notice.view'))loadNotices(1).catch(e=>toast(e.message));if(state.permissions.has('roles.view')||state.permissions.has('roles.create')||state.permissions.has('roles.edit'))loadPermissionCatalogue().catch(e=>toast(e.message));if(state.permissions.has('roles.view'))loadRoles().catch(e=>toast(e.message));if(state.permissions.has('removal.view'))loadRemovals(1).catch(e=>toast(e.message));navigateToPage()});
});