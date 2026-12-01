function readGameLevels(doc,pathname){
 const keys={buildings:['champignoniere','entrepot_nourriture','entrepot_materiaux','couveuse','solarium','laboratoire','salle_analyse','salle_combat','caserne','dome','loge_imperiale','etable_pucerons','etable_cochenilles'],research:['technique_ponte','bouclier','armes','architecture','communication','vitesse_chasse','vitesse_attaque','genetique','acide','poison']};
 const group=pathname.toLowerCase()==='/construction.php'?'buildings':pathname.toLowerCase()==='/laboratoire.php'?'research':null;if(!group)return null;
 const nodes=[...doc.querySelectorAll('#centre .niveau_amelioration')];if(nodes.length!==keys[group].length)return null;
 const values={};for(let i=0;i<nodes.length;i++){const match=nodes[i].textContent.match(/\bniveau\s+(\d+)\b/i);if(!match||Number(match[1])>999)return null;values[keys[group][i]]=Number(match[1]);}return {group,values};
}
// Works running on Construction.php / Laboratoire.php: "- Champignonnière 21 se termine dans : <span id="batiment_
// 1795992348">" (laboratory: "- Architecture 17 terminé dans: <span id="recherche_…">"). The countdown id carries the
// exact end (Unix seconds), checked against reste(seconds); one line per work, two with premium. A line that does not
// read cleanly is left out. The server maps the name to its building or research and checks it again.
function readGameWorks(doc,group,nowMs){
 const prefix=group==='buildings'?'batiment':group==='research'?'recherche':null;if(!prefix)return null;
 const root=doc.querySelector('#centre');if(!root)return null;
 const works=[],seen=new Set();
 for(const script of root.querySelectorAll('script'))for(const m of script.textContent.matchAll(/reste\(\s*(\d+)\s*,\s*["']([a-z]+)_(\d{9,11})["']\s*\)/g)){
  if(m[2]!==prefix||seen.has(m[3]))continue;seen.add(m[3]);
  const end=Number(m[3]),left=Number(m[1]);
  // The id and the countdown must agree (10 minutes for a slow page or a wrong clock).
  if(Number.isFinite(nowMs)&&Math.abs(end*1000-(nowMs+left*1000))>600000)continue;
  const line=doc.getElementById(m[2]+'_'+m[3])?.closest('strong');if(!line)continue;
  const text=line.textContent.replace(/[\s\u00a0]+/g,' ').trim().match(/^-\s*(.+?)\s+(\d{1,3})\s+(?:se termine|terminée?) dans\s*:/i);
  if(!text||text[1].length>80)continue;
  works.push({name:text[1],level:Number(text[2]),ends_at:end});
 }
 return works.slice(0,4);
}
function readGameArmy(doc){
 const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’']/g,'').toLowerCase().replace(/\s+/g,' ').trim();
 const units={jsn:'Jeune Soldate Naine',sn:'Soldate Naine',ne:'Naine d’Elite',js:'Jeune Soldate',s:'Soldate',se:'Soldate d’élite',c:'Concierge',ce:'Concierge d’élite',a:'Artilleuse',ae:'Artilleuse d’élite',t:'Tank',te:'Tank d’élite',tu:'Tueuse',tue:'Tueuse d’élite'};
 const table=[...doc.querySelectorAll('#centre table.simulateur')].find(t=>t.rows[0]?.cells[0]?.colSpan===10);if(!table)throw Error('Tableau de l’armée non reconnu. Aucune donnée envoyée.');
 // Empty locations use merged cells; count logical columns, not DOM cells.
 const values={};for(const row of table.rows){const label=row.cells[0]?.querySelector('.pas_sur_telephone');if(!label)continue;const key=Object.keys(units).find(k=>normalize(units[k])===normalize(label.textContent));if(!key)continue;if(key in values)throw Error('Ligne d’unité ambiguë. Aucune donnée envoyée.');
  let column=0;const groups=[[],[],[]];
  for(const cell of row.cells){
   const span=cell.colSpan||1;
   if(cell.rowSpan!==1 || column+span>10)throw Error('Ligne d’unité ambiguë. Aucune donnée envoyée.');
   if(column===0){if(span!==1)throw Error('Ligne d’unité ambiguë. Aucune donnée envoyée.');}
   else {
    const group=Math.floor((column-1)/3);
    if(Math.floor((column+span-2)/3)!==group)throw Error('Ligne d’unité ambiguë. Aucune donnée envoyée.');
    const text=cell.textContent.replace(/[\s\u00a0\u202f]/g,'');
    if(/^\d+$/.test(text))groups[group].push(BigInt(text));
    else if(text && !/^[←→‹›<>❮❯«»]+$/.test(text))throw Error('Effectif non reconnu pour '+units[key]+'.');
   }
   column+=span;
  }
  if(column!==10 || groups.some(g=>g.length>1))throw Error('Ligne d’unité ambiguë. Aucune donnée envoyée.');
  const total=groups.reduce((sum,g)=>sum+(g[0]??0n),0n);
  if(total>9223372036854775807n)throw Error('Effectif trop grand.');values[key]=String(total);
 }
 // The game can omit the two unavailable elite evolutions entirely.
 for(const key of ['ce','te'])if(!(key in values))values[key]='0';
 if(Object.keys(values).length!==14)throw Error('Armée incomplète : certaines unités ne sont pas visibles. Aucune donnée envoyée.');return {group:'army',values};
}

// Reine.php: the "Ouvrière" row carries the game's worker count in a hidden span (#armee_initial),
// premium or not. Read at every visit of the page.
function readGameWorkers(doc){
 const row=doc.querySelector('#centre tr.ligneAmelioration');if(!row||row.querySelector('h2')?.textContent.trim()!=='Ouvrière')return null;
 const text=doc.getElementById('armee_initial')?.textContent.replace(/[\s\u00a0\u202f]/g,'');
 if(!text||!/^\d{1,19}$/.test(text)||BigInt(text)>9223372036854775807n)return null;
 return {group:'workers',values:{total:BigInt(text).toString()}};
}
