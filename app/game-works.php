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
    return count($clean);
}
