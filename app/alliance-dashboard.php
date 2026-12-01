<?php
declare(strict_types=1);
require_once __DIR__.'/stats.php';
require_once __DIR__.'/chaine.php';
require_once __DIR__.'/member-report.php';
require_once __DIR__.'/game-works.php';

/* In-game Alliance › Tableau de bord, for the chefs only: one row per UPTEP member with the construction
 * and research running (read in the game by UPTEP+, or confirmed launches of convoy demands), the latest finished one, the oldest demand
 * waiting for validation, and every building and research level recorded by UPTEP+. */

const DASHBOARD_STALE_DAYS=7;   // a level recorded longer ago than this is shown greyed

/** Short column headers of the level tables (full name in the tooltip). */
const DASHBOARD_SHORT=[
 'champignoniere'=>'Champi','entrepot_nourriture'=>'E. nour.','entrepot_materiaux'=>'E. mat.','couveuse'=>'Couv.','solarium'=>'Sola.',
 'laboratoire'=>'Labo','salle_analyse'=>'Analyse','salle_combat'=>'Combat','caserne'=>'Caserne','dome'=>'Dôme','loge_imperiale'=>'Loge',
 'etable_pucerons'=>'Puce.','etable_cochenilles'=>'Coch.',
 'technique_ponte'=>'TdP','bouclier'=>'Bouclier','armes'=>'Armes','architecture'=>'Archi','communication'=>'Comm.','vitesse_chasse'=>'VdC',
 'vitesse_attaque'=>'VdA','genetique'=>'Géné.','acide'=>'Acide','poison'=>'Poison',
];

/** Dashboard for the chef behind $actor (re-checked in the database on every request). */
function allianceDashboard(PDO $p,PDO $game,array $actor): array {
 if(!memberReportAllowed($p,$actor))throw new DomainException('Le droit chef actif en base est nécessaire.',403);
 $q=$game->prepare("SELECT 1 FROM players WHERE server='s5' AND player_id=? AND upper(alliance_tag)='UPTEP' AND is_present=true");$q->execute([$actor['game_player_id']]);
 if(!$q->fetchColumn())throw new DomainException('Accès réservé aux chefs membres UPTEP.',403);
 return allianceDashboardData($p,chainePlayers());
}

/** Rows for the given members (chainePlayers() order), read from the UPTEP database. Running and finished
 * works merge two sources: what UPTEP+ read in the game ('game') and the confirmed launches of convoy demands
 * ('demand'); the same building at the same level is shown once ('both'). Names are the official ones. */
