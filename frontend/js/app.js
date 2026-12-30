const state={user:null,page:"dashboard",subjects:[],notes:[],skills:[],placements:[],internships:[],results:[],schemes:[],branches:[],semesters:[],weeklyStages:[],exam:null,pendingExam:null,pendingResultId:null};
const nav=[
["dashboard","layout-dashboard","Dashboard"],["subjects","library","Academic Notes"],["roadmap","route","Semester Roadmap"],["weekly","calendar-check","Weekly Assessments"],["exams","clipboard-check","MCQ Examination"],["analytics","chart-no-axes-combined","Performance Analytics"],["skills","sparkles","Skills Development"],["placement","briefcase-business","Placement Preparation"],["resume","file-user","Resume Builder"],["profile","circle-user-round","My Profile"]
];

const API_BASE=(typeof window.ACADEMIC_REPORTER_API_BASE==="string"?window.ACADEMIC_REPORTER_API_BASE:"").replace(/\/$/,"");
function resolveApiUrl(path){return /^https?:\/\//i.test(path)?path:`${API_BASE}${path}`}
async function api(path,options={}){const res=await fetch(resolveApiUrl(path),{credentials:"same-origin",headers:{"Content-Type":"application/json"},...options});const data=await res.json().catch(()=>({}));if(res.status===401){window.location.assign("/login.html");throw new Error("Authentication required")}if(!res.ok)throw new Error(data.error||"Request failed");return data}
function icon(name){return `<i data-lucide="${name}"></i>`}
function esc(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function toast(message){const el=document.createElement("div");el.className="toast";el.textContent=message;document.querySelector("#toastRegion").appendChild(el);setTimeout(()=>el.remove(),3000)}
function setPage(page,title,kicker="Workspace"){state.page=page;document.querySelector("#pageTitle").textContent=title;document.querySelector("#pageKicker").textContent=kicker;document.querySelectorAll("#mainNav a").forEach(a=>a.classList.toggle("active",a.dataset.page===page));if(location.hash.slice(1)!==page)history.replaceState(null,"",`#${page}`)}

async function init(){
 try{
  const data=await api("/api/auth/me");state.user=data.user;
  document.querySelector("#topName").textContent=state.user.name;
  document.querySelector("#topMeta").textContent=`Student · Semester ${state.user.semester || 1}`;
  document.querySelector("#avatar").textContent=state.user.name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase();
  document.querySelector("#mainNav").innerHTML=nav.map(([p,i,t])=>`<a href="#${p}" data-page="${p}">${icon(i)}<span>${t}</span></a>`).join("");
  document.querySelectorAll("#mainNav a").forEach(a=>a.addEventListener("click",()=>document.querySelector("#sidebar").classList.remove("open")));
  document.querySelector("#menuButton").addEventListener("click",()=>document.querySelector("#sidebar").classList.toggle("open"));
  document.querySelector("#profileMenu").addEventListener("click",()=>route("profile"));
  state.subjects=await api("/api/subjects");
  state.schemes=await api("/api/schemes");
  state.branches=await api("/api/branches");
  state.semesters=await api("/api/semesters");
  state.notes=await api("/api/notes");
  state.skills=await api("/api/skills");
  state.placements=await api("/api/placement/resources");
  state.internships=await api("/api/internships");
  state.results=await api("/api/exams/history");
  state.weeklyStages=await api("/api/weekly/stages");
  updateWorkspaceStatus();
  bindNotifications();
  const pathPage=location.pathname.replace(/^\/+|\/+$/g,"").toLowerCase();
  const initialPage=location.hash.slice(1)||(nav.some(([p])=>p===pathPage)?pathPage:"dashboard");
  window.addEventListener("hashchange",()=>route(location.hash.slice(1)||"dashboard"));
  route(initialPage);
 }catch(e){
  if(location.pathname!=="/login.html"){
   const content=document.querySelector("#content");
   if(content)content.innerHTML=`<div class="card empty-state"><h2>Workspace could not load</h2><p>${esc(e.message)}</p><button class="primary-btn" onclick="location.reload()">Try again</button></div>`;
  }
 }
}

async function route(page){
 const item=nav.find(x=>x[0]===page)||nav[0];setPage(item[0],item[2],item[0]==="dashboard"?"Overview":"Workspace");
 const content=document.querySelector("#content");
 if(typeof Chart!=="undefined"&&Chart.instances)Object.values(Chart.instances).forEach(chart=>chart.destroy());
 const renderers={dashboard,subjects,roadmap,weekly,exams,analytics,skills,placement,resume,profile};
 content.innerHTML=(renderers[item[0]]||dashboard)();
 if(window.lucide)lucide.createIcons();
 if(item[0]==="subjects")bindSubjects().catch(error=>toast(error.message));
 if(item[0]==="weekly")bindWeekly();
 if(item[0]==="exams")bindExams().catch(error=>toast(error.message));
 if(item[0]==="skills")bindSkills();
 if(item[0]==="placement")bindPlacement();
 if(item[0]==="resume")bindResume();
 if(item[0]==="profile")bindProfile();
 if(item[0]==="analytics")renderAnalytics();
 if(item[0]==="dashboard")renderDashboardChart();
 if(item[0]==="dashboard")bindDashboard();
 if(item[0]==="exams"){
  if(state.exam&&!state.exam.submitted){document.querySelector("#examSetup").hidden=true;renderExam()}
  else if(state.pendingResultId){openResult(state.pendingResultId);state.pendingResultId=null}
 }
 if(item[0]==="analytics")bindAnalytics();
}

function dashboard(){
 const avg=state.results.length?Math.round(state.results.reduce((a,r)=>a+r.percentage,0)/state.results.length):"—";
 const completed=state.weeklyStages.filter(stage=>stage.status==="completed").length;
 const weeklyAttempts=state.results.some(result=>result.type==="weekly");
 const branch=state.user.branch||"";
 const semester=Number(state.user.semester||1);
 const total=state.subjects.filter(s=>(!branch||s.branch===branch)&&(!state.user.scheme||s.scheme===state.user.scheme)&&Number(s.semester)===semester).length;
 const weeklyProgress=state.weeklyStages.length?Math.round((completed/state.weeklyStages.length)*100):0;
 return `<div class="page-header"><div><h1>Welcome back, ${esc(state.user.name.split(" ")[0])}</h1><p>Your learning overview for semester ${state.user.semester || 1}.</p></div><select id="dashboardSemester" class="secondary-btn" aria-label="Current semester">${[1,2,3,4,5,6,7,8].map(n=>`<option ${Number(state.user.semester||1)===n?"selected":""}>Semester ${n}</option>`).join("")}</select></div>
 <div class="grid-4 dashboard-stats">
  ${stat("book-open",total, "Catalog subjects","Matching selected semester")}
  ${stat("circle-check-big",state.results.length,"Assessments completed","Submitted practice and weekly tests")}
  ${stat("gauge",state.results.length?avg+"%":avg,"Average score",state.results.length?"Assessment average":"No examinations yet")}
  ${stat("trending-up",weeklyAttempts?weeklyProgress+"%":"—","Weekly roadmap progress",weeklyAttempts?`${completed} of ${state.weeklyStages.length} stages passed`:"No weekly assessments yet")}
  ${stat("sparkles",state.skills.filter(skill=>skill.progress==="Completed").length,"Skills completed",`${state.skills.length} skill roadmaps available`)}
 </div>
 <div class="grid-2"><div class="card"><div class="card-header"><h2>Weekly roadmap progress</h2><span class="tag">${completed} of ${state.weeklyStages.length} stages</span></div><div class="card-body chart-wrap"><canvas id="progressChart"></canvas></div></div>
 <div class="card"><div class="card-header"><h2>Recent activity</h2></div><div class="card-body">${recentActivity()}</div></div></div>
 <div class="grid-2"><div class="card"><div class="card-header"><h2>Semester roadmap</h2><a href="#roadmap" style="color:#4f46e5;font-size:12px;text-decoration:none">View roadmap</a></div><div class="card-body"><div class="roadmap">${roadmapSteps()}</div></div></div>
 <div class="card"><div class="card-header"><h2>Quick access</h2></div><div class="card-body quick-grid">
 ${quick("#subjects","library","Academic notes","Browse resources")} ${quick("#exams","clipboard-check","MCQ exam","Take practice")} ${quick("#analytics","chart-pie","Analytics","View results")} ${quick("#resume","file-text","Resume","Build profile")}
 </div></div></div>`;
}
function stat(i,v,label,small){return `<div class="card stat-card"><div class="stat-card-head"><div class="stat-icon">${icon(i)}</div></div><h3>${v}</h3><p>${label}</p><small>${small}</small></div>`}
function bindDashboard(){
 const select=document.querySelector("#dashboardSemester");
 if(!select)return;
 select.addEventListener("change",async()=>{
  try{
   const semester=Number(select.value.replace("Semester ",""));
   const user=await api("/api/students/profile",{method:"PUT",body:JSON.stringify({semester})});
   state.user=user;
   document.querySelector("#topMeta").textContent=`Student · Semester ${semester}`;
   toast("Current semester updated");
   route("dashboard");
  }catch(error){toast(error.message)}
 });
}
function renderDashboardChart(){
 const canvas=document.querySelector("#progressChart");
 if(!canvas)return;
 if(typeof Chart==="undefined"){
  canvas.parentElement.innerHTML='<div class="empty-state">Progress chart unavailable. Your weekly results are still shown in Weekly Assessments.</div>';
  return;
 }
 const existing=Chart.getChart(canvas);if(existing)existing.destroy();
 const completedStages=state.weeklyStages.filter(stage=>stage.status==="completed").length;
 if(!state.weeklyStages.length)return;
 if(!state.results.some(result=>result.type==="weekly")){
  canvas.parentElement.innerHTML='<div class="empty-state">Complete a weekly assessment to see stage progress here.</div>';
  return;
 }
 new Chart(canvas,{type:"doughnut",data:{labels:["Stages passed","Remaining stages"],datasets:[{data:[completedStages,state.weeklyStages.length-completedStages],backgroundColor:["#0f4c81","#e8edf3"],borderWidth:0}]},options:{maintainAspectRatio:false,circumference:360,cutout:"72%",plugins:{legend:{position:"bottom"}}}});
}
function roadmapSteps(){let html="";for(let i=1;i<=8;i++){const semester=Number(state.user.semester||1);const cls=i<semester?"previous":i===semester?"current":"locked";html+=`<div class="roadmap-step ${cls}"><span>SEM ${i}</span><strong>${i===semester?"Current":i<semester?"Earlier":"Upcoming"}</strong></div>`}return html}
function recentActivity(){if(!state.results.length)return `<div class="activity">${activity("clipboard-check","No examinations yet","Start a practice examination")}</div><div class="activity">${activity("user-check","Profile ready","Your academic workspace is active")}</div>`;return state.results.slice(0,4).map(r=>`<div class="activity"><div class="activity-icon">${icon(r.passed?"circle-check":"rotate-ccw")}</div><div><p>${esc(r.skillName||r.subjectName)} · ${Number(r.percentage)||0}%</p><small>${new Date(r.submittedAt).toLocaleDateString()}</small></div></div>`).join("")}
function activity(i,title,small){return `<div class="activity-icon">${icon(i)}</div><div><p>${title}</p><small>${small}</small></div>`}
function quick(href,i,title,small){return `<a class="quick-card" href="${href}">${icon(i)}<strong>${title}</strong><span>${small}</span></a>`}

function subjects(){
 return `<div class="page-header"><div><h1>Academic Notes Library</h1><p>Filter the catalog and browse modules. Subject mappings and study files are labeled by verification status.</p></div></div>
 <div class="toolbar"><select id="schemeFilter" aria-label="Scheme"><option value="">All catalog schemes</option>${state.schemes.map(s=>`<option value="${esc(s)}" ${s===state.user.scheme?"selected":""}>${esc(s)}</option>`).join("")}</select><select id="branchFilter" aria-label="Branch"><option value="">All catalog branches</option>${state.branches.map(b=>`<option value="${esc(b)}" ${b===state.user.branch?"selected":""}>${esc(b)}</option>`).join("")}</select><select id="semesterFilter" aria-label="Semester"><option value="">All semesters</option>${state.semesters.map(n=>`<option value="${n}" ${n===Number(state.user.semester||0)?"selected":""}>Semester ${n}</option>`).join("")}</select><select id="subjectFilter" aria-label="Subject"><option value="">All subjects</option></select><select id="moduleFilter" aria-label="Module" disabled><option value="">All modules</option></select><div class="search-box">${icon("search")}<input id="subjectSearch" placeholder="Search subject, code or module"></div></div>
 <div id="subjectGrid" class="subject-grid"></div>`;
}
async function bindSubjects(){
 const scheme=document.querySelector("#schemeFilter"),branch=document.querySelector("#branchFilter"),semester=document.querySelector("#semesterFilter");
 const subjectSelect=document.querySelector("#subjectFilter"),moduleSelect=document.querySelector("#moduleFilter");
 const selectedCatalog=()=>state.subjects.filter(s=>(!scheme.value||s.scheme===scheme.value)&&(!branch.value||s.branch===branch.value)&&(!semester.value||Number(s.semester)===Number(semester.value)));
 const updateSubjects=()=>{
  const previous=subjectSelect.value;
  const list=selectedCatalog();
  subjectSelect.innerHTML=`<option value="">All subjects</option>${list.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}${s.verified?"":" (unverified)"}</option>`).join("")}`;
  if(list.some(s=>s.id===previous))subjectSelect.value=previous;
  updateModules();
 };
 const updateModules=()=>{
  const chosen=state.subjects.find(s=>s.id===subjectSelect.value);
  const previous=moduleSelect.value;
  const modules=chosen?.modules||[];
  moduleSelect.innerHTML=`<option value="">All modules</option>${modules.map(m=>`<option value="${esc(m.name)}">${esc(m.name)}</option>`).join("")}`;
  moduleSelect.disabled=!chosen||!modules.length;
  if(modules.some(m=>m.name===previous))moduleSelect.value=previous;
 };
 const updateBranches=async()=>{
  const params=new URLSearchParams();
  if(scheme.value)params.set("scheme",scheme.value);
  if(semester.value)params.set("semester",semester.value);
  const available=await api("/api/branches?"+params);
  const previous=branch.value;
  branch.innerHTML=`<option value="">All catalog branches</option>${available.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  if(available.includes(previous))branch.value=previous;
  else if(available.includes(state.user.branch))branch.value=state.user.branch;
 };
 const render=async()=>{
  try{
   const params=new URLSearchParams();
   const query=document.querySelector("#subjectSearch").value.trim();
   if(query)params.set("search",query);
   if(scheme.value)params.set("scheme",scheme.value);
   if(semester.value)params.set("semester",semester.value);
   if(branch.value)params.set("branch",branch.value);
   if(subjectSelect.value)params.set("subjectId",subjectSelect.value);
   if(moduleSelect.value)params.set("module",moduleSelect.value);
   const matches=await api("/api/subjects?"+params);
   document.querySelector("#subjectGrid").innerHTML=matches.length?matches.map(s=>`<article class="card subject-card"><div class="subject-card-head"><span class="subject-code">${esc(s.code||"Subject code not verified")}</span><span class="status-pill pending">${s.verified?"Verified metadata":"Unverified metadata"}</span></div><h3>${esc(s.name)}</h3><p>${esc(s.description||"Catalog description is unavailable.")}</p><div class="module-list">${(s.modules||[]).map(m=>`<span title="${esc(m.description)}">${esc(m.name)}</span>`).join("")||"<span>Module information unavailable</span>"}</div><div class="resource-list">${subjectResources(s,moduleSelect.value)}</div></article>`).join(""):`<div class="empty-state">${icon("search-x")}<h3>No matching subjects</h3><p>No catalog entry is available for this scheme, branch and semester. Catalog information has not been verified for all VTU programs.</p></div>`;
   if(window.lucide)lucide.createIcons();
  }catch(error){toast(error.message)}
 };
 subjectSelect.addEventListener("change",()=>{updateModules();render()});
 moduleSelect.addEventListener("change",render);
 document.querySelector("#subjectSearch").addEventListener("input",render);
 semester.addEventListener("change",async()=>{await updateBranches();updateSubjects();render()});
 scheme.addEventListener("change",async()=>{await updateBranches();updateSubjects();render()});
 branch.addEventListener("change",()=>{updateSubjects();render()});
 await updateBranches();updateSubjects();await render();
}
function subjectResources(subject,moduleName=""){
 const resources=(subject.resources||[]).filter(resource=>resource.available&&resource.url).map(resource=>`<a class="resource-link" href="${esc(resource.url)}" target="_blank" rel="noopener">${esc(resource.title)} ${icon("external-link")}</a>`);
 const notes=state.notes.filter(note=>note.subjectId===subject.id&&(!moduleName||!note.module||note.module===moduleName));
 const noteLinks=notes.map(note=>note.url&&note.status==="Available"?`<a class="resource-link" href="${esc(note.url)}" target="_blank" rel="noopener">${esc(note.title)} ${icon("external-link")}</a>`:`<span class="resource-link">${esc(note.title)}: ${esc(note.status||"Study material is not currently available for this subject.")}</span>`);
 const unavailable=resources.length||noteLinks.length?"":'<span class="resource-link">Study material is not currently available for this subject.</span>';
 const source=subject.sourceUrl||"https://vtucircle.com/";
 return `${resources.join("")}${noteLinks.join("")}${unavailable}<a class="resource-link" href="${esc(source)}" target="_blank" rel="noopener">${subject.sourceUrl?"Official syllabus reference":"Search VTU Circle"} ${icon("external-link")}</a>`;
}
function roadmap(){return `<div class="page-header"><div><h1>Semester Roadmap</h1><p>Your structured learning journey from semester 1 to 8.</p></div></div><div class="card"><div class="card-body"><div class="roadmap">${roadmapSteps()}</div></div></div>`}
function weekly(){return `<div class="page-header"><div><h1>Weekly Assessments</h1><p>Pass each stage-specific assessment to unlock the next milestone.</p></div></div><div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>Week</th><th>Learning goal</th><th>Status</th><th>Action</th></tr></thead><tbody>${weekRows()}</tbody></table></div></div>`}
function weekRows(){return state.weeklyStages.map(stage=>`<tr><td>Week ${stage.id}</td><td>${esc(stage.title)}</td><td>${stage.status==="completed"?'<span class="status-pill">Completed</span>':stage.status==="current"?'<span class="status-pill pending">Current</span>':'<span class="tag">Locked</span>'}</td><td>${stage.status==="current"?`<button class="secondary-btn weekly-assessment-start" data-stage="${stage.id}" data-skill="${esc(stage.skillId)}">Start this assessment</button>`:"—"}</td></tr>`).join("")||`<tr><td colspan="4" class="empty-state">Weekly learning stages are not configured yet.</td></tr>`}
function bindWeekly(){document.querySelectorAll(".weekly-assessment-start").forEach(button=>button.addEventListener("click",()=>{state.pendingExam={weekly:true,weeklyStage:Number(button.dataset.stage),skillId:button.dataset.skill};location.hash="exams"}))}

function exams(){
 const preset=state.pendingExam||{};
 const skill=state.skills.find(item=>item.id===preset.skillId);
 const weekly=Boolean(preset.weekly);
 const locked=Boolean(preset.skillId||weekly);
 const formDisabled=locked?"disabled":"";
 return `<div class="page-header"><div><h1>${weekly?"Weekly Learning Assessment":skill?`${esc(skill.name)} Assessment`:"MCQ Examination"}</h1><p>${weekly?"Questions are restricted to the current weekly learning stage.":skill?"Questions are restricted to this skill's local practice bank.":"Configure a practice examination using the available local question bank."}</p></div></div>${weekly||skill?`<div class="card assessment-context"><div class="card-body"><strong>${weekly?"Week "+preset.weeklyStage+" · "+esc((state.weeklyStages.find(stage=>Number(stage.id)===Number(preset.weeklyStage))||{}).title||"Weekly stage"):esc(skill.name)}</strong><p>This assessment uses only matching questions. The local question bank is finite; available choices are shown below.</p></div></div>`:""}<div id="examSetup" class="card"><div class="card-body"><div class="form-grid exam-config-grid"><label>Scheme<select id="examScheme" ${formDisabled}><option value="">All catalog schemes</option>${state.schemes.map(value=>`<option value="${esc(value)}" ${value===state.user.scheme?"selected":""}>${esc(value)}</option>`).join("")}</select></label><label>Branch<select id="examBranch" ${formDisabled}><option value="">All catalog branches</option>${state.branches.map(value=>`<option value="${esc(value)}" ${value===state.user.branch?"selected":""}>${esc(value)}</option>`).join("")}</select></label><label>Semester<select id="examSemester" ${formDisabled}><option value="">All semesters</option>${state.semesters.map(value=>`<option value="${value}" ${Number(value)===Number(state.user.semester)?"selected":""}>Semester ${value}</option>`).join("")}</select></label><label>Subject<select id="examSubject" ${formDisabled}><option value="">All subjects</option></select></label><label>Module or topic<select id="examTopic"><option value="">All topics</option></select></label><label>Difficulty<select id="examDifficulty"><option value="Any">Any available difficulty</option></select></label><label>Number of questions<select id="examCount" disabled></select></label><label>Duration<select id="examDuration"><option value="5">5 minutes</option><option value="10" selected>10 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option></select></label></div><p id="examAvailability" class="form-hint" role="status">Loading question availability…</p><button id="startExam" class="primary-btn" style="margin-top:12px" disabled>Start examination ${icon("arrow-right")}</button></div></div><div id="examWorkspace"></div>`;
}
async function bindExams(){
 const preset=state.pendingExam||{};
 const scheme=document.querySelector("#examScheme"),branch=document.querySelector("#examBranch"),semester=document.querySelector("#examSemester"),subject=document.querySelector("#examSubject"),topic=document.querySelector("#examTopic"),difficulty=document.querySelector("#examDifficulty"),count=document.querySelector("#examCount"),start=document.querySelector("#startExam"),availability=document.querySelector("#examAvailability");
 const filtersLocked=Boolean(preset.skillId||preset.weekly);
 const updateSubjects=()=>{
  const previous=subject.value;
  const matching=state.subjects.filter(item=>(!scheme.value||item.scheme===scheme.value)&&(!branch.value||item.branch===branch.value)&&(!semester.value||Number(item.semester)===Number(semester.value)));
  subject.innerHTML=`<option value="">All subjects in this filter</option>${matching.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}${item.verified?"":" (unverified)"}</option>`).join("")}`;
  if(matching.some(item=>item.id===previous))subject.value=previous;
 };
 const updateBranches=async()=>{
  if(filtersLocked)return;
  const params=new URLSearchParams();
  if(scheme.value)params.set("scheme",scheme.value);
  if(semester.value)params.set("semester",semester.value);
  const available=await api("/api/branches?"+params);
  const previous=branch.value;
  branch.innerHTML=`<option value="">All catalog branches</option>${available.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  if(available.includes(previous))branch.value=previous;
  else if(available.includes(state.user.branch))branch.value=state.user.branch;
 };
 const updateOptions=async()=>{
  const params=new URLSearchParams();
  if(preset.skillId)params.set("skillId",preset.skillId);
  if(preset.weeklyStage)params.set("weeklyStage",String(preset.weeklyStage));
  if(!filtersLocked){
   if(scheme.value)params.set("scheme",scheme.value);
   if(branch.value)params.set("branch",branch.value);
   if(semester.value)params.set("semester",semester.value);
   if(subject.value)params.set("subjectId",subject.value);
  }
  if(topic.value)params.set("topic",topic.value);
  if(difficulty.value&&difficulty.value!=="Any")params.set("difficulty",difficulty.value);
  const data=await api("/api/exams/options?"+params);
  const topics=data.topics||[];
  const currentTopic=topic.value;
  topic.innerHTML=`<option value="">All available topics</option>${topics.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  const resetTopic=Boolean(currentTopic&&!topics.includes(currentTopic));
  if(topics.includes(currentTopic))topic.value=currentTopic;
  const difficulties=data.difficulties||[];
  const currentDifficulty=difficulty.value;
  difficulty.innerHTML=`<option value="Any">Any available difficulty</option>${["Easy","Medium","Hard"].map(value=>`<option value="${value}">${value}${difficulties.includes(value)?"":" (no matching questions yet)"}</option>`).join("")}`;
  difficulty.value=currentDifficulty;
  if(resetTopic){await updateOptions();return}
  const available=Number(data.available)||0;
  const previousCount=Number(count.value);
  count.innerHTML=Array.from({length:Math.min(50,available)},(_,index)=>`<option value="${index+1}">${index+1}</option>`).join("");
  count.disabled=!available;
  if(available)count.value=String(previousCount>=1&&previousCount<=available?previousCount:Math.min(5,available));
  availability.textContent=available?`${available} question${available===1?"":"s"} currently available for these choices.`:"No questions match these selections. Choose another subject, topic, or difficulty.";
  start.disabled=!available;
 };
 if(!filtersLocked){
  await updateBranches();
  updateSubjects();
  scheme.addEventListener("change",async()=>{try{await updateBranches();updateSubjects();await updateOptions()}catch(error){availability.textContent=error.message;start.disabled=true;toast(error.message)}});
  semester.addEventListener("change",async()=>{try{await updateBranches();updateSubjects();await updateOptions()}catch(error){availability.textContent=error.message;start.disabled=true;toast(error.message)}});
  branch.addEventListener("change",()=>{updateSubjects();updateOptions().catch(error=>{availability.textContent=error.message;start.disabled=true;toast(error.message)})});
  subject.addEventListener("change",()=>updateOptions().catch(error=>{availability.textContent=error.message;start.disabled=true;toast(error.message)}));
 }
 topic.addEventListener("change",()=>updateOptions().catch(error=>{availability.textContent=error.message;start.disabled=true;toast(error.message)}));
 difficulty.addEventListener("change",()=>updateOptions().catch(error=>{availability.textContent=error.message;start.disabled=true;toast(error.message)}));
 await updateOptions();
 start.addEventListener("click",async()=>{
  start.disabled=true;
  try{
   const body={
    subjectId:filtersLocked?"":subject.value,
    skillId:preset.skillId||"",
    topic:topic.value,
    difficulty:difficulty.value,
    count:Number(count.value),
    durationMinutes:Number(document.querySelector("#examDuration").value),
    weekly:Boolean(preset.weekly),
    weeklyStage:preset.weeklyStage||0,
    scheme:filtersLocked?"":scheme.value,
    branch:filtersLocked?"":branch.value,
    semester:filtersLocked?"":semester.value
   };
   const data=await api("/api/exams/start",{method:"POST",body:JSON.stringify(body)});
   state.pendingExam=null;
   startExam(data);
  }catch(error){toast(error.message);start.disabled=false}
 });
}
function startExam(data){
 state.exam={...data,answers:{},marked:{},current:0,remaining:data.durationSeconds,deadline:Date.parse(data.startedAt)+data.durationSeconds*1000,interval:null,submitting:false,submitted:false};
 const setup=document.querySelector("#examSetup");if(setup)setup.hidden=true;
 renderExam();
}
function renderExam(){
 const ex=state.exam;if(!ex||ex.submitted)return;
 ex.current=Math.max(0,Math.min(ex.current,ex.questions.length-1));
 const q=ex.questions[ex.current];
 document.querySelector("#examWorkspace").innerHTML=`<div class="exam-layout"><div class="card question-card"><div class="card-header"><h2>Question ${ex.current+1} of ${ex.questions.length}</h2><span class="tag">${esc(q.topic||"Practice")}</span></div><div class="card-body"><h3>${esc(q.question)}</h3><div class="question-options">${q.options.map((option,index)=>`<label class="option ${ex.answers[q.id]===index?"selected":""}"><input type="radio" name="answer" value="${index}" ${ex.answers[q.id]===index?"checked":""}><span>${String.fromCharCode(65+index)}. ${esc(option)}</span></label>`).join("")}</div><div class="exam-nav"><button class="secondary-btn" id="prevQ" ${ex.current===0?"disabled":""}>Previous</button><button class="secondary-btn" id="markReview">${ex.marked[q.id]?"Remove review mark":"Mark for review"}</button><button class="primary-btn" id="nextQ">${ex.current===ex.questions.length-1?"Submit examination":"Next"} ${icon("arrow-right")}</button></div></div></div><aside class="card exam-side"><h3>Time remaining</h3><div id="timer" class="timer" aria-live="polite"></div><p class="exam-counter">Answered ${Object.keys(ex.answers).length} / ${ex.questions.length}</p><p class="exam-counter">Marked for review ${Object.keys(ex.marked).length}</p><div class="question-grid">${ex.questions.map((question,index)=>`<button type="button" aria-label="Question ${index+1}${ex.answers[question.id]!==undefined?", answered":", unanswered"}${ex.marked[question.id]?", marked for review":""}" class="${ex.answers[question.id]!==undefined?"answered":""} ${ex.marked[question.id]?"review":""} ${index===ex.current?"current":""}" data-index="${index}">${index+1}</button>`).join("")}</div><button class="secondary-btn" id="submitExam" style="width:100%;margin-top:14px" ${ex.submitting?"disabled":""}>Submit now</button></aside></div>`;
 document.querySelectorAll('[name="answer"]').forEach(radio=>radio.addEventListener("change",()=>{ex.answers[q.id]=Number(radio.value);renderExam()}));
 document.querySelectorAll(".question-grid button").forEach(button=>button.addEventListener("click",()=>{ex.current=Number(button.dataset.index);renderExam()}));
 document.querySelector("#prevQ").addEventListener("click",()=>{if(ex.current>0){ex.current--;renderExam()}});
 document.querySelector("#markReview").addEventListener("click",()=>{if(ex.marked[q.id])delete ex.marked[q.id];else ex.marked[q.id]=true;renderExam()});
 document.querySelector("#nextQ").addEventListener("click",()=>ex.current===ex.questions.length-1?submitExam():(ex.current++,renderExam()));
 document.querySelector("#submitExam").addEventListener("click",submitExam);
 updateTimer();
 if(!ex.interval)ex.interval=setInterval(updateTimer,1000);
}
function updateTimer(){
 const ex=state.exam;if(!ex||ex.submitted)return;
 ex.remaining=Math.max(0,Math.ceil((ex.deadline-Date.now())/1000));
 const timer=document.querySelector("#timer");
 if(timer)timer.textContent=`${String(Math.floor(ex.remaining/60)).padStart(2,"0")}:${String(ex.remaining%60).padStart(2,"0")}`;
 if(ex.remaining<=0)submitExam();
}
async function submitExam(){
 const ex=state.exam;if(!ex||ex.submitting||ex.submitted)return;
 ex.submitting=true;
 if(ex.interval){clearInterval(ex.interval);ex.interval=null}
 const button=document.querySelector("#submitExam");if(button)button.disabled=true;
 try{
  const result=await api("/api/exams/submit",{method:"POST",body:JSON.stringify({sessionId:ex.sessionId,answers:ex.answers})});
  ex.submitted=true;state.exam=null;state.results.unshift(result);renderResult(result);
  if(result.type==="weekly")state.weeklyStages=await api("/api/weekly/stages");
  if(result.type==="skill")state.skills=await api("/api/skills");
 }catch(error){
  ex.submitting=false;
  toast(error.message);
  updateTimer();
 }
}
async function openResult(id){
 try{
  const result=await api("/api/exams/results/"+encodeURIComponent(id));
  if(state.exam?.interval)clearInterval(state.exam.interval);
  state.exam=null;
  const setup=document.querySelector("#examSetup");if(setup)setup.hidden=true;
  renderResult(result);
 }catch(error){toast(error.message)}
}
function renderResult(result){
 const workspace=document.querySelector("#examWorkspace");if(!workspace)return;
 workspace.innerHTML=`<div class="card result-sheet"><div class="card-header"><div><h2>Examination result</h2><p>${esc(result.skillName||result.subjectName)} · ${new Date(result.submittedAt).toLocaleString()}</p></div><span class="status-pill ${result.passed?"":"pending"}">${result.passed?"Passed":"Needs revision"}</span></div><div class="card-body"><div class="grid-4">${stat("circle-check-big",result.correct,"Correct answers","of "+result.total)}${stat("x-circle",result.incorrect,"Incorrect","")}${stat("circle-dashed",result.unanswered,"Unanswered","")}${stat("gauge",result.percentage+"%","Score","60% pass mark")}</div><p class="result-time">Time taken: ${Math.floor((result.timeTaken||0)/60)}m ${String((result.timeTaken||0)%60).padStart(2,"0")}s${result.timedOut?" · Time expired":""}</p><h3 class="review-heading">Answer review</h3>${(result.details||[]).map(detail=>`<div class="progress-item answer-review"><div class="subject-mark">${detail.correct?"✓":detail.unanswered?"—":"×"}</div><div class="progress-info"><strong>${esc(detail.question)}</strong><p>Your answer: ${esc(detail.selectedAnswerText||detail.options?.[detail.selected]||"Not answered")}</p><p>Correct answer: ${esc(detail.correctAnswerText)}</p><p>${esc(detail.explanation||"")}</p></div></div>`).join("")}<div class="result-actions"><button class="secondary-btn" type="button" onclick="window.print()">Print / Save PDF</button><button class="primary-btn" type="button" onclick="location.hash='analytics'">Back to analytics</button></div></div></div>`;
 if(window.lucide)lucide.createIcons();
}

function analytics(){
 const charts=state.results.length?`<div class="grid-equal"><div class="card"><div class="card-header"><h2>Subject-wise average score</h2></div><div class="card-body chart-wrap"><canvas id="subjectChart"></canvas></div></div><div class="card"><div class="card-header"><h2>Score trend</h2></div><div class="card-body chart-wrap"><canvas id="progressAnalyticsChart"></canvas></div></div><div class="card"><div class="card-header"><h2>Answer breakdown</h2></div><div class="card-body chart-wrap"><canvas id="answerChart"></canvas></div></div></div>`:`<div class="card"><div class="empty-state">${icon("chart-no-axes-combined")}<h3>No assessment data yet</h3><p>Complete an examination to see your scores, trends and answer breakdown here.</p><button class="primary-btn" onclick="location.hash='exams'">Start an examination</button></div></div>`;
 const history=state.results.length?`<div class="table-scroll"><table class="table"><thead><tr><th>Assessment</th><th>Score</th><th>Correct</th><th>Incorrect</th><th>Date</th><th>Review</th></tr></thead><tbody>${state.results.map(result=>`<tr><td>${esc(result.skillName||result.subjectName)} <span class="tag">${esc(result.type||"practice")}</span></td><td>${Number(result.percentage)||0}%</td><td>${Number(result.correct)||0}</td><td>${Number(result.incorrect)||0}</td><td>${new Date(result.submittedAt).toLocaleDateString()}</td><td><button class="secondary-btn view-result" type="button" data-result-id="${esc(result.id)}">View result</button></td></tr>`).join("")}</tbody></table></div>`:`<div class="empty-state">Your assessment history will appear here after your first test.</div>`;
 return `<div class="page-header"><div><h1>Performance Analytics</h1><p>Scores and progress calculated from your saved examinations.</p></div>${state.results.length?`<button class="secondary-btn" onclick="downloadReport()">${icon("download")}Download CSV</button>`:""}</div>${charts}<div class="card" style="margin-top:16px"><div class="card-header"><h2>Assessment history</h2></div><div class="card-body">${history}</div></div>`;
}
function renderAnalytics(){
 if(!state.results.length||typeof Chart==="undefined"){
  if(state.results.length)document.querySelectorAll(".chart-wrap").forEach(element=>element.innerHTML='<p class="empty-state">Charts could not load. Saved results are still available in the assessment history.</p>');
  return;
 }
 const chronological=state.results.slice().sort((a,b)=>new Date(a.submittedAt)-new Date(b.submittedAt));
 const bySubject=new Map();
 for(const result of state.results){
  const name=result.skillName||result.subjectName||"Practice Examination";
  const group=bySubject.get(name)||{total:0,count:0};
  group.total+=Number(result.percentage)||0;group.count+=1;bySubject.set(name,group);
 }
 const subjectLabels=[...bySubject.keys()];
 const subjectValues=[...bySubject.values()].map(group=>Math.round(group.total/group.count));
 const trendLabels=chronological.map((result,index)=>new Date(result.submittedAt).toLocaleDateString()||`Exam ${index+1}`);
 const trendValues=chronological.map(result=>Number(result.percentage)||0);
 const makeChart=(canvas,type,data,options)=>{
  if(!canvas)return;
  const existing=Chart.getChart(canvas);if(existing)existing.destroy();
  new Chart(canvas,{type,data,options});
 };
 makeChart(document.querySelector("#subjectChart"),"bar",{labels:subjectLabels,datasets:[{label:"Average percentage",data:subjectValues,backgroundColor:"#4f46e5",borderRadius:6}]},{maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,max:100}}});
 makeChart(document.querySelector("#progressAnalyticsChart"),"line",{labels:trendLabels,datasets:[{label:"Score",data:trendValues,borderColor:"#0f4c81",backgroundColor:"rgba(15,76,129,.12)",fill:true,tension:.3}]},{maintainAspectRatio:false,scales:{y:{beginAtZero:true,max:100}}});
 const answerTotal=["correct","incorrect","unanswered"].map(key=>state.results.reduce((sum,result)=>sum+Number(result[key]||0),0));
 makeChart(document.querySelector("#answerChart"),"doughnut",{labels:["Correct","Incorrect","Unanswered"],datasets:[{data:answerTotal,backgroundColor:["#10b981","#ef4444","#cbd5e1"]}]},{maintainAspectRatio:false,plugins:{legend:{position:"bottom"}}});
}
function bindAnalytics(){
 document.querySelectorAll(".view-result").forEach(button=>button.addEventListener("click",()=>{state.pendingResultId=button.dataset.resultId;location.hash="exams"}));
}
function downloadReport(){
 const quote=value=>`"${String(value??"").replace(/"/g,'""')}"`;
 const rows=[["Assessment","Type","Score","Correct","Incorrect","Unanswered","Time taken (seconds)","Date"],...state.results.map(result=>[result.skillName||result.subjectName,result.type,result.percentage,result.correct,result.incorrect,result.unanswered,result.timeTaken,result.submittedAt])];
 const csv=rows.map(row=>row.map(quote).join(",")).join("\r\n");
 const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="academic-progress-report.csv";link.click();URL.revokeObjectURL(url);
}

