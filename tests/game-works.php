<?php
declare(strict_types=1);
// Standalone: php tests/game-works.php (no database). Building and research names, game and demands.
require dirname(__DIR__).'/app/game-works.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"ÉCHEC : $message\n");exit(1);}}

// The game's own names (Construction.php and Laboratoire.php), strict.
$game=['Champignonnière'=>'champignoniere','Entrepôt de Nourriture'=>'entrepot_nourriture','Entrepôt de Matériaux'=>'entrepot_materiaux','Couveuse'=>'couveuse',
 'Solarium'=>'solarium','Laboratoire'=>'laboratoire',"Salle d'analyse"=>'salle_analyse','Salle de combat'=>'salle_combat','Caserne'=>'caserne','Dôme'=>'dome',
 'Loge Impériale'=>'loge_imperiale','Etable à pucerons'=>'etable_pucerons','Etable à cochenilles'=>'etable_cochenilles',
 'Technique de ponte'=>'technique_ponte','Bouclier Thoracique'=>'bouclier','Armes'=>'armes','Architecture'=>'architecture','Communication avec les animaux'=>'communication',
 'Vitesse de chasse'=>'vitesse_chasse',"Vitesse d'attaque"=>'vitesse_attaque','Génétique'=>'genetique','Acide'=>'acide','Poison'=>'poison'];
foreach($game as $name=>$key)check((gameWorkKey($name)[1]??null)===$key,"nom du jeu : $name");
check(count(array_filter(array_map('gameWorkKey',array_keys($game)),static fn($f)=>$f[0]==='buildings'))===13,'13 bâtiments');
check(gameWorkKey('Vitesse d’attaque')===['research','vitesse_attaque'],'apostrophe typographique');
check(gameWorkKey('VA')===null&&gameWorkKey('Champi')===null,'strict : pas d’abréviation');
check(gameWorkLabel('buildings','champignoniere')==='Champignonnière','orthographe : Champignonnière');

// What members type in their demands, loose.
$typed=['VA'=>'vitesse_attaque','Va'=>'vitesse_attaque','Champi'=>'champignoniere','Champignonere'=>'champignoniere','Champignons'=>'champignoniere',
 'Entrepôt matériaux'=>'entrepot_materiaux','Entrepot mat'=>'entrepot_materiaux','Entrepôt bois'=>'entrepot_materiaux','Entrepots de materiaux ( auto production )'=>'entrepot_materiaux',
 'Entrepôt de matériel'=>'entrepot_materiaux','Entrepôt d matériaux'=>'entrepot_materiaux','Entrepôt de nourriture'=>'entrepot_nourriture',
 'Labo'=>'laboratoire','Laboratoire (auto production)'=>'laboratoire','sola'=>'solarium','Sola5'=>'solarium','couveuse'=>'couveuse','Couveuse (auto prod)'=>'couveuse',
 "Vitesse d'attaque ( auto prod sur les matériaux )"=>'vitesse_attaque','technique de ponte'=>'technique_ponte'];
foreach($typed as $name=>$key)check((gameWorkKey($name,false)[1]??null)===$key,"demande : $name");
foreach(['Entrepot','Relais Est - Achak','azerty','test de notification','Vache'] as $name)check(gameWorkKey($name,false)===null,"non reconnu : $name");
echo "game-works : OK\n";
