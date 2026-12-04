<?php
declare(strict_types=1);
require_once __DIR__.'/member-report.php';
require_once __DIR__.'/resource-balance.php';
require_once __DIR__.'/script-convoy-projection.php';

/* Stock of the requesters of the demands in progress and convoys on their way to them, shown to the chefs on the
 * game's convoy page. The stock is the last UPTEP+ reading of the member's own resources; materials are then
 * estimated as of now like on the site (resource-balance.php: cycles and colonies, convoys sent and received since),
 * apples only with the convoys since (mushroom farm and consumption are not known). A reading older than
 * RESOURCE_STOCK_MAX_AGE is returned without an estimate, an undated one (typed on the site) is left out.
 * received_by details, per visible demand, the convoys received since the reading: a demand is only credited with its
 * own (scriptConvoyCoverage). Every member gets what is missing on each demand, to limit what they send; the stocks
 * stay with the chefs. */
/** What a demand is covered by: the estimated stock plus its own convoys on their way. Convoys declared for another
 * demand of the member (a relay, another work) are taken out, whether on their way or received since the reading; what
 * the member sent since is assumed to come from these first. Missing is never more than the declared remainder, which
 * may have been adjusted down. Null without an estimated stock, and on a relay. */
function scriptConvoyCoverage(array $demand,?array $player):?array{
    $e=$player['estimate']??null;if(!$e||scriptConvoyRelay($demand['objet']))return null;
    $out=[];$own=array_filter($player['incoming'],static fn($c)=>$c['demand_id']===(string)$demand['id']);
    foreach(['apples'=>'nbpomme','wood'=>'nbmateriaux'] as $key=>$column){
        $asked=(int)$demand[$column.'_original'];$left=(int)$demand[$column.'_restant'];$stock=(int)$e[$key];$received=(int)$e['received'][$key]-(int)($e['received_by'][$demand['id']][$key]??0);
        $others=min($stock,max(0,$received-(int)$e['sent'][$key]));$route=array_sum(array_map('intval',array_column($own,$key)));
        $have=$stock-$others+$route;$elsewhere=array_sum(array_map('intval',array_column($player['incoming'],$key)))-$route;
        $out[$key]=['asked'=>(string)$asked,'have'=>(string)$have,'missing'=>(string)max(0,min($asked-$have,$left)),'others'=>(string)($others+$elsewhere)];
    }
    return $out;
}
/** The same coverage without the estimated production: the reading, the convoys declared since and those on their way.
 * Facts only, so such a cover is kept (scriptConvoyCovers) when the stock is spent afterwards. */
function scriptConvoyFirmCoverage(array $demand,?array $player):?array{
    $e=$player['estimate']??null;if(!$e)return null;
    $e['wood']=(string)max(0,(int)$e['wood']-max(0,(int)($e['production']??0)));
    return scriptConvoyCoverage($demand,['estimate'=>$e]+$player);
}
/** A locked demand: nothing missing, whatever the stock shows now. 'held' is when it was locked. */
function scriptConvoyHeld(array $d,?array $cover,string $since):array{
    $cover??=['apples'=>['asked'=>$d['nbpomme_original'],'have'=>'0','others'=>'0'],'wood'=>['asked'=>$d['nbmateriaux_original'],'have'=>'0','others'=>'0']];
    foreach(['apples','wood'] as $key)$cover[$key]['missing']='0';
    return $cover+['held'=>(new DateTimeImmutable($since))->format(DATE_ATOM)];
}
/** Coverage of every validated open demand the viewer can see, by demand id (null: unknown). A demand covered by the
 * facts is locked for good (demandes_verrous): when the requester launches the work, the reading that follows shows the
 * stock spent and the demand must not come back as "À compléter". A cover that needed the estimated production
 * still follows each new reading. */
