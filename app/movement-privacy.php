<?php
declare(strict_types=1);
require_once __DIR__.'/movements.php';
require_once __DIR__.'/resource-activity.php';

/* Who sees when a hunt or a flood arrives, and which troops a flood carries.
 * An arrival still to come is shown:
 *  - exactly to the player who launched it (the hunter, a flood's sender) and to the chefs;
 *  - rounded up (MOVES_ROUND_MINUTES, see movesRoundUp) to a flood's target, and to the members who have
 *    a concerned player among their first MOVES_VISIBLE_LEVELS chain levels below them ("Mes cibles");
 *  - without any time to everyone else (Greniers and high Passeurs, players outside the chain).
 * Once arrived, the time is shown to all. A flood's troop detail is shown to its sender and to the chefs;
 * everyone else gets the total number of units. Every rule is applied on the server: a browser,
 * the in-game page or the bot never receives what its viewer may not see. */

const MOVES_ROUND_MINUTES=30;   // rounding step: 10, 30 or 60 minutes
const MOVES_ROUND_MARGIN=5;     // an arrival less than this many minutes before the step goes to the next one
const MOVES_VISIBLE_LEVELS=3;   // chain levels below the viewer that see a rounded time

/** Arrival rounded up to the next step; one step further when the real one is within the margin of it.
 * Steps divide an hour, so UTC and Paris boundaries are the same. */
function movesRoundUp(int $at): int {
    $step=MOVES_ROUND_MINUTES*60;
    $up=intdiv($at+$step-1,$step)*$step;
    if($up-$at<MOVES_ROUND_MARGIN*60)$up+=$step;
    return $up;
}

/** The viewer's rights: game player id, chef, and the players of his first levels below (chain order). */
function movesViewer(?string $player): array {
    if($player===null||!preg_match('/\A[1-9][0-9]{0,17}\z/',$player))return ['id'=>null,'chef'=>false,'near'=>[]];
    $near=[];$targets=movementsTargets($player);
    foreach($targets['targets']??[] as $t)if($t['level']<=MOVES_VISIBLE_LEVELS)$near[(string)$t['id']]=true;
    return ['id'=>$player,'chef'=>movesChef($player),'near'=>$near];
}
/** Is this game player an active chef's account? */
function movesChef(?string $player): bool {
    if($player===null||!preg_match('/\A[1-9][0-9]{0,17}\z/',$player))return false;
    $q=db()->prepare("SELECT EXISTS(SELECT 1 FROM users WHERE game_player_id=? AND status='active' AND is_chef)");$q->execute([$player]);
    return (bool)$q->fetchColumn();
}

/** 'exact', 'approx' or 'hidden': how the viewer sees an arrival launched by $players (exact for them)
 * and also concerning $rounded (a flood's target: rounded for it). */
function movesPrecision(array $viewer,int $at,array $players,?int $now=null,array $rounded=[]): string {
    if($viewer['chef']||$at<=($now??time()))return 'exact';
    $clean=static fn(array $list)=>array_map('strval',array_values(array_filter($list,static fn($p)=>$p!==null&&$p!=='')));
    $players=$clean($players);$rounded=$clean($rounded);
    if($viewer['id']!==null&&in_array($viewer['id'],$players,true))return 'exact';
    if($viewer['id']!==null&&in_array($viewer['id'],$rounded,true))return 'approx';
    foreach([...$players,...$rounded] as $p)if(isset($viewer['near'][$p]))return 'approx';
    return 'hidden';
}

/** Arrival as the viewer may see it: [precision, timestamp or null]. */
function movesArrival(array $viewer,int $at,array $players,?int $now=null,array $rounded=[]): array {
    $precision=movesPrecision($viewer,$at,$players,$now,$rounded);
    return [$precision,$precision==='exact'?$at:($precision==='approx'?movesRoundUp($at):null)];
}

/** May the viewer read a flood's troop detail? Its sender and the chefs only. */
function movesTroopDetail(array $viewer,?string $sender): bool {
    return $viewer['chef']||($viewer['id']!==null&&$viewer['id']===(string)$sender);
}
/** Total units of a declared troops text, formatted ("23 688"), or null when unknown or unreadable. */
function movesTroopTotal(?string $troops): ?string {
    $total=resourceTroops($troops);
    return $total===null?null:movementsFormat((int)$total);
}
/** Troops as the viewer may read them. */
function movesTroopText(array $viewer,?string $troops,?string $sender): string {
    $text=trim((string)$troops);
    if($text==='')return 'Non renseignées';
    if(movesTroopDetail($viewer,$sender))return mb_strimwidth($text,0,160,'…');
    $total=movesTroopTotal($text);
    return $total===null?'Renseignées (détail réservé)':$total.' unités au total';
}

/** Short explanation of the rounding, for notes and tooltips. */
function movesRoundLabel(): string {
    return MOVES_ROUND_MINUTES===60?'à l’heure supérieure':'aux '.MOVES_ROUND_MINUTES.' minutes supérieures';
}
