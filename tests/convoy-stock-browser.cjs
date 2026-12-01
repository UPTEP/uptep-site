// node tests/convoy-stock-browser.cjs — in-game convoy page, chefs: requester's stock and what is on its way.
// Goes through the real portal bridge (portal.js). No database, no network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const puppeteer=require(process.env.PUPPETEER_MODULE||'/root/fzzz-collector/node_modules/puppeteer-core');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),shots=process.env.UPTEP_SHOTS;
const ago=h=>new Date(Date.now()-h*3600000).toISOString().replace(/\.\d+Z$/,'+00:00');
const demand=(id,player,objet)=>({id,target:'J'+player,pseudo_demandeur:'J'+player,iddemandeur:player,objet,niveau:17,nbpomme_restant:'0',nbmateriaux_restant:'63336047',nbpomme_original:'0',nbmateriaux_original:'131072000',valide:true,fini:false,annulee:false,version_modification:'v',date_demande:ago(50),ajustements:[],production:{tdc:'283674',capacity_per_cycle:'283674'}});
const demands=[demand('870','43','Laboratoire'),demand('867','679','Solarium'),demand('702','1338','Relais')];
demands[2].production={tdc:'144201',capacity_per_cycle:null,colonies_included:true,relay:true};
const convoy=(id,demand_id,sender,wood,h)=>({id,demand_id,objet:demand_id==='870'?'Laboratoire':'Relais Sud',niveau:17,sender,apples:'0',wood,arrival:ago(-h)});
const players=()=>({
 43:{reading:{apples:'9141079',wood:'30722846',at:ago(9.2)},estimate:{apples:'9141079',wood:'53785219',production:'3410254',cycles:17,received:{apples:'0',wood:'19652119'},sent:{apples:'0',wood:'0'}},incoming:[convoy('1','870','Ami',"8762234",1),convoy('2','703','Autre',"1000000",3)]},
 679:{reading:null,estimate:null,incoming:[]},
 1338:{reading:{apples:'5',wood:'7000',at:ago(80)},estimate:null,incoming:[]}});
