<?php
declare(strict_types=1);
require_once __DIR__.'/stats.php';

/* Constructions and research running in the game, read by UPTEP+ on Construction.php and Laboratoire.php
 * (one line per running work, two with premium: "- Champignonnière 21 se termine dans : …", whose countdown
 * id "batiment_<end timestamp>" carries the exact end). Kept per game player; a running work that is gone
 * from the page before its end was cancelled, a finished one stays for "Dernière terminée". */

const GAME_WORKS_MAX=4;          // per page and group: two with premium, a margin for the rest
const GAME_WORKS_MAX_DAYS=60;    // a running work never ends further than this

/** Lowercase ASCII letters only: "Entrepôt de Matériaux" → "entrepotdemateriaux". */
function gameWorkNormalize(string $name): string {
    $name=Normalizer::normalize($name,Normalizer::FORM_D)?:$name;
    return preg_replace('/[^a-z]/','',mb_strtolower(preg_replace('/\p{Mn}/u','',$name)));
}

/** [group, key] of a building or research name. Strict: the game's own names only (any case, accent or
 * apostrophe). Loose: also the abbreviations and spellings members type in their demands ("VA", "Champi",
 * "Entrepot mat", "Couveuse (auto production)"). Null when not recognised. */
function gameWorkKey(?string $name,bool $strict=true): ?array {
    static $exact=null;
    if($exact===null){
        $exact=[];
        foreach(['buildings','research'] as $group)foreach(STATS_GROUPS[$group][1] as $key=>$label)$exact[gameWorkNormalize($label)]=[$group,$key];
        // The game's own spellings, when they differ from the site labels.
        $exact[gameWorkNormalize('Champignonnière')]=['buildings','champignoniere'];
    }
    $n=gameWorkNormalize((string)$name);
    if(isset($exact[$n]))return $exact[$n];
    if($strict)return null;
    $n=gameWorkNormalize(preg_replace('/\(.*$/s','',(string)$name));   // "(auto production)" and the like
    if(isset($exact[$n]))return $exact[$n];
    $rules=[
        '/\Achampi/'=>['buildings','champignoniere'],
        '/\Aentrepots?.*(mat|bois)/'=>['buildings','entrepot_materiaux'],
        '/\Aentrepots?.*nour/'=>['buildings','entrepot_nourriture'],
        '/\Acouv/'=>['buildings','couveuse'],
        '/\Asola/'=>['buildings','solarium'],
        '/\Alabo/'=>['buildings','laboratoire'],
        '/\Asalledanalyse/'=>['buildings','salle_analyse'],
        '/\Asalledecombat/'=>['buildings','salle_combat'],
        '/\Acaserne/'=>['buildings','caserne'],
        '/\Adome/'=>['buildings','dome'],
        '/\Aloge/'=>['buildings','loge_imperiale'],
        '/\Aetable.*puceron/'=>['buildings','etable_pucerons'],
        '/\Aetable.*cochenille/'=>['buildings','etable_cochenilles'],
        '/\A(tdp|techniquedeponte)/'=>['research','technique_ponte'],
        '/\Abouclier/'=>['research','bouclier'],
        '/\Aarmes?\z/'=>['research','armes'],
        '/\Aarchi/'=>['research','architecture'],
        '/\Acommunication/'=>['research','communication'],
        '/\A(vdc\z|vitessedechasse)/'=>['research','vitesse_chasse'],
        '/\A(va\z|vda\z|vitessedattaque)/'=>['research','vitesse_attaque'],
        '/\Agenetique/'=>['research','genetique'],
        '/\Aacide/'=>['research','acide'],
        '/\Apoison/'=>['research','poison'],
    ];
    foreach($rules as $re=>$found)if(preg_match($re,$n))return $found;
    return null;
}

/** Official label of a key ("Champignonnière"). */
function gameWorkLabel(string $group,string $key): string {
    return STATS_GROUPS[$group][1][$key]??$key;
}

/** Records the works read on the page of $group for $player: the running list replaces the previous one
 * (missing before its end = cancelled); finished works are kept. Called inside the collect transaction. */
