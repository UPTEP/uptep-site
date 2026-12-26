<?php
declare(strict_types=1);
require_once __DIR__.'/bot-convoys.php';
require_once __DIR__.'/bot-deliveries.php';
require_once __DIR__.'/bot-reports.php';
require_once __DIR__.'/script-convoys.php';
function convoyIdentity(array $u): array {
    $q=db()->prepare('SELECT discord_login_id::text FROM users WHERE id=?');$q->execute([$u['id']]);$discord=$q->fetchColumn();
    if(!$discord)throw new DomainException('Ton compte doit être associé à ton ID Discord par un administrateur pour utiliser les demandes et convois.',403);
    $member=botMember(db(),db(true),$discord)['membre'];
    if(isset($u['_preview']) && $u['role']!=='admin')$member['is_chaine']=(bool)$u['is_chaine'] && $member['is_chaine'];
    $member['suspend']=in_array($discord,botConfiguredAdmins(),true) && (!isset($u['_preview']) || $u['role']==='admin');
    $member['reports']=botSiteReportRights($u) || $member['suspend'];
    return $member;
}
function convoyQuantity(string $raw): string {
    $raw=strtolower(preg_replace('/[\s\x{00a0}\x{202f}]+/u','',trim($raw)));
    if(!preg_match('/\A(\d+)(?:[.,](\d+))?([kmg]?)\z/',$raw,$m))throw new DomainException('Quantité invalide : utilise un entier ou 1,5k / 2m / 3g.',422);
    $power=[''=>0,'k'=>3,'m'=>6,'g'=>9][$m[3]??''];$fraction=$m[2]??'';
    if(strlen($fraction)>$power && trim(substr($fraction,$power),'0')!=='')throw new DomainException('Les ressources doivent être des quantités entières.',422);
    $value=ltrim($m[1].str_pad(substr($fraction,0,$power),$power,'0'),'0');
    return botNumber($value===''?'0':$value);
}
function convoyDuration(string $raw): int {
    $raw=preg_replace('/\s+/u','',strtolower(trim($raw)));
    if(!preg_match('/\A(?:(\d+)j)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?\z/',$raw,$m)||$raw==='')throw new DomainException('Durée attendue : par exemple 2h30m ou 45m.',422);
    $seconds=0;foreach([1=>86400,2=>3600,3=>60,4=>1] as $i=>$factor)$seconds+=(float)($m[$i]??0)*$factor;
    if($seconds>366*86400)throw new DomainException('La durée est limitée à 366 jours.',422);
    return (int)$seconds;
}
function convoyPrepare(array $m): array {
    $action=post('operation');
    if(!in_array($action,['demande','modification','ajustement','validation','suspension','annulation','terminaison','convoi','annulation_convoi','lancement'],true))throw new DomainException('Action inconnue.',422);
    $id=$action==='demande'?null:botNumber(post('id'),true);
    if($id!==null&&$action!=='annulation_convoi'&&in_array($id,botHiddenDemandIds(db(),$m['player_id']),true))throw new DomainException('Demande introuvable.',404);
    $body=['commande_id'=>'web:'.bin2hex(random_bytes(24)),'discord_id'=>$m['discord_id']];
    if(in_array($action,['demande','modification','convoi'],true)){
        $body['nbpomme']=convoyQuantity(post('pommes'));$body['nbmateriaux']=convoyQuantity(post('materiaux'));
    }
    if(in_array($action,['demande','modification'],true)){
        $body['objet']=trim(post('objet'));$body['niveau']=post('niveau');$body['date_souhaitee']=post('date_souhaitee')?:null;$body['heure_souhaitee']=post('heure_souhaitee')?:null;
    }
    if(in_array($action,['demande','modification','ajustement'],true))$body['auto_production']=post('auto_production')==='1';
    if(in_array($action,['validation','modification','ajustement'],true))$body['version_attendue']=post('version');
    if($action==='ajustement'){
        $body+=['nbpomme_restant'=>convoyQuantity(post('pommes')),'nbmateriaux_restant'=>convoyQuantity(post('materiaux')),'nbpomme_attendu'=>post('pommes_attendu'),'nbmateriaux_attendu'=>post('materiaux_attendu')];
    }
    if($action==='convoi'){
        $now=new DateTimeImmutable('now',new DateTimeZone('UTC'));$duration=post('duree');
        if(post('rapport')!==''){
            $d=botDemand(db(),$id);$report=preg_replace('/\s+/u',' ',str_replace('**','',trim(post('rapport'))));
            if(!preg_match('/\A(?:-\s*)?Vous allez livrer (\d[\d ]*)(?: nourritures?)? et (\d[\d ]*)(?: mat[eé]riaux?)? [àa] (.+?) dans ((?:\d+\s*[jHhms]\s*)+)(?:[·•]\s*arriv[ée]e\s+[^-·•]*)?(?:\s*-\s*Retour le [^-]+)?(?:\s*-\s*Annuler)?(?:\s*-)?\s*\z/u',$report,$match))throw new DomainException('Rapport de convoi non reconnu. Colle la ligne « Vous allez livrer… ».',422);
            if(mb_strtolower(trim($match[3]))!==mb_strtolower($d['pseudo_demandeur']))throw new DomainException('Le destinataire du rapport ne correspond pas à cette demande.',422);
            $body['nbpomme']=convoyQuantity($match[1]);$body['nbmateriaux']=convoyQuantity($match[2]);$duration=$match[4];
        }
        $body['date_convoi']=$now->format('c');$body['date_arrivee']=$now->modify('+'.convoyDuration($duration).' seconds')->format('c');
    }
    if($action==='lancement'){
        // Paris wall-clock inputs. The end comes from the remaining time shown in the game, else from a date.
        $now=new DateTimeImmutable('now',new DateTimeZone('Europe/Paris'));
        $launch=post('lance_le')!==''?convoyLocalTime(post('lance_le')):$now;
        if(post('reste')!=='')$end=$now->modify('+'.convoyDuration(post('reste')).' seconds');
        elseif(post('fin_le')!=='')$end=convoyLocalTime(post('fin_le'));
        else throw new DomainException('Indique le temps restant affiché dans le jeu, ou la date de fin.',422);
        $body['date_lancement']=$launch->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
        $body['date_fin_construction']=$end->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
    }
    $excess=$action==='convoi'?botConvoyOverage(botDemand(db(),$id),$body['nbpomme'],$body['nbmateriaux']):null;
    return ['overage'=>$excess,'action'=>$action,'id'=>$id,'body'=>$body,'auto_warning'=>$action==='convoi'&&(bool)botDemand(db(),$id)['auto_production'],'expires'=>time()+3600];
}
/** Admins restrict a demand to listed players (pseudos separated by commas); an empty list makes it public.
 * Returns whether the admin can still see it. The requester always sees their demand. */
