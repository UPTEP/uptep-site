// node tests/convoy-stock-browser.cjs — in-game convoy page: demand cards, and for chefs the requester's stock and
// what is on its way.
// Goes through the real portal bridge (portal.js). No database, no network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const puppeteer=require(process.env.PUPPETEER_MODULE||'/root/fzzz-collector/node_modules/puppeteer-core');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),shots=process.env.UPTEP_SHOTS;
const ago=h=>new Date(Date.now()-h*3600000).toISOString().replace(/\.\d+Z$/,'+00:00');
const demand=(id,player,objet)=>({id,target:'J'+player,pseudo_demandeur:'J'+player,iddemandeur:player,objet,niveau:17,nbpomme_restant:'0',nbmateriaux_restant:'63336047',nbpomme_original:'0',nbmateriaux_original:'131072000',nbpomme_envoye:'0',nbmateriaux_envoye:'67735953',valide:true,fini:false,annulee:false,version_modification:'v',date_demande:ago(50),ajustements:[],production:{tdc:'283674',capacity_per_cycle:'283674'}});
const demands=[demand('870','43','Laboratoire'),demand('867','679','Solarium'),demand('702','1338','Relais')];
demands[2].production={tdc:'144201',capacity_per_cycle:null,colonies_included:true,relay:true};demands[1].nbmateriaux_restant='5000000';
const convoy=(id,demand_id,sender,wood,h)=>({id,demand_id,objet:demand_id==='870'?'Laboratoire':'Relais Sud',niveau:17,sender,apples:'0',wood,arrival:ago(-h)});
const players=()=>({
 43:{reading:{apples:'9141079',wood:'30722846',at:ago(9.2)},estimate:{apples:'9141079',wood:'53785219',production:'3410254',cycles:17,received:{apples:'0',wood:'19652119'},sent:{apples:'0',wood:'0'}},incoming:[convoy('1','870','Ami',"8762234",1),convoy('2','703','Autre',"1000000",3)]},
 679:{reading:null,estimate:null,incoming:[]},
 1338:{reading:{apples:'5',wood:'7000',at:ago(80)},estimate:null,incoming:[]}});
