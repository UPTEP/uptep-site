<?php
declare(strict_types=1);
// Standalone: php tests/movement-privacy.php (no database). Rounding, visibility and troop rules.
require dirname(__DIR__).'/app/movement-privacy.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"ÉCHEC : $message\n");exit(1);}}
$paris=new DateTimeZone('Europe/Paris');
$ts=static fn(string $local)=>(new DateTimeImmutable($local,$paris))->getTimestamp();
$hm=static fn(int $at)=>(new DateTimeImmutable('@'.$at))->setTimezone($paris)->format('d/m H:i');

// Hardware's examples, with the 30-minute step in use and the 5-minute margin.
check(MOVES_ROUND_MINUTES===30&&MOVES_ROUND_MARGIN===5,'réglages par défaut');
check($hm(movesRoundUp($ts('2026-11-26 10:12')))==='26/11 10:30','10:12 → 10:30');
check($hm(movesRoundUp($ts('2026-11-26 10:58')))==='26/11 11:30','10:58 → 11:30 (11:00 à moins de 5 min)');
check($hm(movesRoundUp($ts('2026-11-26 10:25')))==='26/11 10:30','10:25 → 10:30 (pile 5 min avant)');
check($hm(movesRoundUp($ts('2026-11-26 10:25:01')))==='26/11 11:00','10:25:01 → 11:00 (moins de 5 min)');
check($hm(movesRoundUp($ts('2026-11-26 10:30')))==='26/11 11:00','pile sur le pas → pas suivant');
check($hm(movesRoundUp($ts('2026-11-26 23:50')))==='27/11 00:00','passage de minuit');check($hm(movesRoundUp($ts('2026-11-26 23:57')))==='27/11 00:30','minuit à moins de 5 min');
// Summer time: steps stay on Paris half-hours.
check($hm(movesRoundUp($ts('2026-07-14 08:41')))==='14/07 09:00','heure d’été');
// Always later than the real arrival, never more than one step and the margin.
for($i=0;$i<2000;$i++){$at=$ts('2026-11-26 00:00')+$i*53;$up=movesRoundUp($at);check($up>=$at+MOVES_ROUND_MARGIN*60&&$up<=$at+MOVES_ROUND_MINUTES*60+MOVES_ROUND_MARGIN*60&&$up%(MOVES_ROUND_MINUTES*60)===0,'borne de l’arrondi');}

// Visibility: chef and concerned players exact, near levels rounded, others hidden, arrived exact for all.
$now=$ts('2026-11-26 09:00');$later=$ts('2026-11-26 10:12');
$member=['id'=>'10','chef'=>false,'near'=>['20'=>true]];
check(movesPrecision(['id'=>'99','chef'=>true,'near'=>[]],$later,['30'],$now)==='exact','chef');
check(movesPrecision($member,$later,['10'],$now)==='exact','chasseur lui-même');
check(movesPrecision($member,$later,['20'],$now)==='approx','rang proche');
check(movesPrecision($member,$later,['30'],$now)==='hidden','hors des rangs proches');
check(movesPrecision($member,$now-60,['30'],$now)==='exact','déjà arrivée');
check(movesPrecision(['id'=>null,'chef'=>false,'near'=>[]],$later,['30'],$now)==='hidden','sans joueur');
check(movesPrecision($member,$later,['10'],$now,['30'])==='exact','attaquant du flood');
check(movesPrecision($member,$later,['30'],$now,['10'])==='approx','cible du flood : arrondie');
check(movesPrecision(['id'=>'10','chef'=>true,'near'=>[]],$later,['30'],$now,['10'])==='exact','cible chef : exacte');
check(movesPrecision($member,$later,['30'],$now,['20'])==='approx','cible dans les rangs proches');
check(movesPrecision($member,$later,['30',null],$now)==='hidden','cible inconnue');
check(movesArrival($member,$later,['20'],$now)===['approx',$ts('2026-11-26 10:30')],'heure arrondie transmise');
check(movesArrival($member,$later,['30'],$now)===['hidden',null],'heure masquée non transmise');

// Troops: detail for the sender and the chefs, total for the others.
$troops='13 294 Jeunes Soldates, 332 Soldates, 10 022 Artilleuses, 28 Artilleuses d’Élites, 12 Soldates d’Élites.';
check(movesTroopText($member,$troops,'10')===$troops,'détail pour l’attaquant');
check(movesTroopText(['id'=>'1','chef'=>true,'near'=>[]],$troops,'10')===$troops,'détail pour un chef');
check(movesTroopText($member,$troops,'20')==='23 688 unités au total','total pour les autres');
check(movesTroopTotal("1 032 Jeunes Soldates Naines, 485 Soldates Naines, 29 Naines d’Elites.\nArrivée demain à 05h26")==='1 546','ligne d’arrivée ignorée');
check(movesTroopText($member,'texte illisible','20')==='Renseignées (détail réservé)','texte illisible : pas de détail');
check(movesTroopText($member,null,'20')==='Non renseignées','troupes absentes');
echo "movement-privacy : OK\n";