function saveGameWorks(PDO $p,int $userId,string $player,string $group,$works,?int $now=null): int {
    if(!in_array($group,['buildings','research'],true))throw new DomainException('Relevé invalide.',422);
    if(!is_array($works)||!array_is_list($works)||count($works)>GAME_WORKS_MAX)throw new DomainException('Travaux en cours invalides.',422);
    $now??=time();$clean=[];
    foreach($works as $w){
        if(!is_array($w)||!is_string($w['name']??null)||mb_strlen($w['name'])>80||!is_int($w['level']??null)||!is_int($w['ends_at']??null))throw new DomainException('Travail en cours invalide.',422);
        $found=gameWorkKey($w['name']);
        if($found===null||$found[0]!==$group)throw new DomainException('Bâtiment ou recherche non reconnu : '.mb_substr($w['name'],0,40).'.',422);
        if($w['level']<1||$w['level']>999)throw new DomainException('Niveau en cours invalide.',422);
        // Ten minutes of tolerance for a work ending while the page was open.
        if($w['ends_at']<$now-600||$w['ends_at']>$now+GAME_WORKS_MAX_DAYS*86400)throw new DomainException('Fin de travail invalide.',422);
        $clean[$found[1].':'.$w['level']]=[$found[1],$w['level'],$w['ends_at']];
    }
    // Cancelled: still running for us, absent from the page.
    $keep=array_keys($clean);
    $q=$p->prepare("SELECT work_key||':'||level FROM game_works WHERE player_id=? AND grp=? AND ends_at>now()");$q->execute([$player,$group]);
    $del=$p->prepare('DELETE FROM game_works WHERE player_id=? AND grp=? AND work_key=? AND level=?');
    foreach($q->fetchAll(PDO::FETCH_COLUMN) as $id)if(!in_array($id,$keep,true)){[$k,$l]=explode(':',$id);$del->execute([$player,$group,$k,(int)$l]);}
    $up=$p->prepare("INSERT INTO game_works(player_id,grp,work_key,level,ends_at,user_id) VALUES (?,?,?,?,to_timestamp(?),?)
        ON CONFLICT(player_id,grp,work_key,level) DO UPDATE SET ends_at=excluded.ends_at,user_id=excluded.user_id,seen_at=now()");
    foreach($clean as [$k,$l,$at])$up->execute([$player,$group,$k,$l,$at,$userId]);
    closeLaunchedDemands($p,$player,$group,array_values($clean));
    return count($clean);
}

/** The running work of $running ([key, level, ends_at]) that fulfils a demand: same building or research, at the
 * demanded level or above (the lowest one). Null when the object is not recognised, has no level or is not running. */
function launchedWork(array $demand,string $group,array $running): ?array {
    $found=gameWorkKey($demand['objet']??null,false);$level=$demand['niveau']===null?null:(int)$demand['niveau'];
    if($found===null||$found[0]!==$group||$level===null)return null;$match=null;
    foreach($running as $w)if($w[0]===$found[1]&&$w[1]>=$level&&($match===null||$w[1]<$match[1]))$match=$w;
    return $match;
}

/** Validated open demands of $player whose work UPTEP+ has just read running in the game: closed, as the requester
 * would, and the launch recorded with the end read in the game when the level is the demanded one. Their stock was
 * spent on it, so they must not come back as "À compléter". Returns the closed ids. */
function closeLaunchedDemands(PDO $p,string $player,string $group,array $running): array {
    if(!$running)return [];
    $q=$p->prepare("SELECT id::text,objet,niveau FROM demandes_convois WHERE serveur='s5' AND iddemandeur=? AND valide AND NOT fini AND NOT annulee AND niveau IS NOT NULL ORDER BY id FOR UPDATE");$q->execute([$player]);
    $close=$p->prepare("UPDATE demandes_convois SET fini=true,fin_manuelle=true,date_fin=now(),discord_cloture=discord_demandeur,pseudo_cloture=pseudo_demandeur||' (lancement relevé par UPTEP+)' WHERE id=?");
    $launch=$p->prepare("UPDATE demandes_convois SET lancement_construction=LEAST(now(),to_timestamp(?)-interval '1 second'),fin_construction=to_timestamp(?),discord_lancement=discord_demandeur,pseudo_lancement=pseudo_demandeur,date_confirmation_lancement=now() WHERE id=? AND lancement_construction IS NULL");
    $closed=[];
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $d){
        $w=launchedWork($d,$group,$running);if($w===null)continue;
        $close->execute([$d['id']]);if($w[1]===(int)$d['niveau'])$launch->execute([$w[2],$w[2],$d['id']]);
        $closed[]=$d['id'];
    }
    return $closed;
}

