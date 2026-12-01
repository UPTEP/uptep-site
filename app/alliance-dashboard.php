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
 * works come from memberWorks(); the latest finished work and the oldest demand are given per kind. */
function allianceDashboardData(PDO $p,array $players): array {
 $ids=array_map(static fn($pl)=>(string)$pl['player_id'],$players);
 $works=memberWorks($p,$ids);$pending=[];$stats=[];
 if($ids){
  $in=implode(',',array_fill(0,count($ids),'?'));
  // Demands waiting for validation, oldest first: the first of each kind is kept.
  $q=$p->prepare("SELECT iddemandeur::text AS player,id::text,objet,niveau,date_demande AS at FROM demandes_convois WHERE serveur='s5' AND NOT valide AND NOT fini AND NOT annulee AND iddemandeur IN ($in) ORDER BY date_demande,id");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){$item=demandWork($r);unset($item['match'],$item['source']);$pending[$r['player']][$item['kind']]??=$item;}
  // Levels recorded by UPTEP+, latest synchronised active account per member.
  $q=$p->prepare("SELECT DISTINCT ON (u.game_player_id) u.game_player_id::text AS player,s.data,s.buildings_synced_at,s.research_synced_at FROM user_stats s JOIN users u ON u.id=s.user_id WHERE u.status='active' AND u.game_player_id IN ($in) ORDER BY u.game_player_id,s.updated_at DESC");
  $q->execute($ids);
  foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$stats[$r['player']]=$r;
 }
 $level=static fn($v):?int=>is_string($v)&&preg_match('/\A[0-9]{1,4}\z/',$v)?(int)$v:null;
 $rows=[];
 foreach($players as $pl){
  $id=(string)$pl['player_id'];
  $w=$works[$id]??[];$running=array_merge($w['construction']['running']??[],$w['recherche']['running']??[]);usort($running,static fn($a,$b)=>strcmp((string)$a['at'],(string)$b['at']));
  $st=$stats[$id]??null;$data=$st?(json_decode((string)$st['data'],true)?:[]):[];
  $levels=['buildings'=>[],'research'=>[]];
  foreach($levels as $group=>$_)foreach(STATS_GROUPS[$group][1] as $key=>$label)$levels[$group][$key]=$level($data[$group][$key]??null);
  $rows[]=[
   'id'=>$id,'name'=>$pl['pseudo'],
   'running'=>$running,
   'last'=>['construction'=>$w['construction']['last']??null,'recherche'=>$w['recherche']['last']??null],
   'pending'=>['construction'=>$pending[$id]['construction']??null,'recherche'=>$pending[$id]['recherche']??null],
   'buildings'=>$levels['buildings'],'research'=>$levels['research'],
   'buildings_at'=>gameWorkDate($st['buildings_synced_at']??null),'research_at'=>gameWorkDate($st['research_synced_at']??null),
  ];
 }
 $columns=[];
 foreach(['buildings','research'] as $group)foreach(STATS_GROUPS[$group][1] as $key=>$label)$columns[$group][]=['key'=>$key,'label'=>$label,'short'=>DASHBOARD_SHORT[$key]??$label];
 return ['rows'=>$rows,'columns'=>$columns,'stale_days'=>DASHBOARD_STALE_DAYS,'now'=>gmdate(DATE_ATOM)];
}
