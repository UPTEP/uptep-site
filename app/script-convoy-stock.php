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
/** Coverage of every validated open demand the viewer can see, by demand id (null: unknown). */
function scriptConvoyCovers(PDO $p,string $viewer,array $players): array {
    $out=[];foreach($p->query("SELECT id::text,iddemandeur::text,objet,nbpomme_original::text,nbmateriaux_original::text,nbpomme_restant::text,nbmateriaux_restant::text FROM demandes_convois WHERE serveur='s5' AND valide AND NOT fini AND NOT annulee".botHiddenSql($p,$viewer,'id'))->fetchAll(PDO::FETCH_ASSOC) as $d)$out[$d['id']]=scriptConvoyCoverage($d,$players[$d['iddemandeur']]??null);
    return $out;
}
/** What is missing on a demand, shown to everyone; null when not known. */
function scriptConvoyMissing(?array $cover): ?array {return $cover===null?null:['apples'=>$cover['apples']['missing'],'wood'=>$cover['wood']['missing']];}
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
