<?php
declare(strict_types=1);
require __DIR__.'/../app/web-convoys.php';
foreach(['1,5k'=>'1500','2m'=>'2000000','0'=>'0','1 234'=>'1234','9223372036854775807'=>'9223372036854775807','0.001k'=>'1'] as $raw=>$value)if(convoyQuantity((string)$raw)!==$value)throw new RuntimeException('quantity '.$raw);
foreach(['1.2','9223372036854775808','-1','1e6','abc','0,0001k'] as $raw){try{convoyQuantity($raw);throw new RuntimeException('accepted '.$raw);}catch(DomainException $e){}}
foreach(['2h30m'=>9000,'1j2h3m4s'=>93784,'0s'=>0] as $raw=>$value)if(convoyDuration($raw)!==$value)throw new RuntimeException('duration');
foreach(['','-2h','400j','Infinity','1h2h'] as $raw){try{convoyDuration($raw);throw new RuntimeException('accepted duration');}catch(DomainException $e){}}
echo "OK: exact quantities, resource overflow, duration parsing and bounds.\n";
// Self-production of what is missing, and the order of the list.
if(convoyCapacity(['own'=>'1000','loss'=>['terrain'=>'1000','percent'=>25],'gains'=>[['terrain'=>'333','percent'=>30]]])!==849||convoyCapacity(null)!==null)throw new RuntimeException('capacity');
if(convoySelfProduction(1001,500,1801)!==['cycles'=>3,'finish'=>7200,'seconds'=>5399]||convoySelfProduction(0,500,0)!==null||convoySelfProduction(5,0,0)!==null||convoySelfProduction(5,null,0)!==null)throw new RuntimeException('self production');
$d=fn($id,$v,$c)=>['id'=>$id,'valide'=>$v,'couverte'=>$c];
if(array_column(convoySort([$d(1,false,false),$d(2,true,true),$d(3,true,false),$d(4,false,false),$d(5,true,false)]),'id')!==[3,5,2,1,4])throw new RuntimeException('order');
echo "OK: self production and order.\n";