function scriptConvoyCovers(PDO $p,string $viewer,array $players): array {
    $out=[];$lock=null;
    // The stock is counted whole for each demand of a requester: a lock is only taken on a requester's only demand in
    // progress (relays aside), and it no longer holds once another one is validated. It also stops holding when the
    // demand is reopened: remainder above the locked one, new validation, convoy of the demand cancelled.
    $other="FROM demandes_convois o WHERE o.iddemandeur=d.iddemandeur AND o.id<>d.id AND o.serveur='s5' AND o.valide AND NOT o.annulee AND o.objet !~* '^\\s*relais\\M'";
    $rows=$p->query("SELECT d.id::text,d.iddemandeur::text,d.objet,d.nbpomme_original::text,d.nbmateriaux_original::text,d.nbpomme_restant::text,d.nbmateriaux_restant::text,
        EXISTS(SELECT 1 $other AND NOT o.fini) AS autres,
        CASE WHEN v.depuis>=d.date_validation AND d.nbpomme_restant<=v.pommes_restant AND d.nbmateriaux_restant<=v.materiaux_restant
          AND NOT EXISTS(SELECT 1 FROM convois_effectues c WHERE c.iddemande=d.id AND c.annule AND c.date_annulation>=v.depuis)
          AND NOT EXISTS(SELECT 1 $other AND o.date_validation>=v.depuis) THEN v.depuis END AS verrou
        FROM demandes_convois d LEFT JOIN demandes_verrous v ON v.iddemande=d.id WHERE d.serveur='s5' AND d.valide AND NOT d.fini AND NOT d.annulee".botHiddenSql($p,$viewer,'d.id'))->fetchAll(PDO::FETCH_ASSOC);
    foreach($rows as $d){
        $player=$players[$d['iddemandeur']]??null;$cover=scriptConvoyCoverage($d,$player);
        if($d['verrou']!==null){$out[$d['id']]=scriptConvoyHeld($d,$cover,(string)$d['verrou']);continue;}
        $firm=scriptConvoyMissing(scriptConvoyFirmCoverage($d,$player));
        if(!$d['autres']&&$firm===['apples'=>'0','wood'=>'0']){
            $lock??=$p->prepare('INSERT INTO demandes_verrous(iddemande,depuis,pommes_restant,materiaux_restant) VALUES(?,now(),?,?) ON CONFLICT(iddemande) DO UPDATE SET depuis=excluded.depuis,pommes_restant=excluded.pommes_restant,materiaux_restant=excluded.materiaux_restant RETURNING depuis');
            $lock->execute([$d['id'],$d['nbpomme_restant'],$d['nbmateriaux_restant']]);$out[$d['id']]=scriptConvoyHeld($d,$cover,(string)$lock->fetchColumn());continue;
        }
        $out[$d['id']]=$cover;
    }
    return $out;
}
/** What is missing on a demand, shown to everyone; null when not known. 'held': locked since then. */
function scriptConvoyMissing(?array $cover): ?array {return $cover===null?null:['apples'=>$cover['apples']['missing'],'wood'=>$cover['wood']['missing']]+(isset($cover['held'])?['held'=>$cover['held']]:[]);}
/** Chefs: the stocks, with one demand when its pop-up is opened. */
function scriptConvoyStock(PDO $p,PDO $game,array $actor,array $member,array $body,?DateTimeImmutable $now=null): array {
    // Same right as the member reports, read again in the database on every request.
    if(!memberReportAllowed($p,$actor))throw new DomainException('Le droit chef actif en base est nécessaire.',403);
    if(array_diff(array_keys($body),['action','pseudo','alliance','demand_id']))throw new DomainException('Champ inconnu.',422);
    $now??=new DateTimeImmutable();$viewer=(string)$member['id'];$opened=null;
    // The pop-up of one demand: its current state comes along, in a single call.
    if(isset($body['demand_id'])){
        $id=botNumber($body['demand_id'],true);if(in_array($id,botHiddenDemandIds($p,$viewer),true))throw new DomainException('Demande introuvable.',404);
        $opened=botDemand($p,$id);if($opened['serveur']!=='s5')throw new DomainException('Demande S5 introuvable.',404);
        $q=$p->prepare('SELECT coalesce(sum(nbpomme),0)::text AS nbpomme_envoye,coalesce(sum(nbmateriaux),0)::text AS nbmateriaux_envoye FROM convois_effectues WHERE iddemande=? AND NOT annule');$q->execute([$id]);$opened+=$q->fetch(PDO::FETCH_ASSOC);
    }
    $players=scriptConvoyStocks($p,$game,$viewer,$now);
    return scriptConvoyStockView($p,$viewer,$players,$now)+($opened?['demand'=>$opened,'permissions'=>['is_chaine'=>(bool)$member['is_chaine'],'player_id'=>$viewer]]:[]);
}
/** The chefs' view of the stocks, with the coverage of each demand. */
function scriptConvoyStockView(PDO $p,string $viewer,array $players,DateTimeImmutable $now): array {
    $covers=scriptConvoyCovers($p,$viewer,$players);
    foreach($players as &$player)if($player['estimate'])unset($player['estimate']['received_by']);unset($player);
    return ['players'=>$players,'covers'=>(object)$covers,'now'=>$now->format(DATE_ATOM)];
}
/** Stocks and incoming convoys of the requesters, without any right check: never returned as such to a non-chef. */
function scriptConvoyStocks(PDO $p,PDO $game,string $viewer,DateTimeImmutable $now): array {
    $players=$p->query("SELECT DISTINCT iddemandeur::text FROM demandes_convois WHERE serveur='s5' AND valide AND NOT fini AND NOT annulee".botHiddenSql($p,$viewer,'id'))->fetchAll(PDO::FETCH_COLUMN);
    $out=['players'=>[]];if(!$players)return [];
    $in=implode(',',array_fill(0,count($players),'?'));
    foreach($players as $id)$out['players'][$id]=['reading'=>null,'estimate'=>null,'incoming'=>[]];

    // Readings, for players linked to exactly one active account.
    $q=$p->prepare("SELECT u.game_player_id::text AS player,s.data->'resources'->>'nourriture' AS apples,s.data->'resources'->>'materiaux' AS wood,s.resources_synced_at AS at
        FROM users u JOIN user_stats s ON s.user_id=u.id WHERE u.status='active' AND s.resources_synced_at IS NOT NULL AND u.game_player_id IN ($in)
          AND (SELECT count(*) FROM users other WHERE other.game_player_id=u.game_player_id AND other.status='active')=1");$q->execute($players);
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){
        foreach(['apples','wood'] as $key)if(!is_string($r[$key])||!preg_match('/\A[0-9]{1,18}\z/',$r[$key]))continue 2;
        $out['players'][$r['player']]['reading']=['apples'=>$r['apples'],'wood'=>$r['wood'],'at'=>(new DateTimeImmutable($r['at']))->format(DATE_ATOM)];
    }

    // Estimated materials: the balance is asked for its last minute only, the stock part covers each reading.
    $balance=[];foreach(resourceBalanceData($p,$game,$now->modify('-1 minute'),$now,$now)['rows'] as $row)$balance[$row['id']]=$row;
    // Apples moved by the convoys since the reading: sent at departure, received on arrival.
    $sent=$p->prepare("SELECT coalesce(sum(nbpomme),0)::text FROM convois_effectues c JOIN demandes_convois d ON d.id=c.iddemande WHERE d.serveur='s5' AND NOT c.annule AND c.idenvoyeur=? AND c.date_convoi>?::timestamptz AND c.date_convoi<=?::timestamptz");
    $arrived="FROM convois_effectues c JOIN demandes_convois d ON d.id=c.iddemande WHERE d.serveur='s5' AND NOT c.annule AND d.iddemandeur=? AND coalesce(c.date_arrivee,c.date_convoi)>?::timestamptz AND coalesce(c.date_arrivee,c.date_convoi)<=?::timestamptz";
    $received=$p->prepare("SELECT coalesce(sum(nbpomme),0)::text ".$arrived);
    $receivedBy=$p->prepare("SELECT c.iddemande::text AS demand_id,sum(nbpomme)::text AS apples,sum(nbmateriaux)::text AS wood ".$arrived.botHiddenSql($p,$viewer,'c.iddemande').' GROUP BY c.iddemande');
    $whole=static fn(float $v):string=>number_format(round($v),0,'','');
    foreach($out['players'] as $id=>&$player){
        $row=$balance[$id]??null;$reading=$player['reading'];
        if(!$reading||!$row||$row['stock']===null||!$row['releve']||$row['releve']['at']->format(DATE_ATOM)!==$reading['at'])continue;
        $args=[$id,$reading['at'],$now->format(DATE_ATOM)];
        $sent->execute($args);$applesSent=$sent->fetchColumn();$received->execute($args);$applesReceived=$received->fetchColumn();
        $receivedBy->execute($args);$by=[];foreach($receivedBy->fetchAll(PDO::FETCH_ASSOC) as $r)$by[$r['demand_id']]=['apples'=>$r['apples'],'wood'=>$r['wood']];
        $player['estimate']=['apples'=>(string)max(0,(int)$reading['apples']+(int)$applesReceived-(int)$applesSent),'wood'=>$whole($row['stock']),
            'production'=>$whole($row['stock_production']),'cycles'=>$row['stock_cycles'],
            'received'=>['apples'=>$applesReceived,'wood'=>$whole($row['stock_recu'])],'sent'=>['apples'=>$applesSent,'wood'=>$whole($row['stock_envoye'])],'received_by'=>$by];
    }unset($player);

    // Declared convoys not arrived yet, whatever demand of the player they belong to.
    $q=$p->prepare("SELECT d.iddemandeur::text AS player,c.id::text,c.iddemande::text AS demand_id,d.objet,d.niveau,c.pseudo_envoyeur AS sender,c.nbpomme::text AS apples,c.nbmateriaux::text AS wood,c.date_arrivee AS arrival
        FROM convois_effectues c JOIN demandes_convois d ON d.id=c.iddemande
        WHERE d.serveur='s5' AND NOT c.annule AND c.date_arrivee>?::timestamptz AND d.iddemandeur IN ($in)".botHiddenSql($p,$viewer,'c.iddemande')." ORDER BY c.date_arrivee,c.id");
    $q->execute(array_merge([$now->format(DATE_ATOM)],$players));
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){$player=$r['player'];unset($r['player']);$r['arrival']=(new DateTimeImmutable($r['arrival']))->format(DATE_ATOM);$out['players'][$player]['incoming'][]=$r;}
    return $out['players'];
}
