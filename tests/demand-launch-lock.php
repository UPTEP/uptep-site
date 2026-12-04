<?php
declare(strict_types=1);
// php tests/demand-launch-lock.php, as postgres with peer access to the uptep database: a disposable schema, dropped
// at the end. Demands closed when UPTEP+ reads their work launched in the game; covers locked by a stock reading.
$adminFixture=tempnam(sys_get_temp_dir(),'uptep-launch-admins-');
file_put_contents($adminFixture,"ADMIN_DISCORD_IDS=102\n");
define('UPTEP_BOT_ENV_FILE',$adminFixture);
register_shutdown_function(static function()use($adminFixture){unlink($adminFixture);});
require dirname(__DIR__).'/app/script-convoys.php';
function check(bool $ok,string $message):void{if(!$ok)throw new RuntimeException($message);}
$p=new PDO('pgsql:dbname=uptep',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$schema='qa_launch_lock_'.bin2hex(random_bytes(6));$p->exec('CREATE SCHEMA '.$schema);$p->exec('SET search_path TO '.$schema);
try{
 foreach(['bot-convoys.sql','bot-ui.sql','bot-convoy-cancel.sql','bot-demand-adjustments.sql','convoy-events.sql','wanted-time.sql','construction-launch.sql','demand-visibility.sql','demand-cover-lock.sql'] as $file)
  $p->exec(preg_replace('/^(ALTER TABLE .* OWNER TO|GRANT ).*;$/m','',file_get_contents(dirname(__DIR__).'/app/'.$file)));
 $p->exec("CREATE TABLE chaine_members(server text,player_id bigint,iddiscord bigint);CREATE TABLE players(server text,player_id bigint,pseudo text,alliance_tag text,is_present boolean);
  CREATE TABLE users(id bigint PRIMARY KEY,game_player_id bigint,discord_login_id bigint,status text,script_enabled boolean,is_chaine boolean,must_change_password boolean);
  INSERT INTO chaine_members VALUES('s5',1,101),('s5',2,102),('s5',3,103),('s5',5,105),('s5',6,106);
  INSERT INTO players VALUES('s5',1,'Target','UPTEP',true),('s5',2,'Sender','UPTEP',true),('s5',3,'Chef','UPTEP',true),('s5',5,'Solo','UPTEP',true),('s5',6,'Prod','UPTEP',true);
  INSERT INTO users VALUES(1,1,101,'active',true,false,false),(2,2,102,'active',true,false,false),(3,3,103,'active',true,true,false),(5,5,105,'active',true,false,false),(6,6,106,'active',true,false,false)");
 $p->exec(preg_replace('/^ALTER TABLE .* OWNER TO .*;$/m','',file_get_contents(dirname(__DIR__).'/app/game-works.sql')));
 $n=0;
 $demand=function(string $discord,string $object,?int $level,string $wood='1000',bool $validate=true)use($p,&$n):string{
  $body=['commande_id'=>'create'.(++$n),'discord_id'=>$discord,'nbpomme'=>'0','nbmateriaux'=>$wood,'objet'=>$object]+($level===null?[]:['niveau'=>(string)$level]);
  $id=botConvoyAction($p,$p,'demande',null,$body)[1]['demande']['id'];
  if($validate)botConvoyAction($p,$p,'validation',$id,['commande_id'=>'validate'.$n,'discord_id'=>'103']);
  return $id;
 };
 $row=fn(string $id)=>$p->query('SELECT * FROM demandes_convois WHERE id='.(int)$id)->fetch(PDO::FETCH_ASSOC);
 $read=function(array $works)use($p):void{$p->beginTransaction();saveGameWorks($p,1,'1','buildings',$works);$p->commit();};

 // UPTEP+ reads the works: the demand of the same work at the read level is closed and its launch recorded.
 $a=$demand('101','Couveuse',19);$b=$demand('101','Laboratoire',5);$c=$demand('101','Couveuse',21);$e=$demand('101','Couveuse',19,'1000',false);
 $end=time()+86400;$read([['name'=>'Couveuse','level'=>19,'ends_at'=>$end],['name'=>'Couveuse','level'=>20,'ends_at'=>$end+86400]]);
 $d=$row($a);check($d['fini']&&$d['fin_manuelle']&&$d['date_fin']!==null,'launched demand closed');
 check($d['pseudo_cloture']==='Target (lancement relevé par UPTEP+)'&&(string)$d['discord_cloture']==='101','closed in the requester’s name, marked UPTEP+');
 check($d['lancement_construction']!==null&&strtotime($d['fin_construction'])===$end&&(string)$d['discord_lancement']==='101'&&$d['pseudo_lancement']==='Target','launch recorded with the end read in the game');
 check(!$row($b)['fini']&&!$row($c)['fini'],'other works and higher levels stay open');
 check(!$row($e)['fini']&&!$row($e)['valide'],'a pending demand is left alone');
 // A lower level than the one running: done as well, the launch of that level is not known.
 $old=$demand('101','couv',18);$read([['name'=>'Couveuse','level'=>19,'ends_at'=>$end],['name'=>'Couveuse','level'=>20,'ends_at'=>$end+86400]]);
 $d=$row($old);check($d['fini']&&$d['lancement_construction']===null,'lower level closed without a launch');
 check(closeLaunchedDemands($p,'1','buildings',[])===[],'nothing read, nothing closed');
 check(closeLaunchedDemands($p,'1','research',[['couveuse',21,$end]])===[],'another page closes nothing');

 // Locks. The players' stocks as scriptConvoyStocks returns them.
 $stock=fn(string $wood,string $production='0')=>['estimate'=>['apples'=>'0','wood'=>$wood,'production'=>$production,'received'=>['apples'=>'0','wood'=>'0'],'sent'=>['apples'=>'0','wood'=>'0'],'received_by'=>[]],'incoming'=>[]];
 $locks=fn()=>(int)$p->query('SELECT count(*) FROM demandes_verrous')->fetchColumn();
 $f=$demand('105','Solarium',10);
 $covers=scriptConvoyCovers($p,'2',['5'=>$stock('1200')]);$held=$covers[$f]['held']??null;
 check($held!==null&&scriptConvoyMissing($covers[$f])===['apples'=>'0','wood'=>'0','held'=>$held]&&$locks()===1,'covered by the reading: locked');
 $covers=scriptConvoyCovers($p,'2',['5'=>$stock('10')]);check(($covers[$f]['held']??null)===$held&&$covers[$f]['wood']['missing']==='0'&&$covers[$f]['wood']['have']==='10','stock spent: still locked');
 check(scriptConvoyCovers($p,'2',[])[$f]['wood']['missing']==='0','still locked without a reading');
 // A convoy declared meanwhile keeps the lock; cancelled, it reopens the demand.
 $convoy=botConvoyAction($p,$p,'convoi',$f,['commande_id'=>'send-f','discord_id'=>'102','nbpomme'=>'0','nbmateriaux'=>'100'])[1]['convoi']['id'];
 check(isset(scriptConvoyCovers($p,'2',['5'=>$stock('10')])[$f]['held']),'a convoy declared keeps the lock');
 botCancelConvoy($p,$p,$convoy,['commande_id'=>'cancel-f','discord_id'=>'102']);
 $covers=scriptConvoyCovers($p,'2',['5'=>$stock('10')]);check(!isset($covers[$f]['held'])&&$covers[$f]['wood']['missing']==='990','cancelled convoy: lock released');
 $covers=scriptConvoyCovers($p,'2',['5'=>$stock('1200')]);check(isset($covers[$f]['held'])&&strtotime($covers[$f]['held'])>=strtotime($held),'covered again: locked again');
 // Another demand of the same requester validated afterwards: the stock may go to it, no more lock.
 $demand('105','Couveuse',8,'50');$covers=scriptConvoyCovers($p,'2',['5'=>$stock('10')]);check(!isset($covers[$f]['held'])&&$covers[$f]['wood']['missing']==='990','another demand validated: lock released');
 check(!isset(scriptConvoyCovers($p,'2',['5'=>$stock('5000')])[$f]['held']),'two demands in progress: never locked');
 // A cover that needs the estimated production follows each reading, as before.
 $g=$demand('106','Solarium',12);
 $covers=scriptConvoyCovers($p,'2',['6'=>$stock('1200','500')]);check(!isset($covers[$g]['held'])&&$covers[$g]['wood']['missing']==='0','covered with the production: not locked for good');
 check(scriptConvoyCovers($p,'2',['6'=>$stock('10')])[$g]['wood']['missing']==='990','then follows the new reading');
 check($locks()===1,'one lock row per demand');
 echo "demand-launch-lock : OK\n";
}finally{if($p->inTransaction())$p->rollBack();$p->exec('DROP SCHEMA '.$schema.' CASCADE');}