function skills(){return `<div class="page-header"><div><h1>Skills Development</h1><p>Study roadmaps and skill-specific practice from the local question bank.</p></div></div><div class="skills-grid">${state.skills.map(skill=>{const attempts=state.results.filter(result=>result.type==="skill"&&result.skillId===skill.id);const best=attempts.length?Math.max(...attempts.map(result=>Number(result.percentage)||0)):null;return `<article class="card skill-card"><div class="skill-card-status"><span class="tag">${esc(skill.difficulty)}</span><span class="status-pill ${skill.progress==="Completed"?"":"pending"}">${esc(skill.progress||"Not started")}</span></div><h3>${esc(skill.name)}</h3><p>${esc(skill.description)}</p><h4>Learning roadmap</h4><div class="module-list">${(skill.roadmap||[]).map(item=>`<span>${esc(item)}</span>`).join("")}</div><h4>Learning resources</h4><div class="module-list">${(skill.resources||[]).map(item=>`<span>${esc(item)}</span>`).join("")}</div><p class="skill-result-meta">${attempts.length?`${attempts.length} saved assessment${attempts.length===1?"":"s"} · Best score ${best}%`:"No skill assessments yet"}</p><button class="primary-btn skill-assessment" type="button" data-id="${esc(skill.id)}">Start skill assessment</button></article>`}).join("")||`<div class="empty-state">No skill roadmaps are available.</div>`}</div>`}
function bindSkills(){document.querySelectorAll(".skill-assessment").forEach(button=>button.addEventListener("click",()=>startSkillAssessment(button.dataset.id)))}
function startSkillAssessment(skillId){state.pendingExam={skillId};location.hash="exams"}
function placementSkillId(item){const title=String(item.title||"").toLowerCase();if(title.includes("data structure"))return "skill-dsa";if(title.includes("dbms")||title.includes("sql"))return "skill-dbms";if(title.includes("operating"))return "skill-os";if(title.includes("network"))return "skill-cn";if(title.includes("programming")||title.includes("coding"))return "skill-c";return ""}
function placement(){return `<div class="page-header"><div><h1>Placement Preparation</h1><p>Preparation outlines are local examples. Start practice only where a matching question bank exists.</p></div></div><div class="placement-grid">${state.placements.map(item=>{const skillId=placementSkillId(item);return `<article class="card placement-card"><span class="tag">${esc(item.category)}</span><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p>${skillId?`<button class="secondary-btn placement-practice" type="button" data-skill="${skillId}">Practice ${esc(state.skills.find(skill=>skill.id===skillId)?.name||"")} questions ${icon("arrow-right")}</button>`:`<p class="form-hint">No matching local question bank is available for this category yet.</p>`}</article>`}).join("")}</div><div class="card" style="margin-top:16px"><div class="card-header"><h2>Internship and career links</h2></div><div class="card-body">${state.internships.map(item=>`<div class="progress-item"><div class="subject-mark">${esc(String(item.company||"?")[0])}</div><div class="progress-info"><strong>${esc(item.title)}</strong><p style="margin:4px 0;color:var(--muted);font-size:12px">${esc(item.company)} · ${esc(item.type)}</p><p class="form-hint">${item.verified?"Career portal link; current openings are not confirmed.":"Example resource; not a verified live opportunity."}</p></div><a class="secondary-btn" href="${esc(item.applyUrl)}" target="_blank" rel="noopener">Open career site ${icon("external-link")}</a></div>`).join("")}</div></div>`}
function bindPlacement(){document.querySelectorAll(".placement-practice").forEach(button=>button.addEventListener("click",()=>startSkillAssessment(button.dataset.skill)))}

