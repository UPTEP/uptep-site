// Chefs only: on each demand in progress, the requester's stock and what is on its way. A click opens the details,
// with the buttons to update or close the demand. The server checks the chef right again on every request.
function convoyStockAge(at,now){const minutes=Math.max(0,Math.floor((now-Date.parse(at))/60000));return minutes<1?'à l’instant':minutes<60?'il y a '+minutes+' min':minutes<2880?'il y a '+Math.floor(minutes/60)+' h':'il y a '+Math.floor(minutes/1440)+' j';}
function mountConvoyStock(context,{api,management,box,now,isActive}){
 const {document:doc,window:win}=context;
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const fmt=n=>new Intl.NumberFormat('fr-FR').format(BigInt(n)),total=(list,key)=>list.reduce((sum,c)=>sum+BigInt(c[key]),0n);
 const when=at=>new Date(at).toLocaleString('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 let data=null,stopped=false,generation=0,loadedAt=0,denied=false;const badges=new Map();
 const style=el('style');style.textContent=`#uptep-convoys .uptep-convoy-stock{margin:0!important;padding:3px 8px!important;border-color:#a48f54!important;border-radius:10px!important;text-align:left}
#uptep-convoy-modal .uptep-stock-table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:12px}
#uptep-convoy-modal .uptep-stock-table th,#uptep-convoy-modal .uptep-stock-table td{padding:4px 6px;border-bottom:1px solid #b4a16b;background:none;color:inherit;text-align:right;font-variant-numeric:tabular-nums}
#uptep-convoy-modal .uptep-stock-table th:first-child,#uptep-convoy-modal .uptep-stock-table .uptep-stock-text{text-align:left}
#uptep-convoy-modal .uptep-stock-table tbody th{font-weight:400}#uptep-convoy-modal .uptep-stock-table .uptep-stock-total>*{font-weight:700;border-top:2px solid #887749}
#uptep-convoy-modal .uptep-stock-other>*{opacity:.7}#uptep-convoy-modal .uptep-stock-scroll{overflow-x:auto}#uptep-convoy-modal .uptep-stock-note{font-size:11px;color:#655a37;margin:4px 0 8px}`;box.append(style);
 const of=d=>data?.players?.[String(d.iddemandeur)]??null;
 function paint({button,d}){
  const p=of(d);button.hidden=denied;
  if(!p){button.textContent=data?'Stock : actualise les demandes':'Stock : chargement…';return;}
  const route=p.incoming.length?' · 🚚 '+[['apples','pommes'],['wood','matériaux']].filter(([k])=>total(p.incoming,k)>0n).map(([k,t])=>fmt(total(p.incoming,k))+' '+t).join(' · ')+' en route':' · rien en route';
  const s=p.estimate??p.reading;
  button.textContent=(s?(p.estimate?'Stock ≈ ':'Ancien stock : ')+fmt(s.wood)+' matériaux · '+fmt(s.apples)+' pommes · relevé '+convoyStockAge(p.reading.at,now()):'Stock inconnu')+route;
  button.title='Cliquer pour le détail du stock et des ressources en route.'+(s?'':' Aucun relevé UPTEP+ des ressources de ce membre.');
 }
 async function load(){const version=++generation;let result;try{result=await api({action:'convoy-stock'});}catch(e){if(e.status===403){denied=true;badges.forEach(paint);}throw e;}if(!stopped&&version===generation){data=result;denied=false;loadedAt=Date.now();badges.forEach(paint);}return result;}
 function table(head,rows){
  const wrap=el('div'),t=el('table'),tr=el('tr');wrap.className='uptep-stock-scroll';t.className='uptep-stock-table';head.forEach((h,i)=>{const th=el('th',h);th.scope='col';if(i>2)th.className='uptep-stock-text';tr.append(th);});t.append(el('thead'),el('tbody'));t.tHead.append(tr);
  for(const {cells,kind,text=[]} of rows){const r=el('tr');if(kind)r.className=kind;cells.forEach((c,i)=>{const cell=el(i?'td':'th',c);if(!i)cell.scope='row';else if(text.includes(i))cell.className='uptep-stock-text';r.append(cell);});t.tBodies[0].append(r);}
  wrap.append(t);return wrap;
 }
 async function open(d){
  const panel=management.panel(`Stock et ressources en route · ${d.target||d.pseudo_demandeur}`);panel.body.append(el('p','Chargement…'));
  // Both fresh: the stock moves, and the demand may have been updated since the page was loaded.
  const [,detail]=await Promise.all([load(),api({action:'convoy-detail',demand_id:String(d.id)})]);if(stopped||!panel.alive())return;
  const demand=detail.demand,p=of(demand),body=panel.body;body.replaceChildren();management.acceptPermissions(detail.permissions);if(!panel.alive())return;
  if(!p){body.append(el('p','Cette demande n’est plus en cours.'));return;}
  const {reading,estimate:e,incoming}=p,route={apples:total(incoming,'apples'),wood:total(incoming,'wood')},rows=[],signed=(n,sign)=>BigInt(n)===0n?'0':sign+fmt(n);
  body.append(el('h3','Stock du demandeur'));
  if(!reading)body.append(el('p','Aucun relevé UPTEP+ des ressources de ce membre : stock inconnu.'));
  else{
   rows.push({cells:['Relevé le '+when(reading.at),fmt(reading.apples),fmt(reading.wood)]});
   if(e)rows.push({cells:[`Production depuis (${e.cycles} cycle${e.cycles>1?'s':''}, colonies comprises)`,'—',signed(e.production.replace('-',''),e.production.startsWith('-')?'−':'+')]},{cells:['Convois reçus depuis',signed(e.received.apples,'+'),signed(e.received.wood,'+')]},{cells:['Convois envoyés depuis',signed(e.sent.apples,'−'),signed(e.sent.wood,'−')]},{cells:['Stock estimé maintenant',fmt(e.apples),fmt(e.wood)],kind:'uptep-stock-total'});
  }
  const stock=e??null;
  rows.push({cells:['🚚 En route',fmt(route.apples),fmt(route.wood)]});
  if(stock)rows.push({cells:['Stock estimé + en route',fmt(BigInt(stock.apples)+route.apples),fmt(BigInt(stock.wood)+route.wood)],kind:'uptep-stock-total'});
  rows.push({cells:[`Demandé au départ (#${demand.id})`,fmt(demand.nbpomme_original),fmt(demand.nbmateriaux_original)]},{cells:['Restant à envoyer',fmt(demand.nbpomme_restant),fmt(demand.nbmateriaux_restant)]});
  body.append(table(['','Pommes','Matériaux'],rows));
  const note=el('p',!reading?'Il faut UPTEP+ et la collecte des ressources activée chez le membre.':e?'Estimation : dernier relevé UPTEP+, plus la production des matériaux et les convois déclarés depuis. Les dépenses faites sans relevé, la champignonnière, la consommation et la limite de l’entrepôt ne sont pas connues.':'Relevé trop ancien ('+convoyStockAge(reading.at,now())+') : pas d’estimation du stock actuel.');note.className='uptep-stock-note';body.append(note);
  body.append(el('h3',`Ressources en route (${incoming.length} convoi${incoming.length>1?'s':''})`));
  if(!incoming.length)body.append(el('p','Aucun convoi déclaré en route vers ce membre.'));
  else{
   const list=incoming.map(c=>({cells:[c.sender,fmt(c.apples),fmt(c.wood),when(c.arrival),`#${c.demand_id} · ${c.objet||'Ressources'}${c.niveau?' niv. '+c.niveau:''}`],text:[3,4],kind:c.demand_id===String(demand.id)?'':'uptep-stock-other'}));
   const own=incoming.filter(c=>c.demand_id===String(demand.id));if(own.length!==incoming.length)list.push({cells:['Pour cette demande',fmt(total(own,'apples')),fmt(total(own,'wood')),'',''],kind:'uptep-stock-total'});
   list.push({cells:['Total',fmt(route.apples),fmt(route.wood),'',''],kind:own.length!==incoming.length?'':'uptep-stock-total'});
   body.append(table(['Expéditeur','Pommes','Matériaux','Arrivée','Demande'],list));
  }
  const bar=el('div');bar.className='uptep-detail-actions';management.actions(bar,demand);body.append(bar);management.close(body);
 }
 const timer=win.setInterval(refresh,30000);
 // New readings come at most every 5 minutes; a visible list is refreshed every 2 minutes.
 function refresh(){if(stopped||denied||!badges.size||doc.hidden||!isActive()||Date.now()-loadedAt<120000)return;loadedAt=Date.now();load().catch(()=>{});}
 doc.addEventListener('visibilitychange',refresh);
 return {
  reset(){badges.clear();},
  add(parent,d){const button=el('button');button.type='button';button.className='uptep-convoy-stock';const view={button,d};button.addEventListener('click',()=>open(d).catch(e=>{if(!stopped)management.error(e.message);}));badges.set(String(d.id),view);paint(view);parent.append(button);},
  load(){if(badges.size)load().catch(()=>{if(!stopped&&!data)badges.forEach(v=>{v.button.textContent='Stock indisponible';});});},
  cleanup(){stopped=true;win.clearInterval(timer);doc.removeEventListener('visibilitychange',refresh);style.remove();},
 };
}