function allianceDashboardData(PDO $p,array $players): array {
 $ids=array_map(static fn($pl)=>(string)$pl['player_id'],$players);
 $launches=[];$works=[];$pending=[];$stats=[];
 if($ids){
  $in=implode(',',array_fill(0,count($ids),'?'));
  // Confirmed launches of the members' demands, latest first.
  $q=$p->prepare("SELECT iddemandeur::text AS player,id::text,objet,niveau,fin_construction AS at,fin_construction>now() AS running FROM demandes_convois WHERE serveur='s5' AND NOT annulee AND lancement_construction IS NOT NULL AND iddemandeur IN ($in) ORDER BY fin_construction DESC,id DESC");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$launches[$r['player']][]=$r;
  // Works read in the game, latest first.
  $q=$p->prepare("SELECT player_id::text AS player,grp,work_key,level,ends_at AS at,ends_at>now() AS running FROM game_works WHERE player_id IN ($in) ORDER BY ends_at DESC");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$works[$r['player']][]=$r;
  // Oldest demand waiting for validation, per member.
  $q=$p->prepare("SELECT DISTINCT ON (iddemandeur) iddemandeur::text AS player,id::text,objet,niveau,date_demande AS at FROM demandes_convois WHERE serveur='s5' AND NOT valide AND NOT fini AND NOT annulee AND iddemandeur IN ($in) ORDER BY iddemandeur,date_demande,id");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$pending[$r['player']]=$r;
  // Levels recorded by UPTEP+, latest synchronised active account per member.
  $q=$p->prepare("SELECT DISTINCT ON (u.game_player_id) u.game_player_id::text AS player,s.data,s.buildings_synced_at,s.research_synced_at FROM user_stats s JOIN users u ON u.id=s.user_id WHERE u.status='active' AND u.game_player_id IN ($in) ORDER BY u.game_player_id,s.updated_at DESC");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$stats[$r['player']]=$r;
 }
 $iso=static fn(?string $at)=>$at===null?null:(new DateTimeImmutable($at))->format(DATE_ATOM);
 // A demand item: official name when the object is recognised ("VA" → "Vitesse d’attaque"), else as typed.
 $demand=static function(array $r)use($iso):array{
  $found=gameWorkKey($r['objet']??null,false);$level=$r['niveau']===null?null:(int)$r['niveau'];
  return ['label'=>$found?gameWorkLabel(...$found):($r['objet']??'Demande #'.$r['id']),'level'=>$level,'kind'=>$found?($found[0]==='research'?'recherche':'construction'):botConstructionKind($r['objet']??null),
   'at'=>$iso($r['at']),'source'=>'demand','match'=>($found?$found[1]:gameWorkNormalize((string)($r['objet']??''))).':'.$level];
 };
 $game=static fn(array $r)=>['label'=>gameWorkLabel($r['grp'],$r['work_key']),'level'=>(int)$r['level'],'kind'=>$r['grp']==='research'?'recherche':'construction','at'=>$iso($r['at']),'source'=>'game','match'=>$r['work_key'].':'.(int)$r['level']];
 // Game items first; a demand for the same work and level only marks it 'both'.
 $merge=static function(array $gameItems,array $demandItems):array{
  $out=[];
  foreach($gameItems as $g)$out[$g['match']]??=$g;
  foreach($demandItems as $d){if(isset($out[$d['match']])){if($out[$d['match']]['source']==='game')$out[$d['match']]['source']='both';}else $out[$d['match']]=$d;}
  $list=array_values($out);usort($list,static fn($a,$b)=>strcmp((string)$a['at'],(string)$b['at']));
  return array_map(static function($i){unset($i['match']);return $i;},$list);
 };
 $level=static fn($v):?int=>is_string($v)&&preg_match('/\A[0-9]{1,4}\z/',$v)?(int)$v:null;
 $rows=[];
 foreach($players as $pl){
  $id=(string)$pl['player_id'];
  $gRun=[];$gDone=[];foreach($works[$id]??[] as $r){if($r['running'])$gRun[]=$game($r);else $gDone[]=$game($r);}
  $dRun=[];$dDone=[];foreach($launches[$id]??[] as $r){if($r['running'])$dRun[]=$demand($r);else $dDone[]=$demand($r);}
  // Last finished: the latest end of both sources (each list is latest first; merge sorts by end).
  $done=$merge(array_slice($gDone,0,1),array_slice($dDone,0,1));$last=$done?end($done):null;
  $st=$stats[$id]??null;$data=$st?(json_decode((string)$st['data'],true)?:[]):[];
  $levels=['buildings'=>[],'research'=>[]];
  foreach($levels as $group=>$_)foreach(STATS_GROUPS[$group][1] as $key=>$label)$levels[$group][$key]=$level($data[$group][$key]??null);
  $p0=isset($pending[$id])?$demand($pending[$id]):null;if($p0)unset($p0['match'],$p0['source']);
  $rows[]=[
   'id'=>$id,'name'=>$pl['pseudo'],
   'running'=>$merge($gRun,$dRun),
   'last'=>$last,
   'pending'=>$p0,
   'buildings'=>$levels['buildings'],'research'=>$levels['research'],
   'buildings_at'=>$iso($st['buildings_synced_at']??null),'research_at'=>$iso($st['research_synced_at']??null),
  ];
 }
 $columns=[];
 foreach(['buildings','research'] as $group)foreach(STATS_GROUPS[$group][1] as $key=>$label)$columns[$group][]=['key'=>$key,'label'=>$label,'short'=>DASHBOARD_SHORT[$key]??$label];
 return ['rows'=>$rows,'columns'=>$columns,'stale_days'=>DASHBOARD_STALE_DAYS,'now'=>gmdate(DATE_ATOM)];
}