function resume(){
 const fields=[
  ["name","Full name","input","text"],["title","Professional title","input","text"],["email","Email","input","email"],
  ["phone","Phone","input","tel"],["location","Location","input","text"],["summary","Career objective or summary","textarea",3],
  ["education","Education details","textarea",3],["college","College","input","text"],["degree","Degree","input","text"],
  ["branch","Branch","input","text"],["graduationYear","Graduation year","input","text"],["cgpa","CGPA or percentage","input","text"],
  ["skills","Technical skills","textarea",3],["projects","Projects","textarea",2],["projectDescription","Project descriptions","textarea",3],
  ["internships","Internships","textarea",2],["workExperience","Work experience","textarea",3],
  ["certifications","Certifications","textarea",2],["achievements","Achievements","textarea",2],
  ["languages","Languages","input","text"],["linkedin","LinkedIn profile","input","url"],
  ["github","GitHub profile","input","url"],["portfolio","Portfolio URL","input","url"]
 ];
 const formFields=fields.map(([name,label,type,attr])=>{
  const control=type==="textarea"?`<textarea name="${name}" rows="${attr}"></textarea>`:`<input name="${name}" type="${attr}" ${name==="name"||name==="email"?"required":""} ${name==="name"?`value="${esc(state.user.name)}"`:name==="email"?`value="${esc(state.user.email)}"`:""}>`;
  return `<label>${label}${control}</label>`;
 }).join("");
 return `<div class="page-header"><div><h1>Resume Builder</h1><p>Enter your details to build a live resume preview. Only saved information appears in the preview.</p></div><button class="secondary-btn" type="button" onclick="window.print()">${icon("printer")}Print / Save PDF</button></div><div class="resume-layout"><form id="resumeForm" class="card resume-form"><div class="resume-form-grid">${formFields}</div><button class="primary-btn" type="submit">Save resume ${icon("save")}</button></form><article class="resume-preview" id="resumePreview" aria-label="Live resume preview"><header class="resume-header"><h1 data-preview="name"></h1><p data-preview="title"></p><div class="resume-contact" data-preview="contact"></div></header><section data-section="summary"></section><section data-section="education"></section><section data-section="skills"></section><section data-section="projects"></section><section data-section="internships"></section><section data-section="workExperience"></section><section data-section="certifications"></section><section data-section="achievements"></section><section data-section="languages"></section><section data-section="profiles"></section><p class="resume-empty">Your preview will appear here as you add details.</p></article></div>`;
}
function bindResume(){
 const form=document.querySelector("#resumeForm"),preview=document.querySelector("#resumePreview");
 const sections={summary:"Profile",education:"Education",skills:"Technical skills",projects:"Projects",internships:"Internships",workExperience:"Work experience",certifications:"Certifications",achievements:"Achievements",languages:"Languages"};
 const updatePreview=body=>{
  preview.querySelector('[data-preview="name"]').textContent=body.name||"";
  preview.querySelector('[data-preview="title"]').textContent=body.title||"";
  const contact=["email","phone","location"].map(key=>body[key]).filter(Boolean);
  preview.querySelector('[data-preview="contact"]').textContent=contact.join(" · ");
  const education=[body.degree,body.branch,body.college,body.graduationYear,body.cgpa].filter(Boolean).join(" · ");
  const content={...body,education:[body.education,education].filter(Boolean).join("\n")};
  let hasContent=Boolean(body.name||body.title||contact.length);
  for(const [key,title] of Object.entries(sections)){
   const section=preview.querySelector(`[data-section="${key}"]`);
   const value=String(content[key]||"").trim();
   section.innerHTML=value?`<h2>${title}</h2><p>${esc(value).replace(/\r?\n/g,"<br>")}</p>`:"";
   if(value)hasContent=true;
  }
  const profiles=[["LinkedIn",body.linkedin],["GitHub",body.github],["Portfolio",body.portfolio]].filter(([,value])=>value);
  const profileSection=preview.querySelector('[data-section="profiles"]');
  profileSection.innerHTML=profiles.length?`<h2>Profiles</h2><p>${profiles.map(([label,value])=>`${label}: ${esc(value)}`).join("<br>")}</p>`:"";
  if(profiles.length)hasContent=true;
  preview.querySelector(".resume-empty").hidden=hasContent;
 };
 const readForm=()=>Object.fromEntries(new FormData(form));
 form.addEventListener("input",()=>updatePreview(readForm()));
 api("/api/resume").then(saved=>{
  if(saved){
   if(!saved.summary&&typeof saved.objective==="string")saved.summary=saved.objective;
   for(const [key,value] of Object.entries(saved)){if(form.elements[key]&&typeof value==="string")form.elements[key].value=value}
  }
  updatePreview(readForm());
 }).catch(error=>toast(error.message));
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  const body=readForm();
  try{
   const saved=await api("/api/resume",{method:"POST",body:JSON.stringify(body)});
   updatePreview(saved);toast("Resume saved");
  }catch(error){toast(error.message)}
 });
}
function profile(){return `<div class="page-header"><div><h1>My Profile</h1><p>Manage your account and optional academic preferences.</p></div></div><div class="profile-layout"><aside class="card profile-card"><div class="avatar-large">${esc(state.user.name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase())}</div><h2>${esc(state.user.name)}</h2><p>${esc(state.user.email)}</p><span class="tag">Student</span></aside><form id="profileForm" class="card resume-form"><div class="form-grid profile-form-grid"><label>Full name<input name="name" value="${esc(state.user.name)}" required></label><label>College (optional)<input name="college" value="${esc(state.user.college||"")}"></label><label>Branch (optional)<select name="branch"><option value="">Not selected</option>${state.branches.map(branch=>`<option value="${esc(branch)}" ${branch===state.user.branch?"selected":""}>${esc(branch)}</option>`).join("")}</select></label><label>Scheme (optional)<select name="scheme"><option value="">Not selected</option>${state.schemes.map(scheme=>`<option value="${esc(scheme)}" ${scheme===state.user.scheme?"selected":""}>${esc(scheme)}</option>`).join("")}</select></label><label>Semester<select name="semester">${state.semesters.map(semester=>`<option value="${semester}" ${Number(semester)===Number(state.user.semester||1)?"selected":""}>${semester}</option>`).join("")}</select></label><label>Career goal (optional)<input name="careerGoal" value="${esc(state.user.careerGoal||"")}"></label></div><button class="primary-btn" type="submit">Save changes ${icon("save")}</button></form></div>`}
function bindProfile(){
 document.querySelector("#profileForm").addEventListener("submit",async event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.target));body.semester=Number(body.semester);try{const user=await api("/api/students/profile",{method:"PUT",body:JSON.stringify(body)});state.user=user;document.querySelector("#topName").textContent=user.name;document.querySelector("#topMeta").textContent=`Student · Semester ${user.semester||1}`;document.querySelector("#avatar").textContent=user.name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase();toast("Profile updated");route("profile")}catch(error){toast(error.message)}});
 const logout=document.createElement("button");logout.type="button";logout.className="secondary-btn";logout.style.marginTop="12px";logout.innerHTML=`${icon("log-out")} Sign out`;
 document.querySelector("#profileForm").appendChild(logout);
 logout.addEventListener("click",async()=>{logout.disabled=true;try{await api("/api/auth/logout",{method:"POST",body:"{}"});window.location.assign("/login.html")}catch(error){logout.disabled=false;toast(error.message)}});
}