// As computed by scriptConvoyCoverage (tests/script-convoy-coverage.php).
const cover=(have,missing,others)=>({apples:{asked:'0',have:'9141079',missing:'0',others:'0'},wood:{asked:'131072000',have:String(have),missing:String(missing),others:String(others)}});
const COVER2=cover(61047453,70024547,3000000);
const covers=()=>({870:cover(60547453,70524547,3000000),867:null,702:null});
(async()=>{const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const html=read('tests/fixtures/commerce.html').replace(/<script type="text\/javascript">/g,'<script type="application/json">');
 const code=['chaine','construction-demands','convoy-management','convoy-stock','convoys'].map(n=>read('userscript/src/'+n+'.js')).join('\n');
 async function open(chef,{status=200,embed=true,list=demands,cover=covers()}={}){
  const page=await browser.newPage(),calls=[],errors=[],assets=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1000,height:900});await page.setRequestInterception(true);
  const state={players:players(),covers:cover,list,check:null,sent:null,status,delay:0,embed};const portal=bridge=>{let h=read('public/portal.php');h=h.replace(/<\?php if\(!\$bridge\): \?>([\s\S]*?)<\?php endif; \?>/,bridge?'':'$1');return h.replace(/<\?php[\s\S]*?\?>/g,'');};
  page.on('request',r=>{const u=new URL(r.url()),ok=(contentType,body,s=200)=>r.respond({status:s,contentType:contentType+'; charset=utf-8',body});
   if(u.pathname==='/portal.php')return ok('text/html',portal(u.searchParams.has('bridge')));
   if(u.pathname.startsWith('/assets/'))assets.push(u.pathname);
   if(u.pathname==='/assets/portal.js')return ok('application/javascript',read('public/assets/portal.js'));
   if(u.pathname==='/portal-api.php'){const b=JSON.parse(r.postData());calls.push(b.action);
    const permissions={is_chaine:true,player_id:'2'};
    if(b.action==='convoy-stock')return state.status===200?setTimeout(()=>ok('application/json',JSON.stringify({ok:true,players:state.players,covers:state.covers,now:ago(0),...(b.demand_id?{demand:demands.find(d=>d.id===b.demand_id),permissions}:{})})),state.delay):ok('application/json','{"ok":false,"error":"Le droit chef actif en base est nécessaire."}',state.status);
    if(b.action==='convoy-check'){state.sent=b;return state.check?.error?ok('application/json',JSON.stringify({ok:false,error:state.check.error}),409):ok('application/json',JSON.stringify({ok:true,ready:true,overage:{pommes:'0',materiaux:'0'},envoi:{apples:b.apples,wood:b.wood},...state.check}));}
    return ok('application/json',JSON.stringify({ok:true,demands:state.list,permissions,...(chef&&state.embed?{stock:{players:state.players,covers:state.covers,now:ago(0)}}:{})}));}
   if(u.pathname==='/commerce.php')return ok('text/html',html);
   return ok('text/css','');});
  await page.goto('https://s5.fourmizzz.fr/commerce.php');
  await page.evaluate(()=>localStorage.clear());
  await page.evaluate((code,chef)=>{(0,eval)(code+'\nwindow.cleanup=mountConvoys({document,window,pseudo:"Sender"},{token:"'+'a'.repeat(64)+'"},new Date().toISOString(),{self:"2",attack_speed:10,players:[{player_id:"2",pseudo:"Sender",x:100,y:100}]},'+chef+');');},code,chef);
  await page.waitForSelector('#uptep-convoys-panel-current form');return {page,calls,errors,state,assets};
 }
 const clean=s=>s.replace(/[\s\u00a0\u202f]+/g,' ').trim();
 // Each card: its resource rows ("Matériaux|figures|gap"), its calculation and its notes, as shown.
 const bars=page=>page.$$eval('#uptep-convoys-panel-current .uptep-card',es=>es.map(e=>[...e.querySelectorAll('.uptep-res')].map(r=>[...r.children].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim()).join('|')).join(' / ')));
 const details=(page,n=0)=>page.$$eval('#uptep-convoys-panel-current .uptep-card',(es,n)=>[...es[n].querySelectorAll('.uptep-calc tr')].map(r=>[...r.cells].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim()).join('|')),n);
 const notes=(page,n=0)=>page.$$eval('#uptep-convoys-panel-current .uptep-card',(es,n)=>[...es[n].querySelectorAll('.uptep-card-details p')].map(x=>x.textContent.replace(/[\s\u00a0\u202f]+/g,' ').trim()),n);

 const ui=page=>page.evaluate(()=>{const f=document.querySelector('#uptep-convoys-panel-current form'),send=f.querySelector('button[type=submit]');return {wood:f.querySelector('input[name=wood]').disabled,max:f.querySelector('button[title^=Remplit]').disabled,send:send.disabled,label:send.textContent,lock:!f.querySelector('.uptep-convoy-lock').hidden,folded:f.dataset.collapsed==='1',gap:f.querySelector('.uptep-res-gap').textContent.replace(/[\s\u00a0\u202f]+/g,' ')};});
 const shown=page=>page.$$eval('.uptep-convoy-production',es=>es.map(e=>!e.hidden));
 const filters=page=>page.$$eval('.uptep-convoy-filters button',es=>es.map(e=>e.textContent.replace(/[\s\u00a0\u202f]+/g,' ')+(e.getAttribute('aria-pressed')==='true'?'*':'')));
 const MEMBER=['Matériaux|Envoyé 67 735 953 / 131 072 000 52 %|Reste 63 336 047','Matériaux|Envoyé 67 735 953 / 131 072 000 52 %|Reste 5 000 000','Matériaux|Envoyé 67 735 953|'];
 // Not a chef: no stock, nothing asked. Apples are not asked: no apple row nor input.
 let t=await open(false);await new Promise(r=>setTimeout(r,500));assert.equal(await t.page.$('.uptep-convoy-stock'),null);assert.deepEqual(await bars(t.page),MEMBER);assert.deepEqual(await shown(t.page),[true,true,false],'members without the stock keep the estimate');assert(!t.calls.includes('convoy-stock'));
 assert.deepEqual(await t.page.$$eval('#uptep-convoys-panel-current label',es=>es.map(e=>e.hidden)),[true,false,true,false,true,false]);assert.deepEqual(await filters(t.page),['À compléter (3)','Couvertes (0)','Toutes (3)*']);
 assert.deepEqual(await details(t.page,1),['|Matériaux','Demandé|131 072 000','Déjà envoyé (convois déclarés)|67 735 953','Restant à envoyer, ajusté par un HC|5 000 000']);
 assert.equal(await t.page.$eval('.uptep-card',e=>e.querySelector('.uptep-card-details').hidden),true,'details closed by default');assert.deepEqual(t.errors,[]);await t.page.close();

 // Chef.
 t=await open(true);const {page,state,calls}=t;await page.waitForFunction(()=>document.querySelector('.uptep-res-figures')?.textContent.includes('+'));
 // 53 785 219 − 2 000 000 received for another demand, + 8 762 234 on their way for this one.
 assert.deepEqual(await bars(page),['Matériaux|51 785 219 + 8 762 234 / 131 072 000 46 %|Manque 70 524 547',...MEMBER.slice(1)]);
 assert.deepEqual(await details(page),['|Matériaux','Demandé|131 072 000','Déjà envoyé (convois déclarés)|67 735 953','Restant à envoyer|63 336 047','Stock simulé de J43|51 785 219','En route pour cette demande|8 762 234','Non comptés : ressources d’autres demandes|−3 000 000','Couvert : stock + en route|60 547 453','Manquant|70 524 547']);
 const prod=(await notes(page))[0];assert.match(prod,/^Auto-production ≈ 5 j [34] h( \d+ min)? \(249 cycles, vers le \d\d\/\d\d \d\d:[03]0\)$/);assert.equal(await page.$eval('.uptep-convoy-production',e=>e.textContent.replace(/[\s\u00a0\u202f]+/g,' ')),prod.replace('Auto-production','Auto-prod'));
 assert.match((await notes(page))[1],/Stock simulé en temps réel depuis le relevé UPTEP\+ du/);assert.match((await notes(page,1))[0],/Aucun relevé UPTEP\+ des ressources de J679/);assert.match((await notes(page,2))[0],/Relevé trop ancien/);
 assert.deepEqual(await page.$$eval('.uptep-convoy-legend span',es=>es.map(e=>e.textContent)),['Stock simulé','En route','Manquant']);assert.deepEqual(calls,['convoy-demands'],'the stock comes with the list');assert.deepEqual([...new Set(t.assets)],['/assets/portal.js'],'the bridge only loads portal.js');

 assert.deepEqual(await shown(page),[true,true,false],'from the stock; theoretical without a stock; none on a relay');assert.match(await page.$$eval('.uptep-convoy-tdc',es=>es[2].textContent.replace(/\s/g,'')),/144201/);
 await page.type('#uptep-convoys-panel-current input[name=wood]','12');assert.equal(await page.$eval('.uptep-card-after',e=>e.textContent.replace(/[\s\u00a0\u202f]+/g,' ')),'Après cet envoi : il manquera encore ≈ 70 524 535 matériaux.');
 if(shots)await (await page.$('#uptep-convoys')).screenshot({path:shots+'/stock-list.png'});
 state.covers={...state.covers,870:COVER2};state.players['43'].incoming.push(convoy('3','870','Dernier','500000',5));
 state.delay=1500;const click=n=>page.evaluate(n=>document.querySelectorAll('.uptep-convoy-stock')[n].click(),n);
 await click(0);await page.waitForSelector('#uptep-convoy-modal[open] .uptep-stock-table',{timeout:1200});
 assert.match(await page.$eval('#uptep-convoy-modal',e=>e.textContent),/Actualisation…/,'known data shown at once');assert.equal(await page.$('#uptep-convoy-modal .uptep-detail-actions'),null);
 await page.waitForSelector('#uptep-convoy-modal .uptep-detail-actions');state.delay=0;assert.deepEqual(calls,['convoy-demands','convoy-stock'],'one call for the pop-up');
 const cells=()=>page.$$eval('#uptep-convoy-modal .uptep-stock-table tr',es=>es.map(e=>[...e.cells].map(c=>c.textContent.replace(/[\s  ]+/g,' ')).join('|')));
 const rows=await cells(),has=s=>assert(rows.some(r=>r.startsWith(s)),s+'\n'+rows.join('\n'));
 has('Production depuis (17 cycles, colonies comprises)|—|+3 410 254');has('Convois reçus depuis|0|+19 652 119');has('Stock estimé maintenant|9 141 079|53 785 219');
 has('🚚 En route|0|10 262 234');has('Stock estimé + en route|9 141 079|64 047 453');has('Demandé au départ (#870)|0|131 072 000');has('Restant à envoyer|0|63 336 047');has('Envoyé (convois déclarés)|0|67 735 953');has('Convois d’autres demandes, non comptés|0|−3 000 000');has('Couvert pour cette demande|9 141 079|61 047 453');has('Manquant|0|70 024 547');
 has('Ami|0|8 762 234');has('Autre|0|1 000 000');has('Dernier|0|500 000');has('Pour cette demande|0|9 262 234');has('Total|0|10 262 234');
 assert.equal(await page.$$eval('#uptep-convoy-modal .uptep-stock-other',e=>e.length),1);
 const labels=await page.$$eval('#uptep-convoy-modal .uptep-detail-actions button',es=>es.map(e=>e.textContent));assert.deepEqual(labels.slice(0,4),['Modifier','Annuler la demande','Terminer la demande','Suspendre']);
 assert.equal((await bars(page))[0],'Matériaux|51 785 219 + 9 262 234 / 131 072 000 47 %|Manque 70 024 547','card refreshed by the pop-up');
 if(shots)await (await page.$('#uptep-convoy-modal')).screenshot({path:shots+'/stock-popup.png'});
 await page.evaluate(()=>[...document.querySelectorAll('#uptep-convoy-modal .uptep-detail-actions button')].find(b=>b.textContent==='Modifier').click());
 assert.equal(await page.$eval('#uptep-convoy-modal [name=wood]',e=>e.value.replace(/\D/g,'')),'63336047','update the demand from the pop-up');
 await page.click('.uptep-modal-close');assert.equal(await page.$('#uptep-convoy-modal[open]'),null);
 assert.equal(await page.$eval('#uptep-convoys-panel-current input[name=wood]',e=>e.value),'012','typed amounts kept');
 await click(1);await page.waitForFunction(()=>/Aucun relevé UPTEP\+/.test(document.querySelector('#uptep-convoy-modal')?.textContent)&&/Aucun convoi déclaré en route/.test(document.querySelector('#uptep-convoy-modal').textContent));await page.click('.uptep-modal-close');
 await click(2);await page.waitForFunction(()=>/Relevé trop ancien/.test(document.querySelector('#uptep-convoy-modal')?.textContent));assert(!(await cells()).some(r=>r.startsWith('Stock estimé')));
 await page.setViewport({width:390,height:800});assert.equal(await page.$eval('#uptep-convoy-modal',e=>e.scrollWidth>e.clientWidth+1),false,'pop-up fits a phone');await page.click('.uptep-modal-close');
 // Right withdrawn meanwhile: the stock goes away.
 state.status=403;await click(0);await page.waitForFunction(()=>!document.querySelector('.uptep-convoy-stock'));assert.deepEqual(await shown(page),[true,true,false]);assert.deepEqual(await bars(page),MEMBER);
 assert.equal(calls.filter(a=>a==='convoy-stock').length,4);assert(!calls.includes('convoy-detail'));await page.evaluate(()=>window.cleanup());assert.deepEqual(t.errors,[]);
 // Server without the stock in the list: asked for separately.
 t=await open(true,{embed:false});await t.page.waitForFunction(()=>document.querySelector('.uptep-res-figures')?.textContent.includes('+'));assert.deepEqual(t.calls,['convoy-demands','convoy-stock']);assert.deepEqual(t.errors,[]);
 // Calculation.
 const calc=new Function(read('userscript/src/convoys.js').match(/function convoyColonyCapacity[\s\S]*?\n}/)[0]+read('userscript/src/convoy-stock.js')+';return {convoyStockProduction}')();
 const at=Date.UTC(2026,11,1,10,10);assert.deepEqual(calc.convoyStockProduction({production:{capacity_per_cycle:'100'}},250n,at),{cycles:3n,finish:Date.UTC(2026,11,1,11,30),minutes:80n});
 assert.equal(calc.convoyStockProduction({production:{capacity_per_cycle:'0'}},5n,at),null);assert.equal(calc.convoyStockProduction({production:{relay:true,capacity_per_cycle:'9'}},5n,at),null);assert.equal(calc.convoyStockProduction({production:{capacity_per_cycle:null}},5n,at),null);
 // Covered demand.
 t=await open(true);await t.page.waitForFunction(()=>document.querySelector('.uptep-convoy-stock'));t.state.covers={...t.state.covers,870:cover(200000000,0,0)};await t.page.evaluate(()=>document.querySelectorAll('.uptep-convoy-stock')[0].click());await t.page.waitForFunction(()=>document.querySelector('.uptep-res-gap').textContent==='Couvert ✓');assert.deepEqual(await ui(t.page),{wood:false,max:true,send:false,label:'Envoyer quand même',lock:true,folded:true,gap:'Couvert ✓'},'locked for members, a chef may insist');
 await t.page.waitForSelector('#uptep-convoy-modal .uptep-detail-actions');await t.page.click('.uptep-modal-close');
 assert.deepEqual(await filters(t.page),['À compléter (2)','Couvertes (1)','Toutes (3)*']);await t.page.click('.uptep-convoy-filters button[data-filter=covered]');assert.deepEqual(await t.page.$$eval('.uptep-card',es=>es.map(e=>e.hidden)),[false,true,true]);
 await t.page.click('.uptep-convoy-filters button[data-filter=todo]');assert.deepEqual(await t.page.$$eval('.uptep-card',es=>es.map(e=>e.hidden)),[true,false,false]);assert.equal(await t.page.evaluate(()=>localStorage.getItem('uptep-convoys-filter')),'todo');await t.page.click('.uptep-convoy-filters button[data-filter=all]');
 await t.page.click('.uptep-card-fold');assert.equal((await ui(t.page)).folded,false,'a covered demand opens on demand');await t.page.close();
 // What is missing, for every member: Max and typed amounts limited, locked once covered.
 const withMissing=wood=>demands.map((d,i)=>i?{...d,manquant:null}:{...d,manquant:{apples:'0',wood}});
 const set=(page,v)=>page.evaluate(v=>{const i=document.querySelector('#uptep-convoys-panel-current input[name=wood]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));return i.value;},v);
 const info=page=>page.$eval('.uptep-convoy-max',e=>e.hidden?'':e.textContent.replace(/[\s\u00a0\u202f]+/g,' ')),submit=page=>page.evaluate(()=>document.querySelector('#uptep-convoys-panel-current form').requestSubmit());
 t=await open(false,{list:withMissing('5000')});assert.deepEqual(await ui(t.page),{wood:false,max:false,send:false,label:'Envoyer',lock:false,folded:false,gap:'Manque 5 000'});assert.equal((await bars(t.page))[0],'Matériaux|Couvert ≈ 131 067 000 / 131 072 000 100 %|Manque 5 000');
 assert.equal(await set(t.page,'4999'),'4999');assert.equal(await info(t.page),'');assert.match(await t.page.$eval('.uptep-card-after',e=>e.textContent),/il manquera encore ≈ 1 matériaux/);assert.equal(await set(t.page,'5000'),'5000');assert.equal(await t.page.$eval('.uptep-card-after',e=>e.textContent),'Après cet envoi : demande couverte ✓');assert.equal(await set(t.page,'9k'),'5000');assert.match(await info(t.page),/ajustée au manquant : 5 000 matériaux/);
 await t.page.evaluate(()=>{document.querySelector('#uptep-convoys-panel-current form button[title^=Remplit]').click();});await t.page.waitForFunction(()=>/^Max|Aucune/.test(document.querySelector('.uptep-convoy-max').textContent));
 const maxed=await t.page.$eval('#uptep-convoys-panel-current input[name=wood]',e=>Number(e.value));assert(maxed<=5000);if(maxed===5000)assert.match(await info(t.page),/tout ce qui manque/);
 // Less missing at the time of sending: adjusted, then carries on.
 await set(t.page,'5000');t.state.check={envoi:{apples:'0',wood:'1200'}};await submit(t.page);await t.page.waitForFunction(()=>document.querySelector('#uptep-convoys-panel-current input[name=wood]').value==='1200');
 assert.deepEqual([t.state.sent.wood,t.state.sent.adjust,t.state.sent.force],['5000',true,undefined]);assert.match(await info(t.page),/manquant actuel : 0 pommes · 1 200/);await t.page.waitForFunction(()=>document.querySelector('#uptep-convoys').getAttribute('aria-busy')==='false');const tracked=JSON.parse(await t.page.evaluate(()=>localStorage.getItem('uptep-convoys-s5:Sender')));if(tracked)assert.equal(tracked.order.wood,'1200');else assert.match(await t.page.$eval('#uptep-convoys [role=status]',e=>e.textContent),/insuffisantes/);await t.page.close();
 // Covered meanwhile: refused by the server.
 t=await open(false,{list:withMissing('5000')});await set(t.page,'50');t.state.check={error:'Demande verrouillée : test'};await submit(t.page);await t.page.waitForFunction(()=>/verrouillée : test/.test(document.querySelector('#uptep-convoys [role=status]').textContent));await t.page.close();
 t=await open(false,{list:withMissing('0')});assert.deepEqual(await ui(t.page),{wood:true,max:true,send:true,label:'Envoyer',lock:true,folded:true,gap:'Couvert ✓'});
 assert.match(await t.page.$eval('.uptep-convoy-lock',e=>e.textContent),/HC ou J43 la termine/);assert.equal(await t.page.$$eval('.uptep-convoy-lock',e=>e.filter(x=>!x.hidden).length),1);
 if(shots)await (await t.page.$('#uptep-convoys')).screenshot({path:shots+'/locked.png'});await t.page.close();
 // A chef insists: asked to confirm, sent unchanged.
 t=await open(true,{list:withMissing('0'),cover:{...covers(),870:cover(200000000,0,0)}});await t.page.waitForFunction(()=>document.querySelector('.uptep-convoy-stock'));assert.equal((await ui(t.page)).label,'Envoyer quand même');assert.equal(await set(t.page,'70'),'70');
 let asked=0,accept=false;t.page.on('dialog',d=>{asked++;return accept?d.accept():d.dismiss();});await submit(t.page);await t.page.waitForFunction(()=>/annulé/.test(document.querySelector('#uptep-convoys [role=status]').textContent));assert.equal(t.state.sent,null);
 accept=true;t.state.check={error:'stop'};await submit(t.page);await t.page.waitForFunction(()=>/stop/.test(document.querySelector('#uptep-convoys [role=status]').textContent));assert.deepEqual([asked,t.state.sent.force,t.state.sent.wood],[2,true,'70']);
 if(shots)await (await t.page.$('#uptep-convoys')).screenshot({path:shots+'/locked-chef.png'});
 // Chef right withdrawn: the list's own value applies, no more insisting.
 t.state.status=403;await t.page.evaluate(()=>document.querySelector('.uptep-convoy-stock').click());await t.page.waitForFunction(()=>document.querySelector('#uptep-convoys-panel-current form button[type=submit]').textContent==='Envoyer');assert.deepEqual(await ui(t.page),{wood:true,max:true,send:true,label:'Envoyer',lock:true,folded:true,gap:'Couvert ✓'});assert.deepEqual(t.errors,[]);await t.page.close();
 // Locked for good by a stock reading (scriptConvoyCovers): stays covered though the stock now shows it spent.
 const HELD='2026-12-04T04:28:12+00:00',heldList=demands.map((d,i)=>i?{...d,manquant:null}:{...d,manquant:{apples:'0',wood:'0',held:HELD}});
 t=await open(false,{list:heldList});assert.deepEqual(await ui(t.page),{wood:true,max:true,send:true,label:'Envoyer',lock:true,folded:true,gap:'Couvert ✓'});
 assert.match(await t.page.$eval('.uptep-convoy-lock',e=>e.textContent),/^Couverte depuis le 04\/12 05:28 d’après un relevé du stock de J43 .*HC ou J43 la termine/);await t.page.close();
 t=await open(true,{list:heldList,cover:{...covers(),870:{...cover(10,0,0),held:HELD}}});await t.page.waitForFunction(()=>document.querySelector('.uptep-convoy-stock'));
 assert.deepEqual(await ui(t.page),{wood:false,max:true,send:false,label:'Envoyer quand même',lock:true,folded:true,gap:'Couvert ✓'});
 assert.match(await t.page.$eval('#uptep-convoys-panel-current .uptep-card-bars',e=>e.textContent),/Couvert ≈ 131\s072\s000 \/ 131\s072\s000/);
 await t.page.evaluate(()=>document.querySelector('.uptep-convoy-stock').click());await t.page.waitForFunction(()=>/verrouillée depuis le 04\/12 05:28/.test(document.querySelector('#uptep-convoy-modal')?.textContent||''));
 if(shots)await (await t.page.$('#uptep-convoys')).screenshot({path:shots+'/held.png'});assert.deepEqual(t.errors,[]);await t.page.close();
 console.log('OK: cards and filters, stock and details for chefs only, pop-up details and actions, unknown and old readings, right withdrawn, missing and lock, lock kept after a launch');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
