<?php
declare(strict_types=1);
/** Diplomacy and ban changes between consecutive Fourmizzz exports, for the Discord watch channel. */

/** One entry per export version with the export id of each type (latest import wins). */
function botWatchVersions(PDO $game,?string $after,int $limit): array {
 $q=$game->prepare("SELECT export_version,max(id) FILTER (WHERE export_type='alliances') AS alliances,max(id) FILTER (WHERE export_type='players') AS players,max(exported_at) AS exported_at
  FROM historique_exports WHERE server='s5' AND export_type IN ('alliances','players') AND (?::text IS NULL OR export_version>?) GROUP BY export_version ORDER BY export_version LIMIT ".($limit+1));
 $q->execute([$after,$after]);return $q->fetchAll(PDO::FETCH_ASSOC);
}

/** Latest export of a type strictly before a version: the baseline of the first diff. */
function botWatchPrevious(PDO $game,string $type,string $version): ?int {
 $q=$game->prepare("SELECT id FROM historique_exports WHERE server='s5' AND export_type=? AND export_version<? ORDER BY export_version DESC,id DESC LIMIT 1");
 $q->execute([$type,$version]);$id=$q->fetchColumn();return $id===false?null:(int)$id;
}

/** Game texts may hold HTML (smileys, entities): keep readable plain text only. */
function botWatchText(mixed $value): string {
 return trim(preg_replace('/\s+/u',' ',html_entity_decode(strip_tags(str_replace(['<br>','<br/>','<br />'],' ',(string)$value)),ENT_QUOTES|ENT_HTML5,'UTF-8'))??'');
}

/** Relations keyed by type and case-insensitive alliance pair; pacts and wars are listed by either side. */
function botWatchRelations(array $alliances): array {
 $out=[];
 foreach($alliances as $a){$tag=(string)$a['tag'];
  $dip=json_decode($a['diplomacy']??'{}',true)?:[];
  foreach(['pacts'=>'pact','wars'=>'war'] as $field=>$type)foreach($dip[$field]??[] as $item){
   $item=is_string($item)?['tag'=>$item]:(is_array($item)?$item:[]);$other=trim((string)($item['tag']??''));if($other===''||strtolower($other)===strtolower($tag))continue;
   $pair=[strtolower($tag),strtolower($other)];sort($pair);$key=$type.':'.implode("\n",$pair);
   $name=botWatchText($item['name']??'');$description=botWatchText($item['description']??'');
   $entry=$out[$key]??['type'=>$type,'pair'=>$pair,'tags'=>[],'name'=>'','description'=>'','by'=>[]];
   $entry['tags'][strtolower($tag)]=$tag;$entry['tags'][strtolower($other)]??=$other;$entry['by'][]=strtolower($tag);
   if($entry['name']===''&&$name!=='')$entry['name']=$name;
   if($entry['description']===''&&$description!=='')$entry['description']=$description;
   $out[$key]=$entry;
  }
 }
 return $out;
}

function botWatchAlliances(PDO $game,int $exportId): array {
 $q=$game->prepare('SELECT tag,name,diplomacy::text AS diplomacy FROM historique_alliances WHERE export_id=? ORDER BY tag');$q->execute([$exportId]);
 $rows=[];foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$rows[$r['tag']]=$r;return $rows;
}

function botWatchDiplomacy(array $before,array $after): array {
 $old=botWatchRelations($before);$new=botWatchRelations($after);$events=[];
 // Tags are array keys, which PHP turns into integers when numeric: always read the row value.
 $present=[];foreach($after as $a)$present[strtolower((string)$a['tag'])]=true;
 $names=[];$real=[];foreach([$before,$after] as $set)foreach($set as $a){$k=strtolower((string)$a['tag']);$names[$k]=botWatchText($a['name']??'');$real[$k]=(string)$a['tag'];}
 // The alliance's own spelling of its tag wins over how another alliance typed it ("uptep").
 $side=function(array $rel,int $i)use($names,$real):array{$k=$rel['pair'][$i];return ['tag'=>$real[$k]??$rel['tags'][$k]??$k,'name'=>$names[$k]??''];};
 foreach($new as $key=>$rel){
  $base=['type'=>$rel['type'],'a'=>$side($rel,0),'b'=>$side($rel,1),'name'=>$rel['name'],'description'=>$rel['description'],'declared_by'=>$rel['type']==='war'&&count(array_unique($rel['by']))===1?($real[$rel['by'][0]]??$rel['tags'][$rel['by'][0]]??null):null];
  if(!isset($old[$key])){$events[]=$base+['action'=>'started'];continue;}
  $was=$old[$key];
  if($was['name']!==$rel['name']||$was['description']!==$rel['description'])$events[]=$base+['action'=>'modified','before_name'=>$was['name'],'before_description'=>$was['description']];
 }
 foreach($old as $key=>$rel)if(!isset($new[$key])){
  $gone=array_values(array_filter($rel['pair'],fn($k)=>!isset($present[$k])));
  $events[]=['type'=>$rel['type'],'action'=>'ended','a'=>$side($rel,0),'b'=>$side($rel,1),'name'=>$rel['name'],'description'=>$rel['description'],'declared_by'=>null,'gone'=>array_map(fn($k)=>$rel['tags'][$k]??$k,$gone)];
 }
 $order=['war'=>0,'pact'=>1];$actions=['started'=>0,'ended'=>1,'modified'=>2];
 usort($events,fn($x,$y)=>[$order[$x['type']],$actions[$x['action']],strtolower($x['a']['tag']),strtolower($x['b']['tag'])]<=>[$order[$y['type']],$actions[$y['action']],strtolower($y['a']['tag']),strtolower($y['b']['tag'])]);
 return $events;
}

/** Ban status changes of players present in both exports; unknown statuses are ignored. */
function botWatchBans(PDO $game,int $before,int $after): array {
 $q=$game->prepare("SELECT n.player_id::text AS player_id,n.pseudo,NULLIF(trim(n.alliance_tag),'') AS alliance_tag,n.is_banned
  FROM historique_players n JOIN historique_players o ON o.export_id=? AND o.player_id=n.player_id
  WHERE n.export_id=? AND n.is_banned IS NOT NULL AND o.is_banned IS NOT NULL AND n.is_banned<>o.is_banned ORDER BY n.is_banned DESC,lower(n.pseudo),n.player_id");
 $q->execute([$before,$after]);
 return array_map(fn($r)=>['action'=>$r['is_banned']?'banned':'unbanned','player_id'=>$r['player_id'],'pseudo'=>$r['pseudo'],'alliance_tag'=>$r['alliance_tag']],$q->fetchAll(PDO::FETCH_ASSOC));
}

/** Discord ids of the current UPTEP members, once each, for the war alert DMs. */
function botWatchMembers(PDO $p,PDO $game): array {
 $ids=$game->query("SELECT player_id::text FROM players WHERE server='s5' AND upper(alliance_tag)='UPTEP' AND is_present=true")->fetchAll(PDO::FETCH_COLUMN);
 if(!$ids)return [];
 $q=$p->prepare("SELECT DISTINCT ON (iddiscord) iddiscord::text AS discord_id,pseudo FROM chaine_members WHERE server='s5' AND iddiscord IS NOT NULL AND player_id IN (".implode(',',array_fill(0,count($ids),'?')).") ORDER BY iddiscord,player_id");
 $q->execute($ids);return $q->fetchAll(PDO::FETCH_ASSOC);
}

/** A new war with UPTEP on either side: the whole alliance is alerted. */
function botWatchUptepWar(array $e): bool {
 return $e['type']==='war'&&$e['action']==='started'&&(strcasecmp($e['a']['tag'],'UPTEP')===0||strcasecmp($e['b']['tag'],'UPTEP')===0);
}

/**
 * Without a cursor, returns the latest complete version as the starting point and no change,
 * so a new channel does not receive the whole history.
 */
function botWatch(PDO $game,array $query,?PDO $p=null): array {
 if(array_diff(array_keys($query),['apres']))throw new DomainException('Paramètre inconnu.',422);
 $after=$query['apres']??null;
 if($after!==null&&(!is_string($after)||!preg_match('/\A[0-9]{12}\z/',$after)))throw new DomainException('Curseur invalide.',422);
 if($after===null){
  $latest=$game->query("SELECT export_version FROM historique_exports WHERE server='s5' AND export_type IN ('alliances','players') GROUP BY export_version HAVING count(DISTINCT export_type)=2 ORDER BY export_version DESC LIMIT 1")->fetchColumn();
  return ['ok'=>true,'apres'=>null,'suite'=>$latest===false?null:$latest,'releves'=>[]];
 }
 $limit=6;$versions=botWatchVersions($game,$after,$limit);$more=count($versions)>$limit;$versions=array_slice($versions,0,$limit);
 $releves=[];$cursor=$after;
 foreach($versions as $i=>$v){
  // A version missing one export type waits for it, unless a newer version already exists.
  $newer=$more||isset($versions[$i+1]);
  if(($v['alliances']===null||$v['players']===null)&&!$newer)break;
  $diplo=[];$bans=[];
  if($v['alliances']!==null&&($prev=botWatchPrevious($game,'alliances',$v['export_version']))!==null)$diplo=botWatchDiplomacy(botWatchAlliances($game,$prev),botWatchAlliances($game,(int)$v['alliances']));
  if($v['players']!==null&&($prev=botWatchPrevious($game,'players',$v['export_version']))!==null)$bans=botWatchBans($game,$prev,(int)$v['players']);
  $at=(new DateTimeImmutable($v['exported_at'],new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s\Z');
  // A war on UPTEP is flagged and carries the members to message; the list is sent only then.
  $alert=false;foreach($diplo as &$e){$e['uptep']=botWatchUptepWar($e);$alert=$alert||$e['uptep'];}unset($e);
  $releves[]=['version'=>$v['export_version'],'exporte_a'=>$at,'diplomatie'=>$diplo,'bans'=>$bans,'membres'=>$alert&&$p?botWatchMembers($p,$game):[]];$cursor=$v['export_version'];
 }
 return ['ok'=>true,'apres'=>$after,'suite'=>$cursor,'releves'=>$releves];
}