function updateWorkspaceStatus(){
 const label=document.querySelector("#workspaceStatus");
 if(!label)return;
 fetch(resolveApiUrl("/api/health"),{credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(info=>{
  if(!info)return;
  label.textContent=info.storage==="blobs"?"Cloud storage synced":"Local workspace";
 }).catch(()=>{});
}
function getNotifications(){
 const items=[];
 const nextStage=state.weeklyStages.find(stage=>stage.status==="current");
 if(nextStage)items.push({title:`Week ${nextStage.id} unlocked`,body:nextStage.title,href:"#weekly"});
 if(!state.user?.branch||!state.user?.scheme)items.push({title:"Complete your profile",body:"Set your branch and scheme for tailored subject filters.",href:"#profile"});
 if(!state.results.length)items.push({title:"Take your first practice exam",body:"Track scores and unlock analytics insights.",href:"#exams"});
 return items;
}
function bindNotifications(){
 const btn=document.querySelector("#notificationBtn"),panel=document.querySelector("#notificationPanel"),dot=document.querySelector("#notificationDot");
 if(!btn||!panel)return;
 const render=()=>{
  const items=getNotifications();
  if(dot)dot.hidden=!items.length;
  panel.innerHTML=`<div class="notification-head"><strong>Workspace updates</strong></div>${items.length?items.map(item=>`<a class="notification-item" href="${item.href}"><strong>${esc(item.title)}</strong><span>${esc(item.body)}</span></a>`).join(""):`<p class="notification-empty">You are all caught up.</p>`}`;
  panel.querySelectorAll("a").forEach(link=>link.addEventListener("click",()=>{panel.hidden=true;btn.setAttribute("aria-expanded","false")}));
 };
 render();
 btn.addEventListener("click",event=>{
  event.stopPropagation();
  const willOpen=panel.hidden;
  if(willOpen)render();
  panel.hidden=!willOpen;
  btn.setAttribute("aria-expanded",String(willOpen));
 });
 document.addEventListener("click",event=>{
  if(!panel.hidden&&!panel.contains(event.target)&&!btn.contains(event.target)){
   panel.hidden=true;
   btn.setAttribute("aria-expanded","false");
  }
 });
}
document.addEventListener("DOMContentLoaded",()=>{init().finally(()=>{const l=document.querySelector("#appLoading");if(l)setTimeout(()=>l.remove(),150)})});
