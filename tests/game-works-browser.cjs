// node tests/game-works-browser.cjs — reading the works running in the game (pages saved on 2026-11-28).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const puppeteer=require(process.env.PUPPETEER_MODULE||'/root/fzzz-collector/node_modules/puppeteer-core');
const root=path.resolve(__dirname,'..'),code=fs.readFileSync(path.join(root,'userscript/src/collect.js'),'utf8');
const fixture=name=>fs.readFileSync(path.join(__dirname,'fixtures',name),'utf8');
(async()=>{const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const page=await browser.newPage();let body='';
 await page.setRequestInterception(true);page.on('request',r=>r.url().endsWith('/favicon.ico')?r.respond({status:404,body:''}):r.respond({contentType:'text/html; charset=utf-8',body}));
 async function open(url,html){body=html;await page.goto(url);await page.evaluate(code);}
 const read=(group,now)=>page.evaluate((group,now)=>readGameWorks(document,group,now),group,now);

 // Construction: one building running, its countdown id is the exact end (Sun 29/11 23:45:48 Paris).
 const consNow=(1795992348-105319)*1000;
 await open('https://s5.fourmizzz.fr/construction.php',fixture('construction-running.html'));
 assert.deepEqual(await read('buildings',consNow),[{name:'Champignonnière',level:21,ends_at:1795992348}]);
 assert.deepEqual(await read('research',consNow),[],'a construction is not a research');
 const levels=await page.evaluate(()=>readGameLevels(document,'/construction.php'));
 assert.equal(levels.values.champignoniere,20,'"niveau 20 -> 21" is still the current level 20');
 assert.deepEqual(await read('buildings',consNow+3600000),[],'id and countdown one hour apart: left out');
 assert.equal((await read('buildings',consNow+300000)).length,1,'five minutes of clock drift accepted');

 // Premium: two constructions at once, each with its own line and countdown.
 await page.evaluate(()=>{const first=document.querySelector('#centre strong');const second=first.cloneNode(true);
  second.innerHTML='- Solarium 17 se termine dans : <span id="batiment_1795999999">2 jours</span> - <a href="construction.php?annuler=1795999999">Annuler</a>';
  const s=document.createElement('script');s.textContent='reste(112970, "batiment_1795999999");';second.append(s);first.after(document.createElement('br'),second);});
 assert.deepEqual(await read('buildings',consNow),[{name:'Champignonnière',level:21,ends_at:1795992348},{name:'Solarium',level:17,ends_at:1795999999}]);
 // A line that does not read cleanly is left out, the others stay.
 await page.evaluate(()=>{document.querySelectorAll('#centre strong')[1].firstChild.textContent='- Solarium se termine dans : ';});
 assert.deepEqual(await read('buildings',consNow),[{name:'Champignonnière',level:21,ends_at:1795992348}]);

 // Laboratory: "terminé dans:" and a recherche_ id (Tue 01/12 00:16:43 Paris).
 const labNow=(1796080603-193522)*1000;
 await open('https://s5.fourmizzz.fr/laboratoire.php',fixture('laboratory-running.html'));
 assert.deepEqual(await read('research',labNow),[{name:'Architecture',level:17,ends_at:1796080603}]);
 assert.deepEqual(await read('buildings',labNow),[]);
 assert.equal((await page.evaluate(()=>readGameLevels(document,'/laboratoire.php'))).values.architecture,16);

 // Nothing running: an empty list (the server then drops what was cancelled).
 await open('https://s5.fourmizzz.fr/construction.php','<div id="centre">'+fixture('construction-native.html')+'</div>');
 assert.deepEqual(await read('buildings',Date.now()),[]);
 console.log('OK: works read on Construction and Laboratoire, premium, clock check, unreadable line, nothing running');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
