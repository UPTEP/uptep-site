function convoyAutoBadge(doc){const badge=doc.createElement('span');badge.textContent='Auto production';badge.title='Le demandeur produit lui-même ses ressources. L’envoi vers cette demande est désactivé.';badge.style.cssText='display:inline-block;vertical-align:middle;margin-left:7px;padding:2px 7px;border:1px solid #928443;border-radius:10px;background:#eee0a0;color:#5b4d19;font:11px/1.4 Verdana,sans-serif;';return badge;}
// Read semantic lines rather than layout classes: standard/C+ pages can use
// strong/span, nested markup, images or plain resource labels, and table rows.
// All projected deductions are display-only. The persisted remainder is untouched.
function convoyColonyCapacity(value){
 const number=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(v)&&BigInt(v)<=9223372036854775807n?BigInt(v):null;
 if(typeof value==='string')return number(value);
 if(!value||typeof value!=='object'||!Array.isArray(value.gains))return null;
 let capacity=number(value.own);if(capacity===null)return null;
 const transfer=t=>{const terrain=number(t?.terrain);return terrain===null||!Number.isInteger(t?.percent)||t.percent<0||t.percent>100?null:terrain*BigInt(t.percent)/100n;};
 if(value.loss!==null&&value.loss!==undefined){const loss=transfer(value.loss);if(loss===null||loss>capacity)return null;capacity-=loss;}
 for(const t of value.gains){const gain=transfer(t);if(gain===null)return null;capacity+=gain;}
 return capacity;
}
function convoyProductionEstimate(d){
 const integer=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(v)&&BigInt(v)<=9223372036854775807n?BigInt(v):null;
 const tdc=integer(d.production?.tdc),capacity=d.production?.colonies_included?convoyColonyCapacity(d.production.capacity_per_cycle):tdc,apples=integer(d.nbpomme_restant),wood=integer(d.nbmateriaux_restant);
 if(tdc===null||capacity===null||apples===null||wood===null)return {tdc,cycles:null,reason:'Données de capacité manquantes'};
 let harvested=0n;const projection=d.production?.projection;
 if(projection){
  if(projection.history_complete!==true||!Array.isArray(projection.segments))return {tdc,cycles:null,reason:'Historique de TdC incomplet depuis le point de départ'};
  for(const segment of projection.segments){const cycles=integer(segment.cycles),rate=convoyColonyCapacity(segment.capacity_per_cycle);if(cycles===null||rate===null)return {tdc,cycles:null,reason:'Historique de capacité illisible'};harvested+=cycles*rate;}
 }
 const remaining=apples+wood>harvested?apples+wood-harvested:0n;
 if(remaining>0n&&capacity===0n)return {tdc,cycles:null,reason:'Capacité de récolte nulle'};
 const cycles=remaining===0n?0n:(remaining+capacity-1n)/capacity;
 let finish_at=null,minutes=cycles*30n;
 if(projection&&cycles>0n){const anchor=Date.parse(projection.anchor_at),at=Date.parse(projection.calculated_at);const elapsed=integer(projection.elapsed_cycles);
  if(!Number.isFinite(anchor)||!Number.isFinite(at)||elapsed===null)return {tdc,cycles:null,reason:'Date de calcul indisponible'};
  const finish=anchor+Number(elapsed+cycles)*1800000;
  if(Number.isFinite(finish)&&Math.abs(finish)<=8640000000000000){finish_at=finish;minutes=BigInt(Math.max(0,Math.ceil((finish-at)/60000)));}
 }
 return {tdc,cycles,minutes,harvested,remaining,finish_at,capacity};
}
function convoyProductionMinutes(minutes){const days=minutes/1440n,hours=minutes/60n%24n,rest=minutes%60n;return [days?days.toLocaleString('fr-FR')+' j':'',hours?hours+' h':'',rest?rest+' min':''].filter(Boolean).join(' ')||'0 min';}
function convoyProductionDuration(cycles){return convoyProductionMinutes(cycles*30n);}
function readCommerceConvoys(doc,baseUrl,now) {
 const root=doc.getElementById('centre');if(!root)return [];
 const lines=[];let line={text:'',links:[]};
 const flush=()=>{if(line.text.trim())lines.push(line);line={text:'',links:[]};};
 function walk(node){
  if(node.nodeType===3){line.text+=node.nodeValue;return;}
  if(node.nodeType!==1||node.matches('script,style,nav,form,[data-uptep-convoy-ui]'))return;
  if(node.tagName==='BR'){flush();return;}
  const block=/^(DIV|P|TR|H[1-6]|LI)$/.test(node.tagName);if(block)flush();
  if(node.tagName==='A')line.links.push({node,offset:line.text.length});
  if(node.tagName==='IMG')line.text+=' '+(node.getAttribute('alt')||'')+' ';
  else {if(node.tagName==='TD')line.text+=' ';for(const child of node.childNodes)walk(child);}
  if(block)flush();
 }
 walk(root);flush();const rows=[],seen=new Set();
 for(const line of lines){
  // Keep string offsets while normalizing space characters (one for one).
  const text=line.text.replace(/[\u00a0\u202f]/g,' ');
  const pattern=/Vous allez livrer\s+(\d[\d ]*?)\s*(?:nourritures?)?\s+et\s+(\d[\d ]*?)\s*(?:mat[eé]riaux?)?\s+[àa]\s+(.+?)\s+dans\s+((?:\d+\s*[jHhms]\s*)+)/g;
  const matches=[...text.matchAll(pattern)];
  for(let index=0;index<matches.length;index++){
   const m=matches[index],end=matches[index+1]?.index??text.length;
   const links=line.links.filter(l=>l.offset>=m.index&&l.offset<end);
   const cancel=links.find(({node})=>{try{const u=new URL(node.getAttribute('href'),baseUrl);return u.origin===new URL(baseUrl).origin&&u.pathname.toLowerCase()==='/commerce.php'&&/^[1-9]\d{0,18}$/.test(u.searchParams.get('annuler')||'');}catch{return false;}});
   if(!cancel)continue; // No stable game ID: never guess and risk duplicate debits.
   const gameId=new URL(cancel.node.getAttribute('href'),baseUrl).searchParams.get('annuler');if(seen.has(gameId))continue;
   const recipient=links.find(({node})=>{try{const u=new URL(node.getAttribute('href'),baseUrl);return u.origin===new URL(baseUrl).origin&&u.pathname.toLowerCase()==='/membre.php'&&u.searchParams.has('Pseudo');}catch{return false;}});
   const target=m[3].trim();if(recipient&&new URL(recipient.node.getAttribute('href'),baseUrl).searchParams.get('Pseudo')!==target)continue;
   const apples=m[1].replace(/\s/g,''),wood=m[2].replace(/\s/g,'');
   if([apples,wood].some(n=>!/^\d{1,19}$/.test(n)||BigInt(n)>9223372036854775807n)||BigInt(apples)+BigInt(wood)===0n)continue;
   const duration=m[4].replace(/\s/g,'').toLowerCase().match(/^(?:(\d+)j)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);if(!duration)continue;
   const seconds=[86400,3600,60,1].reduce((n,f,i)=>n+Number(duration[i+1]||0)*f,0);if(seconds<1||seconds>366*86400)continue;
   const signature=JSON.stringify([gameId,target,apples,wood]);let arrival;
   try{const cache=JSON.parse(cancel.node.dataset.uptepConvoyTime||'null');if(cache?.signature===signature)arrival=cache.arrival;}catch{}
   if(!arrival){arrival=new Date(now+seconds*1000).toISOString().replace(/\.\d{3}Z$/,'Z');cancel.node.dataset.uptepConvoyTime=JSON.stringify({signature,arrival});}
   rows.push({game_id:gameId,target,apples:BigInt(apples).toString(),wood:BigInt(wood).toString(),arrival,anchor:cancel.node});seen.add(gameId);
  }
 }
 return rows;
}
function convoyInputNumber(raw){
 const m=String(raw).trim().replace(/[\s\u00a0\u202f]/g,'').toLowerCase().match(/^(\d+)(?:[.,](\d+))?([kmg]?)$/);
 if(!m)throw Error('Quantité invalide : entier, 1,5k, 2m ou 3g.');const power={'':0,k:3,m:6,g:9}[m[3]],fraction=m[2]||'';
 if(/[^0]/.test(fraction.slice(power)))throw Error('Les quantités doivent être entières.');
 const value=BigInt(m[1]+fraction.slice(0,power).padEnd(power,'0'));if(value>9223372036854775807n)throw Error('Quantité trop grande.');return String(value);
}
function convoyGameValue(doc,name){
 const script=[...doc.scripts].map(n=>n.textContent).find(s=>/function\s+(?:max_convoi|maj_input_convoi)\s*\(/.test(s));if(!script)throw Error('Capacité de transport non reconnue. Aucun envoi.');
 const matches=[...script.matchAll(new RegExp('var\\s+'+name+'\\s*=\\s*(\\d+)\\s*;','g'))];if(!matches.length||matches.some(m=>m[1]!==matches[0][1]))throw Error('Données du jeu non reconnues : '+name+'. Aucun envoi.');return BigInt(matches[0][1]);
}
function convoyRequiredWorkers(apples,wood,level){
 const total=BigInt(apples)+BigInt(wood),capacity=20n+BigInt(level);
 return (total*2n+capacity-1n)/capacity;
}
// Largest convoy for a demand without uncovering the hunting field: workers beyond the TdC only
// (as the game's first "max" click), 10 resources each +5 % per aphid stable level, capped by the
// stock and the remaining demand. A short capacity is split in proportion to what is still asked;
// whatever one resource cannot use goes to the other.
function convoyMaxOrder({apples,wood,workers,terrain,level,needApples,needWood}){
 const min=(a,b)=>a<b?a:b,stockApples=BigInt(apples),stockWood=BigInt(wood),askApples=BigInt(needApples),askWood=BigInt(needWood);
 const free=BigInt(workers)-BigInt(terrain),capacity=free>0n?free*(20n+BigInt(level))/2n:0n;
 const capApples=min(askApples,stockApples),capWood=min(askWood,stockWood);
 if(askApples+askWood===0n)return {apples:0n,wood:0n,free,capacity,limit:'done'};
 if(capacity===0n)return {apples:0n,wood:0n,free,capacity,limit:'workers'};
 if(capApples+capWood<=capacity)return {apples:capApples,wood:capWood,free,capacity,limit:capApples===askApples&&capWood===askWood?'demand':'stock'};
 let sendApples=min(capApples,capacity*askApples/(askApples+askWood));
 const sendWood=min(capWood,capacity-sendApples);sendApples=min(capApples,capacity-sendWood);
 return {apples:sendApples,wood:sendWood,free,capacity,limit:'workers'};
}
function convoyNativeForm(doc,win,pseudo,order){
 if(doc.getElementById('pseudo')?.textContent.trim()!==pseudo||doc.getElementById('tag_alliance')?.textContent.trim()!=='UPTEP')throw Error('Le compte connecté au jeu a changé ou la session a expiré.');
 const form=doc.querySelector('[name="pseudo_convoi"]')?.closest('form');
 if(!form||form.method.toLowerCase()!=='post'||new URL(form.getAttribute('action')||'',win.location.href).pathname.toLowerCase()!=='/commerce.php'||new URL(form.getAttribute('action')||'',win.location.href).origin!==win.location.origin)throw Error('Formulaire de convoi non reconnu. Aucun envoi.');
 for(const key of ['t','nbNourriture','nbMateriaux','nbOuvriere'])if(!form.querySelector('[name="'+key+'"]'))throw Error('Formulaire de convoi incomplet. Aucun envoi.');
 if(!form.querySelector('[name=t]').value)throw Error('Jeton du jeu absent. Recharge la page.');
 const variable=name=>convoyGameValue(doc,name);
 const bonus=variable('bonus'),food=variable('max_nourriture'),wood=variable('max_materiaux'),workers=variable('max_ouvriere');
 const apples=BigInt(order.apples),materials=BigInt(order.wood),total=apples+materials,needed=convoyRequiredWorkers(apples,materials,bonus);
 if(total===0n||apples>food||materials>wood||needed>workers)throw Error('Ressources ou ouvrières insuffisantes dans le jeu.');
 const params=new URLSearchParams();for(const [key,value] of new win.FormData(form)){if(typeof value!=='string')throw Error('Formulaire inattendu.');params.append(key,value);}
 for(const [key,value] of Object.entries({pseudo_convoi:order.target,nbNourriture:order.apples,nbMateriaux:order.wood,nbOuvriere:String(needed),input_nbNourriture:order.apples,input_nbMateriaux:order.wood,input_nbOuvriere:String(needed),ratio_nourriture:String(Number(apples)/Number(total)),convoi:form.querySelector('[name=convoi]')?.value||'Lancer le convoi'}))params.set(key,value);
 return params;
}
function mountConvoys(context,auth,serverTime,travelData=null,stockAccess=false){
 const {document:doc,window:win}=context;if(win.location.pathname.toLowerCase()!=='/commerce.php'||!auth)return ()=>{};
 const root=doc.getElementById('centre');if(!root)return ()=>{};
 const key='uptep-convoys-s5:'+context.pseudo,pending=new Set(),controllers=new Set(),estimateRows=new Map();let projectionRefreshAt=0,projectionRefreshing=false,projectionGeneration=0;let stopped=false,busy=false,reloading=false,transportDoc=doc;
 const base=Date.parse(serverTime)||Date.now(),started=win.performance.now(),now=()=>base+win.performance.now()-started,iso=()=>new Date(now()).toISOString().replace(/\.\d{3}Z$/,'Z');
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;},fmt=n=>new Intl.NumberFormat('fr-FR').format(BigInt(n));
 const icon=kind=>{const image=el('img');image.src='/images/icone/'+({apples:'icone_pomme.png',wood:'icone_bois.png',workers:'icone_ouvriere.png'}[kind]);image.alt='';image.setAttribute('aria-hidden','true');image.width=kind==='workers'?25:20;image.style.cssText='height:auto;vertical-align:middle;margin-right:5px;';return image;};
 const box=el('section');box.id='uptep-convoys';box.dataset.uptepConvoyUi='1';box.style.cssText='box-sizing:border-box;margin:18px auto;padding:16px;max-width:900px;background:#d7c384;color:#000;border:1px solid #887749;border-radius:0;font:13px Verdana;';
 const buttonStyle=el('style');buttonStyle.textContent=`#uptep-convoys button:where(:not(.uptep-modal-close)){box-sizing:border-box;margin:3px 5px 3px 0!important;padding:4px 9px!important;border:1px solid #938355!important;border-radius:3px!important;background:#ffffff38!important;color:#302b18!important;font:11px/1.4 Verdana,sans-serif!important;box-shadow:none!important;cursor:pointer;transition:background-color .12s,border-color .12s}#uptep-convoys button:where(:not(.uptep-modal-close)):hover:not(:disabled){background:#ffffff65!important;border-color:#6c613f!important}#uptep-convoys button[data-uptep-primary="1"],#uptep-convoys button[role="tab"][aria-selected="true"],#uptep-convoys .uptep-demand-actions button:first-child{background:#525543!important;border-color:#525543!important;color:#fff3d3!important}#uptep-convoys button[data-uptep-primary="1"]:hover:not(:disabled),#uptep-convoys button[role="tab"][aria-selected="true"]:hover:not(:disabled),#uptep-convoys .uptep-demand-actions button:first-child:hover:not(:disabled){background:#64694f!important}#uptep-convoys button[role="tab"]{margin:0!important;padding:6px 10px!important}#uptep-convoys button:disabled{opacity:.45;cursor:not-allowed}#uptep-convoys button:focus-visible{outline:2px solid #254e59;outline-offset:2px}`;buttonStyle.textContent+='#uptep-convoys select{box-sizing:border-box;appearance:none;-webkit-appearance:none;min-height:28px;max-width:100%;margin:4px 0 8px;padding:5px 30px 5px 10px;border:1px solid #938355;border-radius:3px;background-color:#e8dab0;background-image:linear-gradient(45deg,transparent 50%,#525543 50%),linear-gradient(135deg,#525543 50%,transparent 50%);background-position:right 13px center,right 9px center;background-size:4px 4px;background-repeat:no-repeat;color:#302b18;font:12px/1.4 Verdana,sans-serif;box-shadow:inset 0 1px 0 #ffffff38;cursor:pointer;transition:background-color .12s,border-color .12s}#uptep-convoys select:hover:not(:disabled){background-color:#f0e3be;border-color:#6c613f}#uptep-convoys select:focus-visible{outline:2px solid #254e59;outline-offset:2px}#uptep-convoys select:disabled{opacity:.45;cursor:not-allowed}#uptep-convoys select option{background:#eee2bb;color:#302b18}@media(forced-colors:active){#uptep-convoys select{appearance:auto;background-image:none}}';box.append(buttonStyle);
 const title=el('h2','Demandes de convois UPTEP'),status=el('p'),refresh=el('button','Actualiser les demandes'),recovery=el('div'),list=el('div');refresh.type='button';status.setAttribute('role','status');
 box.append(title,el('p','Choisis les quantités puis clique sur Envoyer : le convoi part dans le jeu et sa déclaration UPTEP suit automatiquement. Les ouvrières au travail peuvent être utilisées, comme dans le formulaire du jeu.'),refresh,status,recovery,list);
 const tabs=el('div'),waiting=el('div'),createPanel=el('div'),tabButtons={},panels={},tabLoads={};tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Demandes de convois');tabs.style.cssText='display:flex;flex-wrap:wrap;gap:5px;margin:10px 0;border-bottom:1px solid #887749;padding-bottom:7px;';
 let activeTab='current',pendingVersion=0,management=null;
 function addTab(id,label,panel,onSelect=null){
  const button=el('button',label);button.type='button';button.id='uptep-convoys-tab-'+id;button.setAttribute('role','tab');button.setAttribute('aria-controls','uptep-convoys-panel-'+id);button.style.cssText='padding:8px 12px;border:1px solid #887749;cursor:pointer;';
  tabButtons[id]=button;panels[id]=panel;tabLoads[id]=onSelect;panel.id='uptep-convoys-panel-'+id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);panel.hidden=id!==activeTab;button.setAttribute('aria-selected',String(id===activeTab));button.tabIndex=id===activeTab?0:-1;button.addEventListener('click',()=>showTab(id));
  button.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const ids=Object.keys(panels).filter(key=>!tabButtons[key].hidden),index=ids.indexOf(id),next=event.key==='Home'?0:event.key==='End'?ids.length-1:(index+(event.key==='ArrowRight'?1:ids.length-1))%ids.length;showTab(ids[next]);tabButtons[ids[next]].focus();});tabs.append(button);if(panel!==list)box.append(panel);
  return {setVisible(visible){button.hidden=!visible;if(!visible){panel.hidden=true;if(activeTab===id)showTab('current',true);}}};
 }
 list.before(tabs);addTab('current','Demandes en cours',list);addTab('pending','En attente de validation',waiting,loadPending);addTab('create','Faire une demande',createPanel);
 function showTab(id,force=false){if((busy&&!force)||!panels[id]||tabButtons[id].hidden)return;activeTab=id;for(const key of Object.keys(panels)){panels[key].hidden=key!==id;tabButtons[key].setAttribute('aria-selected',String(key===id));tabButtons[key].tabIndex=key===id?0:-1;tabButtons[key].style.background=key===id?'#525543':'#d7c384';tabButtons[key].style.color=key===id?'#d3d9b8':'#302b18';}refresh.hidden=id==='create';if(tabLoads[id])Promise.resolve(tabLoads[id]()).catch(e=>{if(!stopped)status.textContent=e.message;});}
 // Pending demands can be sorted by the end of the requester's works of the same kind, to validate first those
 // with nothing running. With two running, the last to end counts: the requester's queue is then free. Unknown works go last.
 const sortKey='uptep-pending-sort';let pendingData=null,pendingSort='id';try{const saved=win.localStorage.getItem(sortKey);if(['previous','validated'].includes(saved))pendingSort=saved;}catch{}
 const previousEnd=d=>Array.isArray(d.travaux)?(d.travaux.length?Math.max(...d.travaux.map(w=>uptepLaunchTime(w.at)??Infinity)):Infinity):d.lancement_precedent?uptepLaunchTime(d.lancement_precedent.fin_construction)??Infinity:Infinity;
 // Requesters never validated, then those whose last validated demand is the oldest.
 const lastValidated=d=>d.derniere_validation?uptepLaunchTime(d.derniere_validation.date_validation)??-Infinity:-Infinity;
 async function loadPending(){const version=++pendingVersion;waiting.textContent='Chargement…';const data=await api({action:'convoy-pending'});if(stopped||version!==pendingVersion)return;management?.acceptPermissions(data.permissions);pendingData=data;renderPending();}
 function renderPending(){const data=pendingData;if(!data)return;waiting.replaceChildren();
  if(data.demands.length>1){const bar=el('label','Trier par : '),select=el('select');bar.style.cssText='display:block;margin:4px 0 6px;font-size:12px;';for(const [value,text] of [['id','Numéro de demande'],['previous','Fin de la dernière construction ou recherche en cours'],['validated','Date de la dernière demande validée']]){const option=el('option',text);option.value=value;select.append(option);}select.value=pendingSort;select.className='uptep-pending-sort';select.addEventListener('change',()=>{pendingSort=select.value;try{win.localStorage.setItem(sortKey,pendingSort);}catch{}renderPending();waiting.querySelector('.uptep-pending-sort')?.focus();});bar.append(select);waiting.append(bar);}
  const key=pendingSort==='previous'?previousEnd:pendingSort==='validated'?lastValidated:null;
  const demands=key?[...data.demands].sort((a,b)=>key(a)-key(b)||Number(a.id)-Number(b.id)):data.demands;
  for(const d of demands){const row=el('article');row.style.cssText='padding:10px 0;border-bottom:1px solid #b39b61;';const heading=el('h3',`#${d.id} · ${d.target||d.pseudo_demandeur} · ${d.objet||'Demande'}${d.niveau?' niveau '+d.niveau:''}`);heading.style.cssText='margin:0 0 6px;font-size:15px;line-height:1.35;';if(d.auto_production)heading.append(convoyAutoBadge(doc));row.append(heading);const amounts=el('p');amounts.style.cssText='margin:0;font-size:13px;';amounts.append(icon('apples'),doc.createTextNode(fmt(d.nbpomme_restant)+' pommes · '),icon('wood'),doc.createTextNode(fmt(d.nbmateriaux_restant)+' matériaux'));const meta=el('div');meta.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:5px 14px;margin-bottom:5px;';const badge=el('span','À valider');badge.title='En attente de validation — envoi indisponible.';badge.style.cssText='padding:3px 8px;border:1px solid #887749;border-radius:10px;background:#eee0ad;font-size:11px;line-height:1.3;';meta.append(amounts,badge);const created=new Date(d.date_demande);if(Number.isFinite(created.getTime())){const stamp=el('time','Demandée le '+created.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'})+' à '+created.toLocaleTimeString('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'})+' (Paris)');stamp.dateTime=created.toISOString();stamp.className='uptep-pending-created';stamp.style.cssText='font-size:11px;color:#655a37;';meta.append(stamp);}row.append(meta,...uptepLaunchLines(doc,d,true));const note=text=>{const p=el('p',text);p.style.cssText='margin:0 0 6px;font-size:12px;color:#5a4a1e;';row.append(p);};if(Array.isArray(d.travaux)?!d.travaux.length:pendingSort==='previous'&&!d.lancement_precedent)note(`❔ Aucune ${d.type_construction==='recherche'?'recherche':'construction'} précédente connue`);
   if(/^\d{4}-\d{2}-\d{2}$/.test(d.date_souhaitee||''))note('📅 Date de validation souhaitée : '+uptepWantedLabel(d.date_souhaitee,d.heure_souhaitee));
   {const v=d.derniere_validation;note(v?`✅ Dernière demande validée : #${v.id} · ${v.objet||'Demande'}${v.niveau?' niv. '+v.niveau:''} · le ${uptepLaunchDate(v.date_validation)}`:'✅ Aucune demande validée auparavant');}management?.decorate(row,d);waiting.append(row);}if(!data.demands.length)waiting.append(el('p','Aucune demande en attente de validation.'));}
 if(typeof mountConvoyManagement==='function')management=mountConvoyManagement(context,{api,exclusive,addTab,status,box,tabs,refreshCurrent:async()=>{await load();if(activeTab==='pending')await loadPending();}});
 const stock=stockAccess&&management&&typeof mountConvoyStock==='function'?mountConvoyStock(context,{api,management,box,now,isActive:()=>activeTab==='current',changed:()=>estimateRows.forEach(view=>view.limit())}):null;
 const requestForm=el('form'),requestFields={},requestNotice=el('p');requestForm.id='uptep-convoy-request-form';requestNotice.setAttribute('role','status');
 createPanel.append(el('p','Crée une demande pour '+context.pseudo+'. Elle apparaîtra en attente de validation.'),requestForm,requestNotice);
 for(const [name,label,type,value] of [['apples','Pommes','text','0'],['wood','Matériaux','text','0'],['object','Construction ou recherche','text',''],['level','Niveau','number','1'],['wanted_date','Date de validation souhaitée (facultative)','date',''],['wanted_time','Heure de validation souhaitée (facultative)','time',''],['auto_production','Auto production','checkbox','']]){
  const wrap=el('label',label+' '),input=el('input');input.name=name;input.type=type;input.defaultValue=value;input.value=value;input.required=!['wanted_date','wanted_time','auto_production'].includes(name);wrap.style.cssText='display:block;margin:9px 0;';input.style.cssText='display:block;box-sizing:border-box;width:100%;max-width:340px;padding:5px;margin-top:4px;';
  if(name==='apples'||name==='wood'){input.inputMode='decimal';wrap.prepend(icon(name));}if(type==='checkbox'){input.style.cssText='width:auto;margin:0 6px 0 0;vertical-align:middle;accent-color:#525543;';wrap.style.cssText='display:flex;align-items:center;gap:6px;margin:9px 0;';}if(name==='object')input.maxLength=160;if(name==='level'){input.min='1';input.max='999';}wrap.append(input);requestForm.append(wrap);requestFields[name]=input;
 }
 const createButton=el('button','Créer la demande');createButton.type='submit';createButton.dataset.uptepPrimary='1';requestForm.append(createButton);
 const requestKey=key+':new-demand';
 function restoreRequest(){const raw=win.localStorage.getItem(requestKey);if(!raw)return null;const job=JSON.parse(raw);if(!job||job.action!=='convoy-create'||!job.request_key)throw Error('Demande à vérifier sur UPTEP avant une nouvelle création.');for(const [name,input] of Object.entries(requestFields)){if(input.type==='checkbox'){input.checked=job[name]===true;input.disabled=true;input.dataset.unavailable='1';}else input.value=job[name]??'';input.readOnly=true;}createButton.textContent='Réessayer la création';requestNotice.textContent='Une création attend sa confirmation. Réessaie : la même demande ne sera pas créée deux fois.';return job;}
 try{restoreRequest();}catch(e){requestNotice.textContent=e.message;}
 requestForm.addEventListener('submit',event=>{event.preventDefault();exclusive(async()=>{
  let job=restoreRequest();if(!job){job={action:'convoy-create',request_key:win.crypto.randomUUID(),confirmed:true,apples:convoyInputNumber(requestFields.apples.value),wood:convoyInputNumber(requestFields.wood.value),object:requestFields.object.value.trim(),level:requestFields.level.value,wanted_date:requestFields.wanted_date.value||null,wanted_time:requestFields.wanted_time.value||null,auto_production:requestFields.auto_production.checked};if(BigInt(job.apples)+BigInt(job.wood)===0n)throw Error('Renseigne au moins une quantité positive.');if(uptepWantedError(job.wanted_date,job.wanted_time))throw Error(uptepWantedError(job.wanted_date,job.wanted_time));if(!job.object||!/^[1-9][0-9]{0,2}$/.test(job.level))throw Error('Renseigne la construction ou recherche et un niveau de 1 à 999.');win.localStorage.setItem(requestKey,JSON.stringify(job));}
  requestNotice.textContent='Création de la demande…';
  try{const result=await api(job);win.localStorage.removeItem(requestKey);requestForm.reset();for(const input of Object.values(requestFields)){input.readOnly=false;delete input.dataset.unavailable;input.disabled=false;}createButton.textContent='Créer la demande';requestNotice.textContent='✓ Demande #'+result.demand_id+' créée, en attente de validation.';await loadPending();}
  catch(e){if(e.status===400||e.status===422){win.localStorage.removeItem(requestKey);for(const input of Object.values(requestFields)){input.readOnly=false;delete input.dataset.unavailable;input.disabled=false;}createButton.textContent='Créer la demande';}else restoreRequest();requestNotice.textContent=e.message;throw e;}
 });});
 showTab('current');
 const native=doc.querySelector('[name=pseudo_convoi]')?.closest('table.simulateur');if(native){
  const theme=win.getComputedStyle(native);
  if(theme.backgroundColor!=='rgba(0, 0, 0, 0)'&&theme.backgroundColor!=='transparent')box.style.backgroundColor=theme.backgroundColor;
  box.style.color=theme.color;box.style.fontFamily=theme.fontFamily;native.before(box);
 }else root.append(box);
 function alive(){if(stopped)throw Error('Module rechargé.');if(doc.getElementById('pseudo')?.textContent.trim()!==context.pseudo||doc.getElementById('tag_alliance')?.textContent.trim()!=='UPTEP')throw Error('Le compte connecté a changé.');}
 function read(){const raw=win.localStorage.getItem(key);if(!raw)return null;let value;try{value=JSON.parse(raw);}catch{throw Error('Suivi local illisible. Vérifie tes convois avant toute nouvelle tentative.');}if(!value||!['sending','uncertain','game-sent','done'].includes(value.state)||!value.order)throw Error('Suivi local invalide.');return value;}
 function save(record){win.localStorage.setItem(key,JSON.stringify(record));}
 function lock(value){busy=value;box.setAttribute('aria-busy',String(value));for(const node of box.querySelectorAll('input,button'))node.disabled=value||node.dataset.unavailable==='1';}
 async function exclusive(fn){if(busy||reloading)return;if(!win.navigator.locks){status.textContent='Utilise la page HTTPS dans un navigateur prenant en charge le verrouillage des envois.';return;}lock(true);try{let failure;
   const run=async held=>{try{if(!held)throw Error('Un envoi est en cours dans un autre onglet.');alive();await fn();}catch(e){failure=e;}};
   let callback=run;
   // Firefox requires an exported callback and a page-owned Promise here.
   // Keep errors in the userscript realm; release the lock only after all work settles.
   if(typeof exportFunction==='function'&&win.wrappedJSObject){
    const pageWindow=win.wrappedJSObject;
    callback=exportFunction(held=>new pageWindow.Promise(exportFunction(resolve=>{run(held).then(()=>{resolve();});},pageWindow)),pageWindow);
   }
   await win.navigator.locks.request(key,{ifAvailable:true},callback);if(failure)throw failure;}catch(e){if(!stopped)status.textContent=e.message;}finally{if(!stopped&&!reloading){lock(false);showRecovery();}}}

 function api(payload){return new Promise((resolve,reject)=>{
  if(stopped)return reject(Error('Module rechargé.'));const frame=el('iframe');frame.hidden=true;frame.title='Convois UPTEP';frame.referrerPolicy='no-referrer';frame.src='https://uptep.top/portal.php?bridge=convoys';const requestId=win.crypto.randomUUID();let timer;
  const cancel=()=>finish(Error('Module rechargé.'));function finish(error,result){win.clearTimeout(timer);win.removeEventListener('message',receive);frame.remove();pending.delete(cancel);error?reject(error):resolve(result);}
  function receive(event){if(event.origin!=='https://uptep.top'||event.source!==frame.contentWindow)return;if(event.data?.type==='uptep-ready')frame.contentWindow.postMessage({type:'uptep-auth',token:auth.token,pseudo:context.pseudo,convoy:{...payload,requestId}},'https://uptep.top');if(event.data?.type==='uptep-convoy-result'&&event.data.requestId===requestId){if(!event.data.ok)return finish(Object.assign(Error(event.data.error||'UPTEP indisponible.'),{status:event.data.status||0}));
   // Firefox/Violentmonkey must resolve a value created in this userscript realm.
   // Parse before removing the frame; never hand an external object to Promise.resolve.
   let result;try{const serialized=typeof event.data.result_json==='string'?event.data.result_json:JSON.stringify(event.data.result);result=JSON.parse(serialized);}catch{return finish(Error('Réponse UPTEP illisible. Réessaie la même opération.'));}finish(null,result);
  }}
  pending.add(cancel);win.addEventListener('message',receive);timer=win.setTimeout(()=>finish(Error('UPTEP ne répond pas.')),20000);doc.body.append(frame);
 });}
 async function game(params){alive();const controller=new win.AbortController();controllers.add(controller);const timer=win.setTimeout(()=>controller.abort(),20000);try{const r=await win.fetch(new URL('/commerce.php',win.location.href).href,{method:params?'POST':'GET',credentials:'same-origin',cache:'no-store',...(params?{headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params.toString()}:{}),signal:controller.signal});if(!r.ok||new URL(r.url).origin!==win.location.origin)throw Error('Réponse du jeu indisponible.');return await r.text();}finally{win.clearTimeout(timer);controllers.delete(controller);}}
 // Keep Documents out of async return values: Firefox probes their protected `then` property.
 function gameDocument(text){return new win.DOMParser().parseFromString(text,'text/html');}
 function findSent(html,record){return readCommerceConvoys(html,win.location.href,now()).filter(r=>!record.before.includes(r.game_id)&&r.target===record.order.target&&r.apples===record.order.apples&&r.wood===record.order.wood);}
 async function declare(record){
  if(record.state!=='game-sent')throw Error('Envoi du jeu non confirmé.');status.textContent='Convoi envoyé dans le jeu. Enregistrement sur UPTEP…';
  const {anchor,...sent}=record.sent;const result=await api({action:'convoy-declare',...sent,demand_id:record.order.demand_id,sent_at:record.at,confirmed:true});
  record.state='done';record.result=result;save(record);if(!stopped){status.textContent='✓ Convoi envoyé et déclaré. Actualisation de la page…';reloading=true;win.location.replace('/commerce.php');}
 }
 async function send(order,{force=false,adjusted}={}){await exclusive(async()=>{
  const existing=read();if(existing&&existing.state!=='done')throw Error('Un envoi précédent doit être vérifié ou déclaré avant de continuer.');
  status.textContent='Vérification de la demande, des ressources et des ouvrières…';if(force&&!win.confirm('Cette demande est verrouillée : le stock simulé et les convois en route la couvrent déjà. Envoyer quand même ?')){status.textContent='Envoi annulé.';return;}
  const readiness=await api({action:'convoy-check',...order,adjust:true,...(force?{force:true}:{})});alive();
  if(readiness.auto_production)throw Error('Envoi désactivé : cette demande est en auto production.');
  // At most what is missing is sent (known again at this instant: someone may have sent meanwhile).
  if(readiness.envoi&&(readiness.envoi.apples!==order.apples||readiness.envoi.wood!==order.wood)){order={...order,apples:readiness.envoi.apples,wood:readiness.envoi.wood};adjusted?.(order);}
  const excess=readiness.overage;if(excess&&(BigInt(excess.pommes)>0n||BigInt(excess.materiaux)>0n)&&!win.confirm('Attention, le montant envoyé dépasse le restant demandé de '+fmt(excess.pommes)+' pommes et '+fmt(excess.materiaux)+' matériaux. Confirmer cet envoi ?')){status.textContent='Envoi annulé. Tu peux modifier les quantités.';return;}
  const before=gameDocument(await game());transportDoc=before;const params=convoyNativeForm(before,win,context.pseudo,order);alive();
  const record={state:'sending',at:iso(),order,before:readCommerceConvoys(before,win.location.href,now()).map(r=>r.game_id)};save(record);
  try{
   status.textContent='Envoi du convoi dans Fourmizzz…';const response=gameDocument(await game(params)),matches=findSent(response,record);
   if(matches.length!==1){record.state='uncertain';save(record);throw Error('Le jeu n’a pas confirmé un convoi unique. Vérifie l’envoi ci-dessous ; aucun renvoi automatique.');}
   const {anchor,...sent}=matches[0];record.sent=sent;record.state='game-sent';save(record);transportDoc=response;await declare(record);
  }catch(e){if(record.state==='sending'){record.state='uncertain';save(record);}throw Error(e.message+(record.state==='game-sent'?' Le convoi est déjà parti : utilise « Réessayer la déclaration UPTEP ».':''));}
 });}
 function showRecovery(){
  recovery.replaceChildren();let record;try{record=read();}catch(e){status.textContent=e.message;return;}if(!record||record.state==='done')return;
  recovery.append(el('p',`Envoi à suivre : ${record.order.target} · ${fmt(record.order.apples)} pommes / ${fmt(record.order.wood)} matériaux · demande #${record.order.demand_id}.`));
  const retry=el('button',record.state==='game-sent'?'Réessayer la déclaration UPTEP':'Vérifier si le convoi est parti');retry.type='button';retry.addEventListener('click',()=>exclusive(async()=>{
   record=read();if(!record||record.state==='done')return;
   if(record.state!=='game-sent'){const html=gameDocument(await game()),matches=findSent(html,record);if(matches.length!==1)throw Error('Impossible d’identifier un seul nouveau convoi. Vérifie les convois dans le jeu et sur UPTEP. Aucun nouvel envoi effectué.');const {anchor,...sent}=matches[0];record.sent=sent;record.state='game-sent';save(record);}
   await declare(record);
  }));recovery.append(retry);
  if(record.state!=='game-sent'){const reset=el('button','J’ai vérifié : aucun convoi n’est parti');reset.type='button';reset.addEventListener('click',()=>exclusive(async()=>{const latest=read();if(!latest||latest.state==='done'||latest.state==='game-sent')throw Error('L’état a changé, recharge la page.');if(win.confirm('Après vérification dans le jeu : confirmes-tu qu’aucun convoi n’est parti ? Cette action autorise un nouvel envoi.')){win.localStorage.removeItem(key);status.textContent='Tu peux préparer un nouvel envoi.';}}));recovery.append(doc.createTextNode(' '),reset);}
 }
 // A demand is a card: one bar per resource asked (stock simulé, en route, manquant) with what is missing on the right,
 // the calculation behind "Détails". A covered demand folds to one line until it is opened. Resources not asked are
 // left out. The filter only hides cards: amounts being typed stay.
 const KINDS=[['apples','Pommes','pommes','nbpomme'],['wood','Matériaux','matériaux','nbmateriaux']],openDetails=new Set(),openCovered=new Set();
 const big=v=>{try{return BigInt(v??0);}catch{return 0n;}},share=(part,whole)=>whole>0n?Math.max(0,Math.min(100,Number(part*10000n/whole)/100)):0;
 const shortDate=at=>new Date(at).toLocaleString('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 const percent=n=>n.toLocaleString('fr-FR',{maximumFractionDigits:n<10&&n>0?1:0})+' %';
 const cardStyle=el('style');cardStyle.textContent=`#uptep-convoys .uptep-convoy-filters{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 14px;margin:4px 0 10px}
#uptep-convoys .uptep-convoy-filters [role=group]{display:inline-flex;border:1px solid #887749;border-radius:5px;overflow:hidden}
#uptep-convoys .uptep-convoy-filters [role=group] button{margin:0!important;padding:5px 12px!important;border:0!important;border-right:1px solid #887749!important;border-radius:0!important;font-size:12px!important}
#uptep-convoys .uptep-convoy-filters [role=group] button:last-child{border-right:0!important}
#uptep-convoys .uptep-convoy-filters button[aria-pressed=true]{background:#525543!important;color:#fff3d3!important}
#uptep-convoys .uptep-convoy-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:#5d5233}
#uptep-convoys .uptep-convoy-legend span{display:inline-flex;align-items:center;gap:5px}#uptep-convoys .uptep-convoy-legend i{display:inline-block;width:18px;height:9px;border-radius:3px}
#uptep-convoys .uptep-card{margin:0 0 10px;padding:11px 14px 9px;border:1px solid #b09a5e;border-radius:6px;background:#ffffff2e;box-shadow:0 1px 2px #5e4d1f1f}
#uptep-convoys .uptep-card[hidden]{display:none}
#uptep-convoys .uptep-card-covered{background:#ffffff17;padding-bottom:10px}
#uptep-convoys .uptep-card-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 9px}
#uptep-convoys .uptep-card-head h3{margin:0;font:700 15px/1.35 Georgia,'Times New Roman',serif;color:#33291a}
#uptep-convoys .uptep-chip{display:inline-block;padding:1px 9px;border-radius:10px;font:700 11px/1.55 Verdana,sans-serif;white-space:nowrap;background:#dfae52;color:#3b2f1e}
#uptep-convoys .uptep-chip[data-kind=covered]{background:#6c8457;color:#fff}#uptep-convoys .uptep-chip[data-kind=relay]{background:#ffffff40;box-shadow:inset 0 0 0 1px #887749}
#uptep-convoys .uptep-card-meta{display:flex;gap:4px 12px;margin-left:auto;font-size:11px;color:#5d5233;white-space:nowrap}
#uptep-convoys .uptep-card-wait{flex-basis:100%;display:flex;align-items:center;gap:4px 12px}#uptep-convoys .uptep-card-wait[hidden]{display:none}#uptep-convoys .uptep-convoy-lock{flex:1;margin:0;font-size:12px;color:#4d4429}
#uptep-convoys .uptep-card[data-collapsed="1"] .uptep-card-body{display:none}
#uptep-convoys .uptep-card-body>p:not([class]){margin:4px 0 0!important}
#uptep-convoys .uptep-card-bars{margin:6px 0 0}
#uptep-convoys .uptep-res{display:grid;grid-template-columns:112px minmax(0,1fr) 11.5em;align-items:end;gap:2px 14px;padding:5px 0}
#uptep-convoys .uptep-res-name{display:flex;align-items:center;font-weight:700;padding-bottom:1px}
#uptep-convoys .uptep-res-figures{font-size:12px;font-variant-numeric:tabular-nums;margin-bottom:3px}
#uptep-convoys .uptep-res-figures b{font-weight:700}#uptep-convoys .uptep-num-stock{color:#3c6629}#uptep-convoys .uptep-num-route{color:#94640f}
#uptep-convoys .uptep-res-figures small{color:#6a5e3c;font-size:11px;margin-left:6px}
#uptep-convoys .uptep-bar{display:flex;height:12px;border-radius:6px;overflow:hidden;background:#f4ead0;box-shadow:inset 0 0 0 1px #a8452f8c}
#uptep-convoys .uptep-bar i,#uptep-convoys .uptep-convoy-legend i{display:block}
#uptep-convoys .uptep-seg-stock{background:#4f7a3a}#uptep-convoys .uptep-seg-route{background:repeating-linear-gradient(135deg,#c08a2e 0 5px,#dcae55 5px 10px)}
#uptep-convoys .uptep-seg-gap{background:#f4ead0;box-shadow:inset 0 0 0 1px #a8452f}#uptep-convoys .uptep-seg-cut{background:repeating-linear-gradient(135deg,#c9bc96 0 4px,#ddd2b1 4px 8px)}
#uptep-convoys .uptep-res-gap{font-weight:700;font-size:14px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;color:#3b2f1e}
#uptep-convoys .uptep-res-gap.is-missing{color:#8e3521}#uptep-convoys .uptep-res-gap.is-ok{color:#3c6629}
#uptep-convoys .uptep-card-note{margin:2px 0 0;font-size:12px;color:#5d5233}
#uptep-convoys .uptep-card-form{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:9px;padding-top:9px;border-top:1px solid #b09a5e8c}
#uptep-convoys .uptep-card-form label{display:inline-flex;align-items:center;gap:4px}#uptep-convoys .uptep-card-form label[hidden]{display:none}
#uptep-convoys .uptep-card-form input{box-sizing:border-box;width:118px;margin:0;padding:4px 6px;border:1px solid #938355;border-radius:3px;background:#fbf5e2;font:12px Verdana,sans-serif;font-variant-numeric:tabular-nums}
#uptep-convoys .uptep-card button.uptep-link{background:none!important;border-color:transparent!important;color:#33291a!important;text-decoration:underline;text-underline-offset:2px;padding:4px 3px!important}
#uptep-convoys .uptep-card button.uptep-link:hover:not(:disabled){background:#ffffff40!important}
#uptep-convoys .uptep-card-more{margin-left:auto!important}
#uptep-convoys .uptep-card-after{margin:5px 0 0;font-size:12px;color:#5d5233}#uptep-convoys .uptep-card-after.is-ok{color:#3c6629;font-weight:700}
#uptep-convoys .uptep-convoy-max{margin:4px 0 0;font-size:12px;line-height:1.4}
#uptep-convoys .uptep-card-details{margin:8px 0 2px;padding:8px 11px;border:1px solid #b09a5e8c;border-radius:5px;background:#ffffff26}
#uptep-convoys .uptep-card-details[hidden]{display:none}
#uptep-convoys .uptep-calc{width:100%;max-width:620px;border-collapse:collapse;font-size:12px}
#uptep-convoys .uptep-calc th,#uptep-convoys .uptep-calc td{padding:4px 6px;border-bottom:1px solid #b09a5e66;background:none;color:inherit;text-align:right;font-variant-numeric:tabular-nums;font-weight:400}
#uptep-convoys .uptep-calc th[scope=row],#uptep-convoys .uptep-calc thead th:first-child{text-align:left}#uptep-convoys .uptep-calc thead th{font-weight:700;white-space:nowrap}
#uptep-convoys .uptep-calc .is-sub th{padding-left:20px;color:#5d5233}#uptep-convoys .uptep-calc .is-sum>*{font-weight:700}
#uptep-convoys .uptep-calc .is-missing>*{font-weight:700;color:#8e3521;border-bottom:0}
#uptep-convoys .uptep-card-details p{margin:6px 0 0;font-size:11px;color:#5d5233}#uptep-convoys .uptep-card-details p.uptep-card-prod{font-size:12px;color:#33291a}
#uptep-convoys .uptep-card-foot{margin:6px 0 0;font-size:11px;color:#5d5233}#uptep-convoys .uptep-card-foot[hidden]{display:none}
@media(max-width:620px){#uptep-convoys .uptep-res{grid-template-columns:minmax(0,1fr) auto}#uptep-convoys .uptep-res-gap{font-size:13px}#uptep-convoys .uptep-res-main{grid-column:1/-1;grid-row:2}#uptep-convoys .uptep-card-meta{margin-left:0}}`;box.append(cardStyle);
 let filter='all';try{const saved=win.localStorage.getItem('uptep-convoys-filter');if(['todo','covered','all'].includes(saved))filter=saved;}catch{}
 const filterBar=el('div'),filterGroup=el('div'),legend=el('div'),emptyFilter=el('p','Aucune demande dans ce filtre.'),filterButtons={};
 filterBar.className='uptep-convoy-filters';filterGroup.setAttribute('role','group');filterGroup.setAttribute('aria-label','Filtrer les demandes');legend.className='uptep-convoy-legend';legend.setAttribute('aria-hidden','true');emptyFilter.className='uptep-convoy-empty';
 for(const [id,label] of [['todo','À compléter'],['covered','Couvertes'],['all','Toutes']]){const b=el('button');b.type='button';b.dataset.filter=id;b.addEventListener('click',()=>{filter=id;try{win.localStorage.setItem('uptep-convoys-filter',id);}catch{}applyFilter();});filterButtons[id]={button:b,label};filterGroup.append(b);}
 filterBar.append(filterGroup,legend);
 function applyFilter(){
  const views=[...estimateRows.values()],count={todo:0,covered:0,all:views.length};let visible=0;for(const v of views)count[v.covered()?'covered':'todo']++;
  for(const [id,{button,label}] of Object.entries(filterButtons)){button.textContent=label+' ('+count[id]+')';button.setAttribute('aria-pressed',String(filter===id));}
  for(const v of views){const on=filter==='all'||(filter==='covered')===v.covered();v.form.hidden=!on;if(on)visible++;}
  filterBar.hidden=!views.length;emptyFilter.hidden=!views.length||visible>0;
  const keys=stock?.allowed()?[['stock','Stock simulé'],['route','En route'],['gap','Manquant']]:[['stock','Couvert ou envoyé'],['gap','Manquant']];
  if(legend.dataset.keys!==keys.join()){legend.dataset.keys=keys.join();legend.replaceChildren(...keys.map(([k,t])=>{const s=el('span',t),i=el('i');i.className='uptep-seg-'+k;s.prepend(i);return s;}));}
 }
 async function load(){const generation=++projectionGeneration;const result=await api({action:'convoy-demands'});if(stopped||generation!==projectionGeneration)return;management?.acceptPermissions(result.permissions);list.replaceChildren(filterBar,emptyFilter);estimateRows.clear();stock?.reset();projectionRefreshAt=Date.now();for(const d of result.demands){
  const id=String(d.id),form=el('form'),head=el('div'),heading=el('h3',`#${d.id} · ${d.target||d.pseudo_demandeur} · ${d.objet||'Demande'}${d.niveau?' niveau '+d.niveau:''}`),chip=el('span'),meta=el('div');
  form.className='uptep-card';form.dataset.demand=id;head.className='uptep-card-head';chip.className='uptep-chip';meta.className='uptep-card-meta';head.append(heading,chip);if(d.auto_production)head.append(convoyAutoBadge(doc));head.append(meta);form.append(head);
  const players=travelData?.players||[],origin=players.find(p=>String(p.player_id)===String(travelData?.self)),target=players.find(p=>String(p.player_id)===String(d.iddemandeur))||players.find(p=>p.pseudo===d.target);
  const travel=typeof chaineTravel==='function'?chaineTravel(origin,target,travelData?.attack_speed):{seconds:null,distance:null};
  const travelLine=el('span'),tdcBadge=el('span');travelLine.className='uptep-convoy-travel';tdcBadge.className='uptep-convoy-tdc';meta.append(travelLine,tdcBadge);
  if(travel.seconds!==null){travelLine.textContent='Trajet : '+chaineTravelDuration(travel.seconds);travelLine.title='Vitesse d’attaque '+travelData.attack_speed+(travelData.research_synced_at?' · niveau relevé le '+new Date(travelData.research_synced_at).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'')+' · calcul à partir des coordonnées connues.';}
  else{travelLine.textContent='Trajet : inconnu';travelLine.title=travel.distance===null?'Coordonnées du joueur manquantes.':'Synchronise ton laboratoire ou renseigne ta vitesse d’attaque dans Mes stats.';}
  const lockLine=el('p'),fold=el('button');const wait=el('div');wait.className='uptep-card-wait';wait.hidden=true;lockLine.className='uptep-convoy-lock';lockLine.hidden=true;fold.type='button';fold.className='uptep-link uptep-card-fold';fold.hidden=true;wait.append(lockLine,fold);head.append(wait);
  const body=el('div'),bars=el('div'),note=el('p'),controls=el('div'),after=el('p'),maxInfo=el('p'),details=el('div'),workforce=el('p'),workerText=el('span');
  body.className='uptep-card-body';bars.className='uptep-card-bars';note.className='uptep-convoy-production uptep-card-note';controls.className='uptep-card-form';after.className='uptep-card-after';after.setAttribute('aria-live','polite');after.hidden=true;
  maxInfo.className='uptep-convoy-max';maxInfo.setAttribute('aria-live','polite');maxInfo.hidden=true;details.className='uptep-card-details';details.id='uptep-card-details-'+id;details.hidden=!openDetails.has(id);
  workforce.className='uptep-convoy-workers uptep-card-foot';workforce.setAttribute('aria-live','polite');workforce.append(icon('workers'),workerText);
  body.append(...uptepLaunchLines(doc,d,false),bars,note,controls,after,maxInfo,details,workforce);form.append(body);
  fold.addEventListener('click',()=>{if(openCovered.has(id))openCovered.delete(id);else openCovered.add(id);paint();});
  const observed=value=>value?new Date(value+(String(value).includes('T')||/[+Z]/.test(value)?'':'Z')).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'date inconnue';
  // What is missing, when known: the stocks of the chefs are the most recent. Nothing missing: the demand is locked
  // until it is closed, a chef may still send after a confirmation.
  let current=d,missing=null,shown=KINDS,sendButton=null,sendNotice=null,maxButton=null;const inputs={},wraps={};
  const locked=()=>!!missing&&missing.apples===0n&&missing.wood===0n,mayForce=()=>locked()&&!!stock?.allowed()&&!current.auto_production;
  const column=(u,col,name)=>u[col+'_'+name]===undefined?null:big(u[col+'_'+name]);
  const num=(value,kind)=>{const b=el('b',fmt(value));b.className='uptep-num-'+kind;return b;};
  // The theoretical estimate from the remainder, when nothing better is known (members without a missing amount).
  function theoretical(u,estimate){
   const p=u.production,projection=p?.projection;
   let text=estimate.cycles===null?'Production : estimation indisponible':estimate.cycles===0n?'Production théorique suffisante':'Estimation : '+estimate.cycles.toLocaleString('fr-FR')+' cycle'+(estimate.cycles===1n?'':'s')+' · ≈ '+convoyProductionMinutes(estimate.minutes)+' (théorique)';
   if(p?.capacity_per_cycle?.assumed_rates||projection?.assumed_rates)text+=' · étable inconnue';
   if(estimate.finish_at!==null&&estimate.finish_at!==undefined)text+=' · fin vers '+observed(new Date(estimate.finish_at).toISOString());
   const baseline=projection?(projection.anchor_kind==='adjustment'?'Depuis l’ajustement du ':'Depuis la validation du ')+observed(projection.anchor_at)+'. Calcul au '+observed(projection.calculated_at)+', dernier export TdC : '+observed(projection.last_export_at)+'. ':'';
   const title=(estimate.reason?estimate.reason+'. ':'')+baseline+'1 cycle = 30 min. '+(projection?'Production théorique écoulée : '+fmt(estimate.harvested??0n)+' ressources. Les convois sont déjà comptés dans le restant déclaré. ':'')+'Aucune modification du restant réel ni clôture automatique. Chaque demande est estimée séparément avec toute la capacité de récolte et une répartition ajustable entre ressources. Hors champignonnière, consommation, dépenses et entrepôts. Le TdC est supposé constant entre deux exports. '+'Base : TdC entièrement exploité (1 ressource par cm² par cycle de 30 min). Colonies internes UPTEP uniquement : le colonisé cède 20 % + 1 % par niveau d’étable du colonisateur, qui reçoit la même quantité. '+(estimate.capacity!==undefined?'Récolte nette estimée : '+fmt(estimate.capacity)+' par cycle. ':'')+(p?.capacity_per_cycle?.assumed_rates||projection?.assumed_rates?'Étable inconnue sur certaines périodes : hypothèse de 20 %, estimation approximative.':'');
   return {text,title};
  }
  function paint(){
   // A demand locked for good (covered by a stock reading): the stock shown now may have been spent on its work.
   const u=current,held=missing?.held??null,view=stock?.view(u)??null,cover=held?null:view?.cover??null,name=u.target||u.pseudo_demandeur,isLocked=locked(),relay=!!u.production?.relay,estimate=convoyProductionEstimate(u);
   chip.textContent=isLocked?'🔒 Couverte':relay?'Relais':'À compléter';chip.dataset.kind=isLocked?'covered':relay?'relay':'todo';
   const folded=isLocked&&!openCovered.has(id);form.dataset.collapsed=folded?'1':'';form.classList.toggle('uptep-card-covered',isLocked);
   lockLine.hidden=!isLocked;lockLine.textContent=isLocked?(held?'Couverte depuis le '+uptepLaunchDate(held)+' d’après un relevé du stock de '+name+' et les convois en route ; verrouillée même si son stock baisse ensuite (lancement). ':'Le stock simulé et les convois en route la couvrent. ')+'En attente qu’un HC ou '+name+' la termine (Consulter / Gérer).':'';
   wait.hidden=!isLocked;fold.hidden=!isLocked;fold.textContent=folded?'Afficher ▾':'Replier ▴';fold.setAttribute('aria-expanded',String(!folded));
   tdcBadge.textContent=estimate.tdc===null?'TdC : inconnu':'TdC : '+fmt(estimate.tdc)+' cm²';tdcBadge.title='Dernier TdC connu · relevé du '+observed(u.production?.tdc_at)+'.';
   // Asked resources only; a remainder raised by a HC brings one back.
   shown=KINDS.filter(([,,,col])=>(column(u,col,'original')??0n)>0n||big(u[col+'_restant'])>0n);if(!shown.length)shown=KINDS;
   for(const [k] of KINDS)if(wraps[k]){const on=shown.some(s=>s[0]===k);wraps[k].hidden=!on;if(!on)inputs[k].value='0';}
   const facts=shown.map(([k,label,unit,col])=>{
    const left=big(u[col+'_restant']),original=column(u,col,'original'),asked=original??left,sent=column(u,col,'envoye'),gap=missing?missing[k]:left,f={k,label,unit,left,asked,original,sent,gap};
    if(cover){const c=cover[k];f.have=c.have;f.route=view.route[k]<c.have?view.route[k]:c.have;f.held=c.have-f.route;f.others=cover.others[k];}
    else if(missing)f.covered=asked>gap?asked-gap:0n;
    return f;
   });
   bars.replaceChildren(...facts.map(f=>{
    let segs,figures,title;
    if(relay){const row=el('div'),label=el('div',f.label),main=el('div',f.sent!==null?'Envoyé ':'Reste '),gapEl=el('div');row.className='uptep-res';row.dataset.kind=f.k;label.className='uptep-res-name';label.prepend(icon(f.k));main.className='uptep-res-main uptep-res-figures';main.append(num(f.sent??f.left,'stock'));gapEl.className='uptep-res-gap';row.append(label,main,gapEl);return row;}
    if(cover){segs=[['stock',f.held],['route',f.route]];figures=[num(f.held,'stock'),...(f.route>0n?[' + ',num(f.route,'route')]:[]),' / '+fmt(f.asked)];title='Stock simulé de '+name+' + convois en route pour cette demande / demandé.';}
    else if(missing){segs=[['stock',f.covered]];figures=['Couvert ≈ ',num(f.covered,'stock'),' / '+fmt(f.asked)];title='Couvert : stock simulé de '+name+' et convois en route, estimés par UPTEP. Demandé au départ à droite.';}
    else if(f.sent!==null){segs=[['stock',f.sent]];figures=['Envoyé ',num(f.sent,'stock'),' / '+fmt(f.asked)];title='Convois déclarés / demandé.';}
    else{segs=[];figures=['Reste '+fmt(f.left)];title='Restant déclaré.';}
    const bar=el('div');bar.className='uptep-bar';let used=0,filled=0;
    for(const [kind,value] of [...segs,['gap',f.gap]]){const w=Math.min(share(value,f.asked),100-used);if(w<=0)continue;const part=el('i');part.className='uptep-seg-'+kind;part.style.width=w+'%';bar.append(part);used+=w;if(kind!=='gap')filled+=w;}
    if(used<99.5){const part=el('i');part.className='uptep-seg-cut';part.style.width=(100-used)+'%';part.title='Restant réduit par un HC';bar.append(part);}
    const gapText=missing?(f.gap>0n?'Manque '+fmt(f.gap):'Couvert ✓'):'Reste '+fmt(f.left);
    const row=el('div'),label=el('div',f.label),main=el('div'),figs=el('div'),gapEl=el('div',gapText);row.className='uptep-res';row.dataset.kind=f.k;label.className='uptep-res-name';label.prepend(icon(f.k));main.className='uptep-res-main';figs.className='uptep-res-figures';figs.title=title;
    figs.append(...figures.map(x=>typeof x==='string'?doc.createTextNode(x):x));if(segs.length&&f.asked>0n)figs.append(' ',el('small',percent(Math.min(100,filled))));
    bar.setAttribute('role','img');bar.setAttribute('aria-label',figs.textContent+' · '+gapText);gapEl.className='uptep-res-gap'+(missing?f.gap>0n?' is-missing':' is-ok':'');
    main.append(figs,bar);row.append(label,main,gapEl);return row;
   }));
   const total=missing?missing.apples+missing.wood:null,prod=total&&typeof convoyStockProduction==='function'?convoyStockProduction(u,total,now()):null;
   const prodText=prod?'Auto-prod ≈ '+convoyProductionMinutes(prod.minutes)+' ('+prod.cycles.toLocaleString('fr-FR')+' cycle'+(prod.cycles===1n?'':'s')+', vers le '+shortDate(prod.finish)+')':'';
   if(total!==null){note.hidden=!prod;note.textContent=prodText;note.title='Temps pour que '+name+' produise lui-même le manquant avec sa récolte actuelle, colonies comprises. Estimation.';}
   else{const t=theoretical(u,estimate);note.hidden=relay;note.textContent=t.text;note.title=t.title;}
   // Details: the calculation, resource by resource.
   const table=el('table'),thead=el('thead'),tbody=el('tbody'),top=el('tr');table.className='uptep-calc';top.append(el('th',''));for(const f of facts){const th=el('th',f.label);th.scope='col';th.prepend(icon(f.k));top.append(th);}thead.append(top);table.append(thead,tbody);
   const line=(label,values,kind)=>{const tr=el('tr'),th=el('th',label);th.scope='row';if(kind)tr.className=kind;tr.append(th,...values.map(v=>el('td',v)));tbody.append(tr);};
   const adjusted=facts.some(f=>f.original!==null&&f.sent!==null&&(f.original>f.sent?f.original-f.sent:0n)!==f.left);
   if(facts.every(f=>f.original!==null))line('Demandé',facts.map(f=>fmt(f.asked)));
   if(facts.every(f=>f.sent!==null))line('Déjà envoyé (convois déclarés)',facts.map(f=>fmt(f.sent)));
   line(adjusted?'Restant à envoyer, ajusté par un HC':'Restant à envoyer',facts.map(f=>fmt(f.left)));
   if(cover){line('Stock simulé de '+name,facts.map(f=>fmt(f.held)));line('En route pour cette demande',facts.map(f=>fmt(f.route)));if(facts.some(f=>f.others>0n))line('Non comptés : ressources d’autres demandes',facts.map(f=>f.others>0n?'−'+fmt(f.others):'0'),'is-sub');line('Couvert : stock + en route',facts.map(f=>fmt(f.have)),'is-sum');}
   else if(missing)line('Couvert ≈ stock + en route',facts.map(f=>fmt(f.covered)),'is-sum');
   if(missing)line('Manquant',facts.map(f=>fmt(f.gap)),'is-missing');
   const extra=[];if(prodText){const p=el('p',prodText.replace('Auto-prod','Auto-production'));p.className='uptep-card-prod';extra.push(p);}
   if(view){const p=view.player,r=p.reading,age=r&&typeof convoyStockAge==='function'?convoyStockAge(r.at,now()):'';extra.push(el('p',!r?'ⓘ Aucun relevé UPTEP+ des ressources de '+name+' : stock inconnu.':p.estimate?'ⓘ Stock simulé en temps réel depuis le relevé UPTEP+ du '+shortDate(r.at)+' ('+age+'). Les dépenses faites depuis ne sont pas connues.':'ⓘ Relevé trop ancien ('+age+') : pas de stock simulé.'));}
   else if(stock&&stock.state()!=='denied')extra.push(el('p',stock.state()==='failed'?'ⓘ Stock indisponible.':'ⓘ Stock : chargement…'));
   else extra.push(el('p',missing?'ⓘ Manquant estimé par UPTEP : demandé, moins le stock simulé de '+name+' et les convois en route, sans dépasser le restant.':'ⓘ Pas d’estimation du stock de '+name+' : le restant déclaré sert de limite.'));
   if(view){const open=el('button','Stock et convois en route');open.type='button';open.className='uptep-link uptep-convoy-stock';open.addEventListener('click',()=>stock.show(current));extra.push(open);}
   details.replaceChildren(table,...extra);
   if(more){more.textContent=details.hidden?'Détails ▾':'Détails ▴';more.setAttribute('aria-expanded',String(!details.hidden));}
   if(sendButton){
    const unavailable=!!(u.self||!u.target||u.auto_production);
    for(const [node,off] of [[sendButton,unavailable||(isLocked&&!mayForce())],[maxButton,unavailable||isLocked],...Object.values(inputs).map(input=>[input,isLocked&&!mayForce()])]){if(!node)continue;node.disabled=off||busy;if(off)node.dataset.unavailable='1';else delete node.dataset.unavailable;}
    sendButton.textContent=mayForce()?'Envoyer quand même':'Envoyer';
    sendButton.title=u.auto_production?'Envoi désactivé : auto production.':isLocked&&!mayForce()?'Demande verrouillée.':'';sendNotice.textContent=u.auto_production?'Envoi désactivé : auto production.':'';
   }
   updateAfter();
  }
  // What would still be missing after the amounts typed.
  function updateAfter(){
   if(!missing||locked()){after.hidden=true;return;}let typed=0n;const left=[];
   for(const [k,,unit] of shown){let n=0n;try{n=BigInt(convoyInputNumber(inputs[k]?.value||'0'));}catch{after.hidden=true;return;}typed+=n;if(missing[k]>n)left.push(fmt(missing[k]-n)+' '+unit);}
   after.hidden=typed===0n;after.classList.toggle('is-ok',!left.length);after.textContent=left.length?'Après cet envoi : il manquera encore ≈ '+left.join(' · ')+'.':'Après cet envoi : demande couverte ✓';
  }
  function updateSending(updated){current=updated;const fresh=stock?.missing(updated.id),known=fresh===undefined?updated.manquant:fresh;missing=known?{apples:big(known.apples),wood:big(known.wood),held:known.held??null}:null;paint();applyFilter();}
  const updateProduction=updateSending;
  for(const [key,label] of [['apples','Pommes'],['wood','Matériaux']]){const wrap=el('label',label+' '),input=el('input');input.name=key;input.type='text';input.inputMode='decimal';input.value='0';input.required=true;wrap.prepend(icon(key));wrap.append(input);controls.append(wrap);inputs[key]=input;wraps[key]=wrap;}
  maxButton=el('button','Max');maxButton.type='button';maxButton.title='Remplit au maximum avec tes ouvrières libres (sans découvrir ton TdC), ton stock et ce qui manque à la demande.';controls.append(maxButton);
  const button=el('button','Envoyer');button.type='submit';button.dataset.uptepPrimary='1';sendButton=button;sendNotice=el('small');controls.append(button,sendNotice);
  const before=controls.children.length;management?.decorate(controls,d,{validation:false});for(const b of [...controls.children].slice(before)){delete b.dataset.uptepPrimary;b.classList.add('uptep-link');}
  if(d.self)controls.append(el('small','Ta propre demande.'));if(!d.target)controls.append(el('small','Joueur absent du dernier relevé S5.'));
  const more=el('button');more.type='button';more.className='uptep-link uptep-card-more';more.setAttribute('aria-controls',details.id);controls.append(more);
  more.addEventListener('click',()=>{details.hidden=!details.hidden;if(details.hidden)openDetails.delete(id);else openDetails.add(id);paint();});
  updateProduction(d);estimateRows.set(id,{form,update:updateProduction,limit:()=>updateSending(current),covered:()=>locked()});stock?.add(d);
  function updateWorkforce(){
   try{
    const level=convoyGameValue(transportDoc,'bonus'),needed=convoyRequiredWorkers(convoyInputNumber(inputs.apples.value||'0'),convoyInputNumber(inputs.wood.value||'0'),level);
    workerText.textContent='Ouvrières mobilisées : '+fmt(needed)+' · Étable à pucerons niveau '+String(level)+'.';workforce.hidden=needed===0n;
    try{const available=convoyGameValue(transportDoc,'max_ouvriere');if(needed>available)workerText.textContent+=' Ouvrières insuffisantes ('+fmt(available)+' présentes).';}catch{}
   }catch(e){workforce.hidden=false;workerText.textContent='Ouvrières mobilisées : calcul indisponible. Vérifie les quantités ou recharge la page du jeu.';}
  }
  const showMax=text=>{maxInfo.textContent=text;maxInfo.hidden=!text;};
  // More than what is missing: brought down to it.
  function limitInputs(){
   if(!missing||locked())return;const over=[];
   for(const [key,label] of [['apples','pommes'],['wood','matériaux']])try{if(BigInt(convoyInputNumber(inputs[key].value||'0'))>missing[key]){inputs[key].value=String(missing[key]);over.push(fmt(missing[key])+' '+label);}}catch{}
   if(over.length)showMax('Quantité ajustée au manquant : '+over.join(' · ')+'.');updateAfter();
  }
  for(const input of Object.values(inputs)){input.addEventListener('input',()=>{updateWorkforce();showMax('');updateAfter();});input.addEventListener('change',()=>{limitInputs();updateWorkforce();});}updateWorkforce();
  maxButton.addEventListener('click',async()=>{
   if(busy)return;maxButton.disabled=true;showMax('Lecture de tes ressources et ouvrières dans le jeu…');
   try{
    // Fresh stocks and workers from the game; the page loaded earlier may be minutes old.
    try{transportDoc=gameDocument(await game());}catch{}
    const value=name=>convoyGameValue(transportDoc,name),stock={apples:value('max_nourriture'),wood:value('max_materiaux')};
    const need=(left,key)=>missing&&missing[key]<BigInt(left)?missing[key]:BigInt(left),r=convoyMaxOrder({...stock,workers:value('max_ouvriere'),terrain:value('terrain'),level:value('bonus'),needApples:need(current.nbpomme_restant,'apples'),needWood:need(current.nbmateriaux_restant,'wood')});
    inputs.apples.value=String(r.apples);inputs.wood.value=String(r.wood);updateWorkforce();updateAfter();
    showMax({done:'Rien à envoyer : la demande est déjà couverte.',
     demand:'Max : tout ce qui manque à la demande, dans la limite de tes '+fmt(r.free)+' ouvrières libres.',
     stock:'Max : limité par ton stock ('+fmt(stock.apples)+' pommes · '+fmt(stock.wood)+' matériaux).',
     workers:r.free>0n?'Max : limité par tes '+fmt(r.free)+' ouvrières libres sans découvrir ton TdC → '+fmt(r.capacity)+' ressources au plus.':'Aucune ouvrière libre : toutes tes ouvrières exploitent ton TdC.'}[r.limit]);
   }catch(e){showMax(e.message);}
   finally{maxButton.disabled=busy||maxButton.dataset.unavailable==='1';}
  });
  form.addEventListener('submit',event=>{event.preventDefault();try{limitInputs();const order={demand_id:String(d.id),target:d.target,apples:convoyInputNumber(inputs.apples.value),wood:convoyInputNumber(inputs.wood.value)};if(BigInt(order.apples)+BigInt(order.wood)===0n)throw Error('Renseigne une quantité à envoyer.');send(order,{force:mayForce(),adjusted:o=>{inputs.apples.value=o.apples;inputs.wood.value=o.wood;updateWorkforce();updateAfter();showMax('Quantité ajustée au manquant actuel : '+fmt(o.apples)+' pommes · '+fmt(o.wood)+' matériaux.');}});}catch(e){status.textContent=e.message;}});list.append(form);
 }if(!result.demands.length)list.append(el('p','Aucune demande validée en cours.'));applyFilter();stock?.accept(result.stock);}
 // Refresh hourly without replacing forms, amounts being typed or the open editor.
 async function refreshProjections(){
  if(stopped||busy||projectionRefreshing||Date.now()-projectionRefreshAt<3600000)return;projectionRefreshing=true;const generation=projectionGeneration;
  try{const result=await api({action:'convoy-demands'});if(stopped||generation!==projectionGeneration)return;const available=new Set();for(const d of result.demands){available.add(String(d.id));estimateRows.get(String(d.id))?.update(d);}for(const [id,view] of estimateRows)if(!available.has(id)){view.form.remove();estimateRows.delete(id);}applyFilter();projectionRefreshAt=Date.now();if(result.stock)stock?.accept(result.stock);}
  catch{if(!stopped)for(const view of estimateRows.values()){const badge=view.form.querySelector('.uptep-convoy-production');if(badge&&!badge.textContent.includes('à actualiser'))badge.textContent+=' · à actualiser';}}
  finally{projectionRefreshing=false;}
 }
 const projectionTimer=win.setInterval(refreshProjections,3600000);win.addEventListener('focus',refreshProjections);
 refresh.addEventListener('click',()=>exclusive(async()=>{await load();if(activeTab==='pending')await loadPending();else if(!['current','create'].includes(activeTab))await management?.refresh(activeTab);}));showRecovery();load().catch(e=>{if(!stopped)status.textContent=e.message;});
 return ()=>{stopped=true;win.clearInterval(projectionTimer);win.removeEventListener('focus',refreshProjections);stock?.cleanup();management?.cleanup();for(const cancel of [...pending])cancel();for(const controller of controllers)controller.abort();box.remove();};
}