function convoySetVisibility(array $u,array $m,string $id,string $raw): bool {
    if(($u['role']??'')!=='admin')throw new DomainException('Seuls les administrateurs règlent la visibilité d’une demande.',403);
    if(in_array($id,botHiddenDemandIds(db(),$m['player_id']),true))throw new DomainException('Demande introuvable.',404);
    $names=array_values(array_unique(array_filter(array_map('trim',preg_split('/[,;\n]+/',$raw)),'strlen')));
    if(count($names)>50)throw new DomainException('50 joueurs au plus.',422);
    $players=[];$unknown=[];$q=db()->prepare("SELECT player_id::text,pseudo FROM chaine_members WHERE server='s5' AND lower(pseudo)=lower(?)");
    foreach($names as $name){$q->execute([$name]);$r=$q->fetch(PDO::FETCH_ASSOC);if($r)$players[$r['player_id']]=$r['pseudo'];else $unknown[]=$name;}
    if($unknown)throw new DomainException('Joueur(s) inconnu(s) dans l’alliance : '.implode(', ',$unknown).'.',422);
    $p=db();$p->beginTransaction();
    try{
        $q=$p->prepare('SELECT iddemandeur::text FROM demandes_convois WHERE id=? FOR UPDATE');$q->execute([$id]);$owner=$q->fetchColumn();
        if($owner===false)throw new DomainException('Demande introuvable.',404);
        $p->prepare('DELETE FROM demandes_visibilite WHERE iddemande=?')->execute([$id]);
        $q=$p->prepare('INSERT INTO demandes_visibilite(iddemande,player_id,pseudo) VALUES(?,?,?)');foreach($players as $player=>$pseudo)$q->execute([$id,$player,$pseudo]);
        $p->commit();
    }catch(Throwable $e){if($p->inTransaction())$p->rollBack();throw $e;}
    return !$players||$owner===$m['player_id']||isset($players[$m['player_id']]);
}
function convoyEvent(PDO $p,string $kind,array $payload): void {
    $q=$p->prepare('INSERT INTO convoy_web_events(kind,payload) VALUES(?,?::jsonb)');$q->execute([$kind,json_encode($payload,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE)]);
}
/** A datetime-local input (AAAA-MM-JJTHH:MM), read in Paris time. */
function convoyLocalTime(string $raw): DateTimeImmutable {
    $date=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i',$raw,new DateTimeZone('Europe/Paris'));
    if(!$date||$date->format('Y-m-d\TH:i')!==$raw)throw new DomainException('Date et heure invalides : utilise le sélecteur.',422);
    return $date;
}
function convoyDate(?string $raw): string {
    return $raw?(new DateTimeImmutable($raw))->setTimezone(new DateTimeZone('Europe/Paris'))->format('d/m/Y H:i'):'—';
}
function convoyAmount(mixed $n): string {return preg_replace('/(?<=\d)(?=(?:\d{3})+$)/u',' ',(string)$n);}

