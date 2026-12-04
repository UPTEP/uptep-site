// Chefs only: the requester's stock and what is on its way, drawn by the demand cards (convoys.js). The pop-up opens
// the details, with the buttons to update or close the demand. The server checks the chef right again on every request.
// Coverage of a demand as computed by the server (scriptConvoyCoverage), null when not known.
function convoyStockCover(cover){
 if(!cover)return null;const out={missing:0n,others:{},held:cover.held??null};
 for(const key of ['apples','wood']){const c=cover[key];out[key]={asked:BigInt(c.asked),have:BigInt(c.have),missing:BigInt(c.missing)};out.others[key]=BigInt(c.others);out.missing+=out[key].missing;}
 return out;
}
// Cycles end at :00 and :30, like in the stock estimate.
function convoyStockProduction(d,missing,at){
 if(d.production?.relay||missing===0n)return null;
 const capacity=convoyColonyCapacity(d.production?.capacity_per_cycle);if(capacity===null||capacity===0n)return null;
 const cycles=(missing+capacity-1n)/capacity,finish=(Math.floor(at/1800000)+Number(cycles))*1800000;if(!(finish<=8640000000000000))return null;
 return {cycles,finish,minutes:BigInt(Math.max(0,Math.ceil((finish-at)/60000)))};
}
function convoyStockAge(at,now){const minutes=Math.max(0,Math.floor((now-Date.parse(at))/60000));return minutes<1?'à l’instant':minutes<60?'il y a '+minutes+' min':minutes<2880?'il y a '+Math.floor(minutes/60)+' h':'il y a '+Math.floor(minutes/1440)+' j';}
function mountConvoyStock(context,{api,management,box,now,isActive,changed}){
 const {document:doc,window:win}=context;
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const fmt=n=>new Intl.NumberFormat('fr-FR').format(BigInt(n)),total=(list,key)=>list.reduce((sum,c)=>sum+BigInt(c[key]),0n);
 const when=at=>new Date(at).toLocaleString('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 let data=null,stopped=false,generation=0,loadedAt=0,denied=false,failed=false;const watched=new Set();
 const style=el('style');style.textContent=`#uptep-convoy-modal .uptep-stock-table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:12px}
#uptep-convoy-modal .uptep-stock-table th,#uptep-convoy-modal .uptep-stock-table td{padding:4px 6px;border-bottom:1px solid #b4a16b;background:none;color:inherit;text-align:right;font-variant-numeric:tabular-nums}
#uptep-convoy-modal .uptep-stock-table th:first-child,#uptep-convoy-modal .uptep-stock-table .uptep-stock-text{text-align:left}
#uptep-convoy-modal .uptep-stock-table tbody th{font-weight:400}#uptep-convoy-modal .uptep-stock-table .uptep-stock-total>*{font-weight:700;border-top:2px solid #887749}
#uptep-convoy-modal .uptep-stock-other>*{opacity:.7}#uptep-convoy-modal .uptep-stock-scroll{overflow-x:auto}#uptep-convoy-modal .uptep-stock-note{font-size:11px;color:#655a37;margin:4px 0 8px}`;box.append(style);
 const KINDS=[['apples','pommes'],['wood','matériaux']];
 const resources=amounts=>KINDS.filter(([k])=>amounts[k]>0n).map(([k,t])=>fmt(amounts[k])+' '+t).join(' · ');
 function missingText(d,cover){
  if(cover.held)return 'Manquant : rien, demande verrouillée depuis le '+when(cover.held)+' : un relevé de stock et les convois en route la couvraient (le stock a pu être dépensé depuis pour son lancement)';
  if(cover.missing===0n)return 'Manquant : rien, demande couverte';
  const prod=convoyStockProduction(d,cover.missing,now());
  return 'Manquant ≈ '+resources({apples:cover.apples.missing,wood:cover.wood.missing})+(prod?' · auto-prod ≈ '+convoyProductionMinutes(prod.minutes)+' ('+prod.cycles.toLocaleString('fr-FR')+' cycle'+(prod.cycles===1n?'':'s')+', vers le '+when(prod.finish)+')':'');
 }
 const coverOf=d=>convoyStockCover(data?.covers?.[String(d.id)]);
 const of=d=>data?.players?.[String(d.iddemandeur)]??null;
 function keep(result){data=result;denied=false;failed=false;loadedAt=Date.now();changed();}
 async function load(extra={}){const version=++generation;let result;try{result=await api({action:'convoy-stock',...extra});}catch(e){if(e.status===403){denied=true;changed();}throw e;}if(!stopped&&version===generation)keep(result);return result;}
 function table(head,rows){
  const wrap=el('div'),t=el('table'),tr=el('tr');wrap.className='uptep-stock-scroll';t.className='uptep-stock-table';head.forEach((h,i)=>{const th=el('th',h);th.scope='col';if(i>2)th.className='uptep-stock-text';tr.append(th);});t.append(el('thead'),el('tbody'));t.tHead.append(tr);
  for(const {cells,kind,text=[]} of rows){const r=el('tr');if(kind)r.className=kind;cells.forEach((c,i)=>{const cell=el(i?'td':'th',c);if(!i)cell.scope='row';else if(text.includes(i))cell.className='uptep-stock-text';r.append(cell);});t.tBodies[0].append(r);}
  wrap.append(t);return wrap;
 }
 // Opens at once with what is already known, then refreshes in one call: the stock moves, and the demand may have
 // been updated since the page was loaded. The buttons need the demand's current version, so they come with it.
 async function open(d){
  const panel=management.panel(`Stock et ressources en route · ${d.target||d.pseudo_demandeur}`),body=panel.body,known=of(d);
  body.replaceChildren();if(known)fill(body,d,known,coverOf(d));
  const progress=el('p','Actualisation…');progress.className='uptep-stock-note';body.append(progress);
  let fresh;try{fresh=await load({demand_id:String(d.id)});}catch(e){if(panel.alive())progress.textContent='Actualisation impossible : '+e.message;throw e;}
  if(stopped||!panel.alive())return;management.acceptPermissions(fresh.permissions);if(!panel.alive())return;
  const p=fresh.players?.[String(fresh.demand.iddemandeur)];body.replaceChildren();
  if(!p||fresh.demand.fini||fresh.demand.annulee||!fresh.demand.valide){body.append(el('p','Cette demande n’est plus en cours.'));management.close(body);return;}
  fill(body,{...fresh.demand,production:d.production},p,convoyStockCover(fresh.covers?.[String(d.id)]));
  const bar=el('div');bar.className='uptep-detail-actions';management.actions(bar,fresh.demand);body.append(bar);management.close(body);
 }
 function fill(body,demand,p,cover){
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
  const asked=demand.nbmateriaux_original!==undefined?[{cells:[`Demandé au départ (#${demand.id})`,fmt(demand.nbpomme_original),fmt(demand.nbmateriaux_original)]}]:[];
  if(cover){
   if(cover.others.apples>0n||cover.others.wood>0n)rows.push({cells:['Convois d’autres demandes, non comptés',signed(cover.others.apples,'−'),signed(cover.others.wood,'−')]},{cells:['Couvert pour cette demande',fmt(cover.apples.have),fmt(cover.wood.have)]});
   rows.push(...asked,{cells:['Manquant',fmt(cover.apples.missing),fmt(cover.wood.missing)],kind:'uptep-stock-total'});
  }else rows.push(...asked);
  if(demand.nbmateriaux_envoye!==undefined)rows.push({cells:['Envoyé (convois déclarés)',fmt(demand.nbpomme_envoye),fmt(demand.nbmateriaux_envoye)]});
  rows.push({cells:['Restant à envoyer',fmt(demand.nbpomme_restant),fmt(demand.nbmateriaux_restant)]});
  body.append(table(['','Pommes','Matériaux'],rows));if(cover)body.append(el('p',missingText(demand,cover)+'.'));
  const note=el('p',!reading?'Il faut UPTEP+ et la collecte des ressources activée chez le membre.':e?'Estimation : dernier relevé UPTEP+, plus la production des matériaux et les convois déclarés depuis. Les dépenses faites sans relevé, la champignonnière, la consommation et la limite de l’entrepôt ne sont pas connues.':'Relevé trop ancien ('+convoyStockAge(reading.at,now())+') : pas d’estimation du stock actuel.');note.className='uptep-stock-note';body.append(note);
  body.append(el('h3',`Ressources en route (${incoming.length} convoi${incoming.length>1?'s':''})`));
  if(!incoming.length)body.append(el('p','Aucun convoi déclaré en route vers ce membre.'));
  else{
   const list=incoming.map(c=>({cells:[c.sender,fmt(c.apples),fmt(c.wood),when(c.arrival),`#${c.demand_id} · ${c.objet||'Ressources'}${c.niveau?' niv. '+c.niveau:''}`],text:[3,4],kind:c.demand_id===String(demand.id)?'':'uptep-stock-other'}));
   const own=incoming.filter(c=>c.demand_id===String(demand.id));if(own.length!==incoming.length)list.push({cells:['Pour cette demande',fmt(total(own,'apples')),fmt(total(own,'wood')),'',''],kind:'uptep-stock-total'});
   list.push({cells:['Total',fmt(route.apples),fmt(route.wood),'',''],kind:own.length!==incoming.length?'':'uptep-stock-total'});
   body.append(table(['Expéditeur','Pommes','Matériaux','Arrivée','Demande'],list));
  }
 }
 const timer=win.setInterval(refresh,30000);
 // New readings come at most every 5 minutes; a visible list is refreshed every 2 minutes.
 function refresh(){if(stopped||denied||!watched.size||doc.hidden||!isActive()||Date.now()-loadedAt<120000)return;loadedAt=Date.now();load().catch(()=>{});}
 doc.addEventListener('visibilitychange',refresh);
 return {
  reset(){watched.clear();},
  add(d){watched.add(String(d.id));},
  // What a card shows: the requester's stock, its coverage and what is on its way for this demand; null when unknown.
  view(d){if(denied||!data)return null;const p=of(d);if(!p)return null;const own=p.incoming.filter(c=>c.demand_id===String(d.id));return {player:p,cover:coverOf(d),route:{apples:total(own,'apples'),wood:total(own,'wood')}};},
  state(){return denied?'denied':data?'ready':failed?'failed':'loading';},
  show(d){open(d).catch(e=>{if(!stopped)management.error(e.message);});},
  // What is missing according to the latest stocks; undefined when they do not know.
  missing(id){const cover=denied?undefined:data?.covers?.[String(id)];return cover?{apples:cover.apples.missing,wood:cover.wood.missing,held:cover.held??null}:cover;},
  allowed(){return !denied&&!!data;},
  // The list brings the stocks along; ask for them only if it did not.
  accept(result){if(result){generation++;keep(result);}else if(watched.size)load().catch(()=>{if(!stopped&&!data){failed=true;changed();}});},
  cleanup(){stopped=true;win.clearInterval(timer);doc.removeEventListener('visibilitychange',refresh);style.remove();},
 };
}
