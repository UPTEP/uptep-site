// node tests/alliance-dashboard-browser.cjs — in-game dashboard (kind filter, order with two running works) and
// pending demands (works read in the game). No database, no network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const puppeteer=require(process.env.PUPPETEER_MODULE||'/root/fzzz-collector/node_modules/puppeteer-core');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),shots=process.env.UPTEP_SHOTS;
const day=n=>new Date(Date.now()+n*86400000).toISOString().replace(/\.\d+Z$/,'+00:00');
const work=(label,level,kind,n,source='game')=>({label,level,kind,at:day(n),source});
const C='construction',R='recherche',none={construction:null,recherche:null};
const member=(name,running,last=none,pending=none)=>({id:name,name,running,last,pending,buildings:{dome:1},research:{armes:1},buildings_at:null,research_at:null});
const dashboard={stale_days:7,columns:{buildings:[{key:'dome',label:'Dôme',short:'Dôme'}],research:[{key:'armes',label:'Armes',short:'Armes'}]},rows:[
 member('Deux',[work('Solarium',17,C,1,'both'),work('Couveuse',18,C,5)]),
 member('Mixte',[work('Dôme',9,C,2),work('Armes',11,R,4)],{construction:work('Loge',3,C,-9),recherche:work('Acide',4,R,-1)},{construction:work('Caserne',5,C,-2),recherche:work('Poison',2,R,-6)}),
 member('Seul',[work('Laboratoire',16,C,3,'demand')]),
 member('Libre',[],{construction:work('Dôme',8,C,-3),recherche:null}),
]};
const demand=(id,objet,kind,travaux)=>({id,target:'J'+id,pseudo_demandeur:'J'+id,iddemandeur:id,nbpomme_restant:'1000',nbmateriaux_restant:'2000',objet,niveau:12,type_construction:kind,date_demande:day(-1),lancement_precedent:null,derniere_validation:null,travaux});
const pending=[demand('1','Dôme',C,[work('Solarium',17,C,3,'both'),work('Salle d’analyse',13,C,4)]),demand('2','Couveuse',C,[]),demand('3','VA',R,[work('Armes',11,R,-2)]),demand('4','Solarium',C,[work('Loge impériale',8,C,1),work('Couveuse',19,C,5)])];
(async()=>{const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:800,height:900});
 const html=read('tests/fixtures/commerce.html').replace(/<script type="text\/javascript">/g,'<script type="application/json">');
 await page.setRequestInterception(true);
 page.on('request',r=>{const u=new URL(r.url()),ok=(contentType,body)=>r.respond({contentType:contentType+'; charset=utf-8',body});
  if(u.pathname==='/dash')return ok('text/html','<!doctype html><link rel=stylesheet href=/assets/portal.css><link rel=stylesheet href=/assets/portal-dashboard.css><body class="dashboard-mode"><main><section id="alliance-dashboard"></section></main>');
  if(u.pathname.startsWith('/assets/')&&fs.existsSync(path.join(root,'public',u.pathname)))return ok(u.pathname.endsWith('.css')?'text/css':'application/javascript',read('public'+u.pathname));
  if(u.pathname==='/portal.php')return ok('text/html',read('public/portal.php').replace(/<\?php[\s\S]*?\?>/g,''));
  if(u.pathname==='/portal-api.php'){const action=JSON.parse(r.postData()).action;return ok('application/json',JSON.stringify({ok:true,demands:action==='convoy-pending'?pending:[]}));}
  if(u.pathname==='/commerce.php')return ok('text/html',html);
  return ok('text/css','');});

 // Dashboard.
 await page.goto('https://uptep.top/dash');
 const start=async()=>{await page.addScriptTag({content:read('public/assets/portal-dashboard.js')});await page.evaluate(d=>window.uptepDashboard.start(async()=>d,document.getElementById('alliance-dashboard')),dashboard);await page.waitForSelector('.pd-follow');};
 await start();
 const rows=()=>page.$$eval('.pd-follow tbody tr',es=>es.map(e=>[e.cells[0].textContent,[...e.cells[1].querySelectorAll('.pd-object')].map(o=>o.firstChild.textContent.trim()).join('+'),e.cells[2].querySelector('.pd-object')?.firstChild.textContent.trim()??'—',e.cells[3].querySelector('.pd-object')?.firstChild.textContent.trim()??'—'].join('|')));
 const count=()=>page.$eval('.pd-counts',e=>e.textContent),pick=k=>page.click(`[data-kind="${k}"]`);
 const all=['Libre||Dôme niv. 8|—','Deux 1/2|Solarium niv. 17|—|—','Mixte 1/2|Dôme niv. 9|Acide niv. 4|Poison niv. 2','Seul|Laboratoire niv. 16|—|—','Mixte 2/2|Armes niv. 11|Acide niv. 4|Poison niv. 2','Deux 2/2|Couveuse niv. 18|—|—'];
 assert.deepEqual(await rows(),all,'each running work at its own date');assert.equal(await count(),'4 membres · 1 sans construction ni recherche en cours');
 if(shots)await page.screenshot({path:shots+'/dashboard.png'});
 await page.click('.pd-follow th:nth-child(2) button');assert.deepEqual(await rows(),[...all].reverse(),'descending');
 await page.click('.pd-follow th:nth-child(1) button');assert.equal((await rows())[0],'Deux|Solarium niv. 17+Couveuse niv. 18|—|—','other sorts: one row per member');assert.equal((await rows()).length,4);
 await page.click('.pd-follow th:nth-child(2) button');
 await pick('construction');assert.deepEqual(await rows(),['Libre||Dôme niv. 8|—','Deux 1/2|Solarium niv. 17|—|—','Mixte|Dôme niv. 9|Loge niv. 3|Caserne niv. 5','Seul|Laboratoire niv. 16|—|—','Deux 2/2|Couveuse niv. 18|—|—']);assert.equal(await count(),'4 membres · 1 sans construction en cours');
 await pick('recherche');assert.deepEqual(await rows(),['Deux||—|—','Libre||—|—','Seul||—|—','Mixte|Armes niv. 11|Acide niv. 4|Poison niv. 2']);assert.equal(await count(),'4 membres · 3 sans recherche en cours');
 await page.reload();await start();assert.equal(await page.$eval('[data-kind=recherche]',e=>e.getAttribute('aria-pressed')),'true','filter remembered');
 await page.evaluate(()=>[...document.querySelectorAll('.pd-tab')].find(b=>b.textContent==='Bâtiments').click());assert.equal(await page.$('.pd-kinds'),null,'no filter on the level tables');

 // Pending demands.
 await page.goto('https://s5.fourmizzz.fr/commerce.php');
 await page.evaluate(code=>{(0,eval)(code+'\nmountConvoys({document,window,pseudo:"Sender"},{token:"'+'a'.repeat(64)+'"},new Date().toISOString(),{self:"2",attack_speed:10,players:[{player_id:"2",pseudo:"Sender",x:100,y:100}]});');},['chaine','construction-demands','convoys'].map(n=>read('userscript/src/'+n+'.js')).join('\n'));
 await page.waitForSelector('#uptep-convoys-tab-pending');await page.evaluate(()=>document.getElementById('uptep-convoys-tab-pending').click());await page.waitForSelector('#uptep-convoys-panel-pending article');
 const text=await page.$$eval('#uptep-convoys-panel-pending article',es=>es.map(e=>e.textContent));
 assert.match(text[0],/🎮📦 Construction en cours : Solarium niv\. 17 · fin le/);assert.match(text[0],/🎮 Construction en cours : Salle d’analyse niv\. 13 · fin le/);
 assert.match(text[1],/❔ Aucune construction précédente connue/);assert.match(text[2],/🎮 Recherche précédente : Armes niv\. 11 · terminée le/);
 await page.select('.uptep-pending-sort','previous');
 assert.deepEqual(await page.$$eval('#uptep-convoys-panel-pending h3',es=>es.map(e=>e.textContent.match(/#(\d)/)[1])),['3','1','4','2'],'finished, then last to end, unknown last');
 if(shots)await (await page.$('#uptep-convoys-panel-pending')).screenshot({path:shots+'/pending.png'});
 assert.deepEqual(errors,[]);console.log('OK: dashboard filter and order with two works, pending demands with the works read in the game');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
