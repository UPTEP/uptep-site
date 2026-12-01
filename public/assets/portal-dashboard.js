'use strict';
// UPTEP+ in the game, Alliance › Tableau de bord (chefs only): one compact row per member.
// Started by portal.js once the userscript token is received; data comes from the "alliance-dashboard" action.
window.uptepDashboard=(()=>{
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const time=iso=>iso?Date.parse(iso):null;
 const date=(iso,withTime=true)=>iso?new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',...(withTime?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(iso)):'—';
 const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
 const VIEWS={follow:'Suivi',buildings:'Bâtiments',research:'Recherches'};
 let api=null,root=null,data=null,view='follow';
 // Sort per view: column key and direction. Follow starts with the members who have nothing running.
 const sorts={follow:{key:'running',dir:1},buildings:{key:'name',dir:1},research:{key:'name',dir:1}};
 // Follow view: everything, or only the constructions or the researches (running, finished and demands).
 const KINDS={all:'Tout',construction:'Constructions',recherche:'Recherches'};let kind='all';
 try{const saved=localStorage.getItem('uptep-dashboard-view');if(VIEWS[saved])view=saved;const k=localStorage.getItem('uptep-dashboard-kind');if(KINDS[k])kind=k;}catch{}
 const running=row=>kind==='all'?row.running:row.running.filter(w=>w.kind===kind);
 // The server gives one item per kind: the latest finished one, the oldest demand.
 const pick=(byKind,latest)=>{if(kind!=='all')return byKind[kind];const items=Object.values(byKind).filter(Boolean).sort((a,b)=>time(a.at)-time(b.at));return (latest?items[items.length-1]:items[0])??null;};

 const label=item=>item.label+(item.level?' niv. '+item.level:'');
 // Where a running or finished work comes from: read in the game, a convoy demand, or both.
 const SOURCES={game:['🎮','Relevé dans le jeu par UPTEP+'],demand:['📦','Lancement confirmé sur une demande de convoi'],both:['🎮📦','Relevé dans le jeu et demande de convoi']};
 // Sort values: null always goes to the end, except "nothing running", which comes first in ascending order.
 function followValue(row,key){
  if(key==='name')return row.name;
  if(key==='running')return row.works.length?Math.min(...row.works.map(w=>time(w.at))):-Infinity;
  if(key==='last'||key==='pending')return row[key]?time(row[key].at):null;
  return null;
 }
 function levelValue(row,group,key){
  if(key==='name')return row.name;
  if(key==='synced')return time(row[group+'_at']);
  return row[group][key];
 }
 function sorted(rows,value){
  const {key,dir}=sorts[view];
  return [...rows].sort((a,b)=>{
   const x=value(a,key),y=value(b,key);
   if(x===y)return collator.compare(a.name,b.name);
   if(x===null)return 1;if(y===null)return -1;
   return (typeof x==='string'?collator.compare(x,y):x<y?-1:1)*dir;
  });
 }
 // Sortable header: a button in the cell, aria-sort on the active column. Levels start from the highest.
 function header(key,text,title,firstDir=1){
  const th=el('th');const b=el('button','pd-sort',text);b.type='button';if(title)b.title=title;
  const s=sorts[view];if(s.key===key)th.setAttribute('aria-sort',s.dir===1?'ascending':'descending');
  b.addEventListener('click',()=>{sorts[view]=s.key===key?{key,dir:-s.dir}:{key,dir:firstDir};render();});
  th.append(b);return th;
 }
 function cellItems(td,items,prefix){
  if(!items.length){td.append(el('span','pd-none','—'));return;}
  for(const item of items){const line=el('div','pd-item'),name=el('span','pd-object',label(item));const src=SOURCES[item.source];if(src){const icon=el('span','pd-source',src[0]);icon.title=src[1];icon.setAttribute('aria-label',src[1]);name.append(' ',icon);}line.append(name,el('span','pd-date',prefix+' '+date(item.at)));td.append(line);}
 }
 function followTable(){
  const table=el('table','pd-table pd-follow'),head=el('tr');
  head.append(header('name','Membre'),header('running','En cours','Trié par date de fin : un membre qui a plusieurs travaux en cours a une ligne pour chacun'),header('last','Dernière terminée'),header('pending','Demande en attente','La plus ancienne demande pas encore validée'));
  table.append(el('thead'));table.tHead.append(head);const body=el('tbody');
  // Sorted by end, each running work has its own line at its own date: a member with two appears twice.
  const rows=data.rows.map(row=>({name:row.name,works:running(row),last:pick(row.last,true),pending:pick(row.pending,false),total:running(row).length}));
  const lines=sorts.follow.key==='running'?rows.flatMap(row=>row.total>1?row.works.map((work,i)=>({...row,works:[work],rank:i+1})):[row]):rows;
  for(const row of sorted(lines,followValue)){
   const tr=el('tr');if(!row.total)tr.className='pd-idle';
   const name=el('th','pd-name',row.name);name.scope='row';
   if(row.rank){const tag=el('span','pd-rank',` ${row.rank}/${row.total}`);tag.title=`Travail ${row.rank} sur ${row.total} en cours`;name.append(tag);}
   const run=el('td'),last=el('td'),pending=el('td');
   cellItems(run,row.works,'fin');cellItems(last,row.last?[row.last]:[],'fin');cellItems(pending,row.pending?[row.pending]:[],'du');
   tr.append(name,run,last,pending);body.append(tr);
  }
  table.append(body);return table;
 }
 function levelTable(group){
  const columns=data.columns[group],stale=Date.now()-data.stale_days*86400000;
  const table=el('table','pd-table pd-levels'),head=el('tr');
  head.append(header('name','Membre'));
  for(const c of columns)head.append(header(c.key,c.short,c.label,-1));
  head.append(header('synced','Relevé','Date du dernier relevé UPTEP+',-1));
  table.append(el('thead'));table.tHead.append(head);const body=el('tbody');
  for(const row of sorted(data.rows,(r,k)=>levelValue(r,group,k))){
   const at=row[group+'_at'],old=!at||time(at)<stale,tr=el('tr');
   const name=el('th','pd-name',row.name);name.scope='row';tr.append(name);
   for(const c of columns){const v=row[group][c.key];const td=el('td',v===null?'pd-none':old?'pd-stale':'',v===null?'—':String(v));td.title=c.label;tr.append(td);}
   const synced=el('td',old?'pd-synced pd-stale':'pd-synced',at?date(at,false):'—');synced.title=at?'Relevé du '+date(at):'Aucun relevé UPTEP+ de la page '+(group==='buildings'?'Construction':'Laboratoire')+' : niveaux saisis sur le site, ou inconnus';tr.append(synced);
   body.append(tr);
  }
  table.append(body);return table;
 }
 function render(){
  if(!data)return;
  const tabs=el('div','pd-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Tableau affiché');
  for(const [key,text] of Object.entries(VIEWS)){const b=el('button','pd-tab',text);b.type='button';b.setAttribute('aria-pressed',String(view===key));b.addEventListener('click',()=>{view=key;try{localStorage.setItem('uptep-dashboard-view',key);}catch{}render();});tabs.append(b);}
  const shown=view==='follow'?kind:view==='buildings'?'construction':'recherche';
  const idle=data.rows.filter(r=>!r.running.some(w=>shown==='all'||w.kind===shown)).length;
  const counts=el('p','pd-counts',`${data.rows.length} membres · ${idle} sans ${shown==='all'?'construction ni recherche':shown} en cours`);
  const filter=el('div','pd-tabs pd-kinds');filter.setAttribute('role','group');filter.setAttribute('aria-label','Filtrer le suivi');
  for(const [key,text] of Object.entries(KINDS)){const b=el('button','pd-tab pd-kind',text);b.type='button';b.dataset.kind=key;b.setAttribute('aria-pressed',String(kind===key));b.addEventListener('click',()=>{kind=key;try{localStorage.setItem('uptep-dashboard-kind',key);}catch{}render();root.querySelector(`[data-kind="${key}"]`)?.focus();});filter.append(b);}
  const wrap=el('div','pd-scroll');wrap.append(view==='follow'?followTable():levelTable(view));
  const note=el('p','pd-note',view==='follow'
   ?'En cours et terminées : 🎮 relevé dans le jeu quand le membre ouvre sa page Construction ou Laboratoire (UPTEP+), 📦 lancement confirmé sur une demande de convoi. Un membre sans UPTEP+ n’a que ses demandes. Clique sur un titre de colonne pour trier.'
   :`Niveaux relevés par UPTEP+ quand le membre ouvre sa page ${view==='buildings'?'Construction':'Laboratoire'}. En gris : relevé de plus de ${data.stale_days} jours. Clique sur un titre de colonne pour trier.`);
  root.replaceChildren(el('h1','pd-title','Tableau de bord'),tabs,...(view==='follow'?[filter]:[]),counts,wrap,note);
 }
 async function load(){
  root.setAttribute('aria-busy','true');
  try{data=await api({action:'alliance-dashboard'});render();}
  catch(e){const status=document.getElementById('access-status');if(status)status.textContent='';root.replaceChildren(el('p','pd-error',e.message||'Tableau de bord indisponible.'));}
  finally{root.removeAttribute('aria-busy');}
 }
 return {start(fn,node){api=fn;root=node;load();}};
})();