function convoyAutoBadge(array $d): void {if($d['auto_production']??false)echo '<span class="convoy-auto-badge">Auto production</span>';}

/** Harvest per 30-minute cycle, colonies included: same arithmetic as convoyColonyCapacity() in the userscript. */
function convoyCapacity(?array $c): ?int {
    if($c===null)return null;$transfer=static fn(array $t):int=>intdiv((int)$t['terrain']*$t['percent'],100);
    return (int)$c['own']-($c['loss']?$transfer($c['loss']):0)+array_sum(array_map($transfer,$c['gains']));
}
/** Time for the requester to produce the missing amount; cycles end at :00 and :30, like in the userscript. */
function convoySelfProduction(int $missing,?int $capacity,int $now): ?array {
    if($missing<=0||!$capacity||$capacity<0)return null;
    $cycles=intdiv($missing+$capacity-1,$capacity);$finish=(intdiv($now,1800)+$cycles)*1800;
    return ['cycles'=>$cycles,'finish'=>$finish,'seconds'=>$finish-$now];
}
/** Adds to each validated open demand what the game script shows: 'manquant' (null when the stock is not known),
 * 'couverte' and 'auto_prod'. The requester's stock itself is never returned. Never at the expense of the page. */
function convoyWithMissing(array $rows,string $viewer): array {
    foreach($rows as &$d)$d+=['manquant'=>null,'couverte'=>false,'auto_prod'=>null];unset($d);
    if(!array_filter($rows,static fn($d)=>($d['valide']??true)&&!($d['fini']??false)&&!($d['annulee']??false)))return $rows;
    try{
        $p=db();$game=db(true);$now=new DateTimeImmutable();
        $covers=scriptConvoyCovers($p,$viewer,scriptConvoyStocks($p,$game,$viewer,$now));
        $levels=scriptConvoyCurrentColonyLevels($p);$players=[];
        foreach($game->query("SELECT player_id::text,field::text,master_player_id::text,alliance_tag FROM players WHERE server='s5' AND is_present AND upper(alliance_tag)='UPTEP'")->fetchAll(PDO::FETCH_ASSOC) as $r)$players[$r['player_id']]=$r;
        foreach($rows as &$d){
            $m=scriptConvoyMissing($covers[$d['id']]??null);if($m===null)continue;
            $d['manquant']=$m;$d['couverte']=$m['apples']==='0'&&$m['wood']==='0';
            $d['auto_prod']=convoySelfProduction((int)$m['apples']+(int)$m['wood'],convoyCapacity(scriptConvoyColonyCapacity((string)$d['iddemandeur'],$players,$levels)),$now->getTimestamp());
        }unset($d);
    }catch(Throwable $e){error_log('UPTEP web convoy missing: '.$e->getMessage());}
    return $rows;
}
/** To complete first, then covered, then awaiting validation; the original order is kept within each group. */
function convoySort(array $demands): array {
    $rank=static fn(array $d):int=>!$d['valide']?2:($d['couverte']?1:0);
    usort($demands,static fn($a,$b)=>$rank($a)<=>$rank($b));return $demands;
}