(async()=>{const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const html=read('tests/fixtures/commerce.html').replace(/<script type="text\/javascript">/g,'<script type="application/json">');
 const code=['chaine','construction-demands','convoy-management','convoy-stock','convoys'].map(n=>read('userscript/src/'+n+'.js')).join('\n');
 async function open(chef,{status=200,embed=true}={}){
  const page=await browser.newPage(),calls=[],errors=[],assets=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1000,height:900});await page.setRequestInterception(true);
  const state={players:players(),status,delay:0,embed};const portal=bridge=>{let h=read('public/portal.php');h=h.replace(/<\?php if\(!\$bridge\): \?>([\s\S]*?)<\?php endif; \?>/,bridge?'':'$1');return h.replace(/<\?php[\s\S]*?\?>/g,'');};
  page.on('request',r=>{const u=new URL(r.url()),ok=(contentType,body,s=200)=>r.respond({status:s,contentType:contentType+'; charset=utf-8',body});
   if(u.pathname==='/portal.php')return ok('text/html',portal(u.searchParams.has('bridge')));
   if(u.pathname.startsWith('/assets/'))assets.push(u.pathname);
   if(u.pathname==='/assets/portal.js')return ok('application/javascript',read('public/assets/portal.js'));
   if(u.pathname==='/portal-api.php'){const b=JSON.parse(r.postData());calls.push(b.action);
    const permissions={is_chaine:true,player_id:'2'};
    if(b.action==='convoy-stock')return state.status===200?setTimeout(()=>ok('application/json',JSON.stringify({ok:true,players:state.players,now:ago(0),...(b.demand_id?{demand:demands.find(d=>d.id===b.demand_id),permissions}:{})})),state.delay):ok('application/json','{"ok":false,"error":"Le droit chef actif en base est nécessaire."}',state.status);
    return ok('application/json',JSON.stringify({ok:true,demands,permissions,...(chef&&state.embed?{stock:{players:state.players,now:ago(0)}}:{})}));}
   if(u.pathname==='/commerce.php')return ok('text/html',html);
   return ok('text/css','');});
  await page.goto('https://s5.fourmizzz.fr/commerce.php');
  await page.evaluate((code,chef)=>{(0,eval)(code+'\nwindow.cleanup=mountConvoys({document,window,pseudo:"Sender"},{token:"'+'a'.repeat(64)+'"},new Date().toISOString(),{self:"2",attack_speed:10,players:[{player_id:"2",pseudo:"Sender",x:100,y:100}]},'+chef+');');},code,chef);
  await page.waitForSelector('#uptep-convoys-panel-current form');return {page,calls,errors,state,assets};
 }
 const texts=page=>page.$$eval('.uptep-convoy-stock',es=>es.map(e=>e.textContent.replace(/[\s  ]+/g,' ')));

 // Not a chef: nothing shown, nothing asked.
 let t=await open(false);await new Promise(r=>setTimeout(r,500));assert.equal(await t.page.$('.uptep-convoy-stock'),null);assert(!t.calls.includes('convoy-stock'));assert.deepEqual(t.errors,[]);await t.page.close();

 // Chef.
 t=await open(true);const {page,state,calls}=t;await page.waitForFunction(()=>document.querySelector('.uptep-convoy-stock')?.textContent.includes('≈'));
 assert.deepEqual(await texts(page),['Stock ≈ 53 785 219 matériaux · 9 141 079 pommes · relevé il y a 9 h · 🚚 9 762 234 matériaux en route','Stock inconnu · rien en route','Ancien stock : 7 000 matériaux · 5 pommes · relevé il y a 3 j · rien en route']);
 assert.deepEqual(calls,['convoy-demands'],'the stock comes with the list');assert.deepEqual([...new Set(t.assets)],['/assets/portal.js'],'the bridge only loads portal.js');
 assert.deepEqual(await page.$$eval('.uptep-convoy-production',es=>es.map(e=>getComputedStyle(e).display!=='none')),[true,true,false],'no production estimate on a relay');assert.match(await page.$$eval('.uptep-convoy-tdc',es=>es[2].textContent.replace(/\s/g,'')),/144201/);
 await page.type('#uptep-convoys-panel-current input[name=wood]','12');
 if(shots)await (await page.$('#uptep-convoys')).screenshot({path:shots+'/stock-list.png'});
 state.players['43'].incoming.push(convoy('3','870','Dernier','500000',5));
 state.delay=1500;const click=n=>page.evaluate(n=>document.querySelectorAll('.uptep-convoy-stock')[n].click(),n);
 await click(0);await page.waitForSelector('#uptep-convoy-modal[open] .uptep-stock-table',{timeout:1200});
 assert.match(await page.$eval('#uptep-convoy-modal',e=>e.textContent),/Actualisation…/,'known data shown at once');assert.equal(await page.$('#uptep-convoy-modal .uptep-detail-actions'),null);
 await page.waitForSelector('#uptep-convoy-modal .uptep-detail-actions');state.delay=0;assert.deepEqual(calls,['convoy-demands','convoy-stock'],'one call for the pop-up');
 const cells=()=>page.$$eval('#uptep-convoy-modal .uptep-stock-table tr',es=>es.map(e=>[...e.cells].map(c=>c.textContent.replace(/[\s  ]+/g,' ')).join('|')));
 const rows=await cells(),has=s=>assert(rows.some(r=>r.startsWith(s)),s+'\n'+rows.join('\n'));
 has('Production depuis (17 cycles, colonies comprises)|—|+3 410 254');has('Convois reçus depuis|0|+19 652 119');has('Stock estimé maintenant|9 141 079|53 785 219');
 has('🚚 En route|0|10 262 234');has('Stock estimé + en route|9 141 079|64 047 453');has('Demandé au départ (#870)|0|131 072 000');has('Restant à envoyer|0|63 336 047');
 has('Ami|0|8 762 234');has('Autre|0|1 000 000');has('Dernier|0|500 000');has('Pour cette demande|0|9 262 234');has('Total|0|10 262 234');
 assert.equal(await page.$$eval('#uptep-convoy-modal .uptep-stock-other',e=>e.length),1);
 const labels=await page.$$eval('#uptep-convoy-modal .uptep-detail-actions button',es=>es.map(e=>e.textContent));assert.deepEqual(labels.slice(0,4),['Modifier','Annuler la demande','Terminer la demande','Suspendre']);
 assert.match((await texts(page))[0],/10 262 234 matériaux en route/,'badge refreshed by the pop-up');
 if(shots)await (await page.$('#uptep-convoy-modal')).screenshot({path:shots+'/stock-popup.png'});
 await page.evaluate(()=>[...document.querySelectorAll('#uptep-convoy-modal .uptep-detail-actions button')].find(b=>b.textContent==='Modifier').click());
 assert.equal(await page.$eval('#uptep-convoy-modal [name=wood]',e=>e.value.replace(/\D/g,'')),'63336047','update the demand from the pop-up');
 await page.click('.uptep-modal-close');assert.equal(await page.$('#uptep-convoy-modal[open]'),null);
 assert.equal(await page.$eval('#uptep-convoys-panel-current input[name=wood]',e=>e.value),'012','typed amounts kept');
 await click(1);await page.waitForFunction(()=>/Aucun relevé UPTEP\+/.test(document.querySelector('#uptep-convoy-modal')?.textContent)&&/Aucun convoi déclaré en route/.test(document.querySelector('#uptep-convoy-modal').textContent));await page.click('.uptep-modal-close');
 await click(2);await page.waitForFunction(()=>/Relevé trop ancien/.test(document.querySelector('#uptep-convoy-modal')?.textContent));assert(!(await cells()).some(r=>r.startsWith('Stock estimé')));
 await page.setViewport({width:390,height:800});assert.equal(await page.$eval('#uptep-convoy-modal',e=>e.scrollWidth>e.clientWidth+1),false,'pop-up fits a phone');await page.click('.uptep-modal-close');
 // Right withdrawn meanwhile: the stock goes away.
 state.status=403;await click(0);await page.waitForFunction(()=>[...document.querySelectorAll('.uptep-convoy-stock')].every(b=>b.hidden));
 assert.equal(calls.filter(a=>a==='convoy-stock').length,4);assert(!calls.includes('convoy-detail'));await page.evaluate(()=>window.cleanup());assert.deepEqual(t.errors,[]);
 // Server without the stock in the list: asked for separately.
 t=await open(true,{embed:false});await t.page.waitForFunction(()=>document.querySelector('.uptep-convoy-stock')?.textContent.includes('≈'));assert.deepEqual(t.calls,['convoy-demands','convoy-stock']);assert.deepEqual(t.errors,[]);
 console.log('OK: chefs only, stock and incoming badge, pop-up details and actions, unknown and old readings, right withdrawn');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
