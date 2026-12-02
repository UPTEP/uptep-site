<?php
declare(strict_types=1);
// php tests/script-convoy-coverage.php — what a demand is covered by. No database.
require dirname(__DIR__).'/app/script-convoys.php';
function check(bool $ok,string $message):void{if(!$ok)throw new RuntimeException($message);}
$demand=['id'=>'1','objet'=>'Solarium','nbpomme_original'=>'30','nbmateriaux_original'=>'200','nbpomme_restant'=>'30','nbmateriaux_restant'=>'200'];
$base=['apples'=>'10','wood'=>'100','received'=>['apples'=>'0','wood'=>'60'],'sent'=>['apples'=>'0','wood'=>'0'],'received_by'=>['1'=>['apples'=>'0','wood'=>'20']]];
$cover=fn(array $e=[],array $incoming=[],array $d=[])=>scriptConvoyCoverage($d+$demand,['estimate'=>array_replace($base,$e),'incoming'=>$incoming]);
$c=$cover();check($c['wood']===['asked'=>'200','have'=>'60','missing'=>'140','others'=>'40'],'other demands are not counted');check($c['apples']['missing']==='20','apples');
check(scriptConvoyMissing($c)===['apples'=>'20','wood'=>'140'],'missing');
check($cover(['sent'=>['apples'=>'0','wood'=>'25']])['wood']['have']==='85','sent since: taken from the other convoys first');
check($cover(['sent'=>['apples'=>'0','wood'=>'90']])['wood']['have']==='100','never added back');
check($cover(['wood'=>'15'])['wood']['have']==='0','never below zero');
check($cover(['received_by'=>[]])['wood']['have']==='40','nothing received for this demand');
$c=$cover([],[['demand_id'=>'1','apples'=>'0','wood'=>'500'],['demand_id'=>'2','apples'=>'0','wood'=>'7']]);check($c['wood']===['asked'=>'200','have'=>'560','missing'=>'0','others'=>'47'],'own convoys on their way');
$c=$cover([],[],['nbmateriaux_restant'=>'0']);check(scriptConvoyMissing($c)===['apples'=>'20','wood'=>'0']&&$c['wood']['have']==='60','remainder adjusted to zero');
check($cover([],[],['nbmateriaux_restant'=>'90'])['wood']['missing']==='90','capped by the remainder');check($cover([],[],['nbmateriaux_restant'=>'9000'])['wood']['missing']==='140','never raised by it');
check(scriptConvoyMissing($cover(['apples'=>'500'],[],['nbmateriaux_restant'=>'0']))===['apples'=>'0','wood'=>'0'],'covered once the rest was adjusted to zero');
check(scriptConvoyCoverage($demand,['estimate'=>null,'incoming'=>[]])===null&&scriptConvoyCoverage($demand,null)===null,'unknown stock');
check($cover([],[],['objet'=>'Relais Sud'])===null,'relay');check(scriptConvoyMissing(null)===null,'unknown missing');
echo "Coverage OK\n";