/** A demand's work: official name when the object is recognised ("VA" → "Vitesse d’attaque"), else as typed.
 * 'match' tells the same work apart from the one read in the game. $r: id, objet, niveau, at. */
function demandWork(array $r): array {
    $found=gameWorkKey($r['objet']??null,false);$level=$r['niveau']===null?null:(int)$r['niveau'];
    return ['label'=>$found?gameWorkLabel(...$found):($r['objet']??'Demande #'.$r['id']),'level'=>$level,'kind'=>$found?($found[0]==='research'?'recherche':'construction'):botConstructionKind($r['objet']??null),
        'at'=>gameWorkDate($r['at']??null),'source'=>'demand','match'=>($found?$found[1]:gameWorkNormalize((string)($r['objet']??''))).':'.$level];
}
function gameWorkDate(?string $at): ?string {return $at===null?null:(new DateTimeImmutable($at))->format(DATE_ATOM);}

/** Game items first; a demand for the same work and level only marks it 'both'. Sorted by end. */
function mergeWorks(array $gameItems,array $demandItems): array {
    $out=[];
    foreach($gameItems as $g)$out[$g['match']]??=$g;
    foreach($demandItems as $d){if(isset($out[$d['match']])){if($out[$d['match']]['source']==='game')$out[$d['match']]['source']='both';}else $out[$d['match']]=$d;}
    $list=array_values($out);usort($list,static fn($a,$b)=>strcmp((string)$a['at'],(string)$b['at']));
    return array_map(static function($i){unset($i['match']);return $i;},$list);
}

/** Works of the given players, per kind: player => kind => ['running'=>items by end, 'last'=>latest finished or null].
 * Two sources: read in the game by UPTEP+ ('game') and confirmed launches of convoy demands ('demand'); the same work
 * at the same level is shown once ('both'). The works of the restricted demands in $hiddenIds are left out. */
function memberWorks(PDO $p,array $players,array $hiddenIds=[]): array {
    $ids=array_values(array_unique(array_map('strval',$players)));if(!$ids)return [];
    $in=implode(',',array_fill(0,count($ids),'?'));$hidden=[];$items=[];$result=[];
    if($hiddenIds){
        $q=$p->prepare('SELECT iddemandeur::text AS player,id::text,objet,niveau FROM demandes_convois WHERE id IN ('.implode(',',array_map('intval',$hiddenIds)).") AND iddemandeur IN ($in)");$q->execute($ids);
        foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$hidden[$r['player']][demandWork($r)['match']]=true;
    }
    $add=static function(string $player,bool $running,array $item)use(&$items,$hidden):void{
        if(!isset($hidden[$player][$item['match']]))$items[$player][$item['kind']][$item['source']][$running?'running':'done'][]=$item;
    };
    // Both lists are latest first.
    $q=$p->prepare("SELECT iddemandeur::text AS player,id::text,objet,niveau,fin_construction AS at,fin_construction>now() AS running FROM demandes_convois WHERE serveur='s5' AND NOT annulee AND lancement_construction IS NOT NULL AND iddemandeur IN ($in) ORDER BY fin_construction DESC,id DESC");$q->execute($ids);
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$add($r['player'],(bool)$r['running'],demandWork($r));
    $q=$p->prepare("SELECT player_id::text AS player,grp,work_key,level,ends_at AS at,ends_at>now() AS running FROM game_works WHERE player_id IN ($in) ORDER BY ends_at DESC");$q->execute($ids);
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$add($r['player'],(bool)$r['running'],['label'=>gameWorkLabel($r['grp'],$r['work_key']),'level'=>(int)$r['level'],'kind'=>$r['grp']==='research'?'recherche':'construction','at'=>gameWorkDate($r['at']),'source'=>'game','match'=>$r['work_key'].':'.(int)$r['level']]);
    foreach($ids as $id)foreach(['construction','recherche'] as $kind){
        $of=static fn(string $source,string $state):array=>$items[$id][$kind][$source][$state]??[];
        $done=mergeWorks(array_slice($of('game','done'),0,1),array_slice($of('demand','done'),0,1));
        $result[$id][$kind]=['running'=>mergeWorks($of('game','running'),$of('demand','running')),'last'=>$done?end($done):null];
    }
    return $result;
}
