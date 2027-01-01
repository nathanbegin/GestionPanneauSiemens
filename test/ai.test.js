import test from 'node:test';import assert from 'node:assert/strict';
import {scanToPanel,snapAmps} from '../public/aiscan.js';
import {scanPanel,toInputParts,outputText,SCAN_SCHEMA,aiAllowance} from '../api/_lib/ai.js';
import {validate} from '../public/model.js';

const scan={is_panel:true,brand:'Siemens',series:'EQ',catalog_number:'G3040MB1200',family:'',main_amps:200,bus_amps:200,positions:30,voltage:'120/240 V monophasé',panel_kind:'Principal',
 breakers:[
  {position:1,poles:2,half:'',amps:40,label:'Cuisinière',label_source:'directory',protection:'Standard',confidence:.9},
  {position:2,poles:1,half:'',amps:15,label:'Chambre',label_source:'directory',protection:'Anti-arc',confidence:.6},
  {position:4,poles:1,half:'A',amps:15,label:'Salle de bain',label_source:'directory',protection:'DDFT',confidence:.8},
  {position:4,poles:1,half:'B',amps:21,label:'',label_source:'none',protection:'Inconnue',confidence:.4},
  {position:3,poles:1,half:'',amps:20,label:'Conflit',label_source:'breaker',protection:'Standard',confidence:.9},
  {position:41,poles:1,half:'',amps:15,label:'Hors panneau',label_source:'breaker',protection:'Standard',confidence:.9},
 ],empty_positions:[29,30],confidence:.8,warnings:['Répertoire partiellement illisible'],summary:'Panneau Siemens 30 positions.'};

test('conversion d’une lecture IA en panneau',()=>{
 const p=scanToPanel(scan);
 assert.equal(p.positions,42,'position 41 lue → panneau agrandi');
 validate(p.circuits,{positions:p.positions});
 const at=slot=>p.circuits.find(c=>c.slots.includes(slot));
 assert.deepEqual(at('1A').slots,['1A','1B','3A','3B']);assert.equal(at('1A').amps,40);assert.equal(at('1A').status,'Identifié');
 assert.equal(at('2A').status,'À confirmer','confiance 0,6');assert.equal(at('2A').protection,'Anti-arc');
 assert.deepEqual(at('4A').slots,['4A']);assert.deepEqual(at('4B').slots,['4B']);assert.equal(at('4B').amps,20,'21 A ramené à 20 A');
 assert.equal(at('29A').vacant,true);
 assert.ok(p.warnings.some(w=>/Position 3/.test(w)),'conflit signalé');
 assert.equal(p.meta.details.brand,'Siemens');assert.equal(p.meta.details.mainAmps,200);
 assert.ok(p.steps.length>=5);
 assert.equal(snapAmps(100),100);assert.equal(snapAmps(13),15);assert.equal(snapAmps(228),225);assert.equal(snapAmps(240),null);assert.equal(snapAmps(300),null);
});

test('préparation des fichiers et schéma strict',()=>{
 const img='data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff]).toString('base64');
 const parts=toInputParts([{name:'a.jpg',data:img},{name:'r.csv',data:'data:text/csv;base64,'+Buffer.from('pos,amps\n1,15').toString('base64')},{name:'p.pdf',data:'data:application/pdf;base64,JVBERg=='}]);
 assert.equal(parts[0].type,'input_image');assert.equal(parts[1].type,'input_text');assert.match(parts[1].text,/1,15/);assert.equal(parts[2].type,'input_file');
 assert.throws(()=>toInputParts([]));assert.throws(()=>toInputParts([{name:'x.exe',data:'data:application/x-msdownload;base64,AAAA'}]));
 // Schéma strict : chaque objet exige toutes ses propriétés.
 const walk=s=>{if(s.type==='object'){assert.equal(s.additionalProperties,false);assert.deepEqual([...s.required].sort(),Object.keys(s.properties).sort());Object.values(s.properties).forEach(walk);}if(s.items)walk(s.items);};
 walk(SCAN_SCHEMA);
 assert.throws(()=>outputText({output:[{content:[{type:'refusal',refusal:'non'}]}]}));
});

test('appel OpenAI simulé',async()=>{
 process.env.OPENAI_API_KEY='test-key';
 let sent;
 const fetchImpl=async(url,opts)=>{sent={url,body:JSON.parse(opts.body),auth:opts.headers.Authorization};return {ok:true,status:200,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(scan)}]}],usage:{input_tokens:1200,output_tokens:400}})};};
 const out=await scanPanel({files:[{name:'a.jpg',data:'data:image/jpeg;base64,/9j/'}],hint:{brand:'Siemens'}},{fetchImpl});
 assert.equal(sent.url,'https://api.openai.com/v1/responses');assert.equal(sent.auth,'Bearer test-key');
 assert.equal(sent.body.model,'gpt-6.1-terra');assert.equal(sent.body.text.format.type,'json_schema');assert.equal(sent.body.text.format.strict,true);
 assert.match(sent.body.input[0].content[0].text,/Siemens/);
 assert.equal(out.scan.brand,'Siemens');assert.equal(out.usage.input,1200);
 const bad=async()=>({ok:false,status:429,json:async()=>({error:{code:'rate_limit'}})});
 await assert.rejects(()=>scanPanel({files:[{name:'a.jpg',data:'data:image/jpeg;base64,/9j/'}]},{fetchImpl:bad}),e=>e.status===429);
 delete process.env.OPENAI_API_KEY;
 await assert.rejects(()=>scanPanel({files:[]}),e=>e.status===503);
});

test('droits d’accès à l’IA',()=>{
 const e=(id,live,features={})=>({live,plan:{id,features}});
 assert.equal(aiAllowance(e('gratuit',false),false).allowed,false);
 assert.deepEqual(aiAllowance(e('proprietaire',true),false),{allowed:true,monthly:20,lite:false});
 assert.deepEqual(aiAllowance(e('electricien-solo',true,{planning:true}),false),{allowed:true,monthly:100,lite:false});
 assert.equal(aiAllowance(e('gratuit',false),true).allowed,true);
});

test('repli automatique quand le projet OpenAI n’a pas accès au modèle',async()=>{
 const {resetModelCache,modelOrder,DENY_TTL_MS}=await import('../api/_lib/ai.js');
 resetModelCache();process.env.OPENAI_API_KEY='k';delete process.env.OPENAI_MODEL;
 const tried=[];let terraOk=false;
 const fetchImpl=async(url,opts)=>{const m=JSON.parse(opts.body).model;tried.push(m);
  if(m==='gpt-6-astra'||(m==='gpt-6.1-terra'&&terraOk))return {ok:true,status:200,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(scan)}]}],usage:{}})};
  return {ok:false,status:403,json:async()=>({error:{code:'model_not_found',message:'no access'}})};};
 const file=[{name:'a.jpg',data:'data:image/jpeg;base64,/9j/'}];
 const out=await scanPanel({files:file},{fetchImpl});
 assert.equal(out.model,'gpt-6-astra');assert.deepEqual(tried,['gpt-6.1-terra','gpt-6-astra']);
 // Terra refusé récemment : Astra est essayé directement.
 tried.length=0;await scanPanel({files:file},{fetchImpl});assert.deepEqual(tried,['gpt-6-astra']);
 // Après le délai, Terra (maintenant autorisé) est réessayé et redevient le modèle utilisé.
 assert.equal(modelOrder({},Date.now()+DENY_TTL_MS+1000)[0],'gpt-6.1-terra');
 resetModelCache();terraOk=true;tried.length=0;
 assert.equal((await scanPanel({files:file},{fetchImpl})).model,'gpt-6.1-terra');assert.deepEqual(tried,['gpt-6.1-terra']);
 process.env.OPENAI_MODEL='modele-a, modele-b';
 const none=async()=>({ok:false,status:404,json:async()=>({error:{code:'model_not_found'}})});
 await assert.rejects(()=>scanPanel({files:file},{fetchImpl:none}),e=>e.status===503&&/modele-a, modele-b/.test(e.message));
 delete process.env.OPENAI_MODEL;delete process.env.OPENAI_API_KEY;resetModelCache();
});

test('réglages IA de la console : priorité, validation, test d’accès',async()=>{
 const {aiModels,aiSource,cleanAiSettings,imageDetail,testModel,DEFAULT_MODELS,toInputParts:parts}=await import('../api/_lib/ai.js');
 delete process.env.OPENAI_MODEL;
 assert.deepEqual(aiModels({}),DEFAULT_MODELS);assert.equal(aiSource({}),'defaut');
 process.env.OPENAI_MODEL='gpt-6-luna';assert.deepEqual(aiModels({}),['gpt-6-luna']);assert.equal(aiSource({}),'variable');
 assert.deepEqual(aiModels({models:['gpt-6-astra']}),['gpt-6-astra'],'la console a priorité sur la variable');assert.equal(aiSource({models:['gpt-6-astra']}),'console');
 delete process.env.OPENAI_MODEL;
 assert.deepEqual(cleanAiSettings({models:['gpt-6-astra','gpt-6-astra',' gpt-6-luna '],detail:'original'}),{models:['gpt-6-astra','gpt-6-luna'],detail:'original'});
 assert.throws(()=>cleanAiSettings({models:['bad model!']}));assert.throws(()=>cleanAiSettings({detail:'max'}));
 assert.equal(imageDetail({detail:'original'}),'original');assert.equal(imageDetail({}),'high');
 assert.equal(parts([{name:'a.jpg',data:'data:image/jpeg;base64,/9j/'}],imageDetail({detail:'original'}))[0].detail,'original');
 process.env.OPENAI_API_KEY='k';
 const ok=await testModel('gpt-6-astra',{fetchImpl:async()=>({ok:true,status:200,json:async()=>({})})});assert.equal(ok.ok,true);
 const no=await testModel('gpt-6.1-terra',{fetchImpl:async()=>({ok:false,status:403,json:async()=>({error:{code:'model_not_found'}})})});assert.equal(no.ok,false);assert.match(no.message,/Non autorisé/);
 delete process.env.OPENAI_API_KEY;
});

test('photos de précision : configuration précédente transmise à l’IA',async()=>{
 const {scanPrompt,cleanPrevious}=await import('../api/_lib/ai.js');
 const prev=[{position:1,poles:2,half:'',amps:40,label:'Cuisinière',user_confirmed:true},{position:99,poles:1},{position:3,poles:7,half:'Z',amps:'x',label:'X'.repeat(300)}];
 const c=cleanPrevious(prev);
 assert.equal(c.length,2);assert.equal(c[1].poles,1);assert.equal(c[1].half,'');assert.equal(c[1].amps,null);assert.equal(c[1].label.length,100);
 const txt=scanPrompt({previous:prev,brand:'Siemens',positions:32});
 assert.match(txt,/PHOTOS DE PRÉCISION/);assert.match(txt,/"user_confirmed":true/);assert.match(txt,/"positions":32/);
 assert.doesNotMatch(scanPrompt({}),/PHOTOS DE PRÉCISION/);
});

test('forfait gratuit : analyse allégée et coût estimé',async()=>{
 const {aiAllowance:al,scanPanel:sp,LITE_MAX_FILES,estimateScanCost}=await import('../api/_lib/ai.js');
 const e=(id,live,features={})=>({live,plan:{id,features}});
 assert.deepEqual(al(e('gratuit',false,{ai:true,aiScans:2,aiLite:true}),false),{allowed:true,monthly:2,lite:true});
 assert.equal(al(e('gratuit',false,{ai:true,aiScans:0,aiLite:true}),false).monthly,0);
 assert.equal(al(e('proprietaire',true),false).lite,false);
 process.env.OPENAI_API_KEY='k';
 const four=Array.from({length:LITE_MAX_FILES+1},()=>({name:'a.jpg',data:'data:image/jpeg;base64,/9j/'}));
 await assert.rejects(()=>sp({files:four,lite:true}),x=>x.status===400&&/3 photos/.test(x.message));
 await assert.rejects(()=>sp({files:four.slice(0,1),hint:{previous:[{position:1}]},lite:true}),x=>x.status===402);
 delete process.env.OPENAI_API_KEY;
 const t=estimateScanCost({model:'gpt-6.1-terra',photos:3});
 assert.equal(t.input,4650);assert.equal(t.output,2500);assert.ok(Math.abs(t.usd-(4650*1+2500*5)/1e6)<1e-9);
 assert.ok(estimateScanCost({model:'gpt-6-astra',photos:3}).usd>estimateScanCost({model:'gpt-6.1-terra',photos:3}).usd*5);
 assert.equal(estimateScanCost({model:'gpt-5.6-terra'}),null);
});

test('plaque signalétique : schéma strict et appel simulé',async()=>{
 const {scanNameplate,NAMEPLATE_SCHEMA,nameplatePrompt}=await import('../api/_lib/ai.js');
 assert.equal(NAMEPLATE_SCHEMA.additionalProperties,false);
 assert.deepEqual([...NAMEPLATE_SCHEMA.required].sort(),Object.keys(NAMEPLATE_SCHEMA.properties).sort());
 assert.match(nameplatePrompt(),/watts = volts × ampères/);
 process.env.OPENAI_API_KEY='k';
 let sent;
 const plate={is_nameplate:true,name:'Sécheuse',brand:'Whirlpool',model:'WED5000',watts:5600,volts:240,amps:23.3,phases:'1',hz:60,confidence:.9,notes:''};
 const fetchImpl=async(url,opts)=>{sent=JSON.parse(opts.body);return {ok:true,status:200,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(plate)}]}],usage:{input_tokens:900,output_tokens:150}})};};
 const img={name:'p.jpg',data:'data:image/jpeg;base64,/9j/'};
 const out=await scanNameplate({files:[img]},{fetchImpl});
 assert.equal(out.scan.watts,5600);assert.equal(out.usage.input,900);assert.equal(sent.text.format.name,'plaque_signaletique');assert.equal(sent.text.format.strict,true);
 await assert.rejects(()=>scanNameplate({files:[]},{fetchImpl}),e=>e.status===400);
 await assert.rejects(()=>scanNameplate({files:[img,img,img]},{fetchImpl}),e=>e.status===400);
 delete process.env.OPENAI_API_KEY;
});

// Panneau Siemens EQ de 40 positions (photo de Nathan) : bande A/B imprimée, nombreux bipolaires et jumelés 15/15.
// Lecture type d'un modèle qui se trompe sur les bipolaires : pôles déclarés séparément, demi-emplacement A
// sur un bipolaire pleine hauteur, second pôle redéclaré.
test('bipolaires mal lus par l’IA : regroupés sans toucher aux jumelés',async()=>{
 const {mergeSplitPoles}=await import('../public/aiscan.js');
 const B=(position,amps,o={})=>({position,poles:1,handle_tie:'unknown',half:'',spans_next:false,amps,label:o.label||'',label_source:o.label?'directory':'none',protection:'Standard',confidence:.85,...o});
 const T=(position,a,b,la='',lb='')=>[B(position,a,{half:'A',label:la}),B(position,b,{half:'B',label:lb})];
 const breakers=[
  B(1,40,{label:'Poêle'}),B(3,40),                                   // 2 pôles lus séparément
  B(7,60,{poles:2,half:'A',handle_tie:'common',label:'Garage'}),     // bipolaire noté « 7A » à cause de la bande A/B
  B(9,60,{poles:1}),                                                 // son second pôle, redéclaré
  ...T(11,15,20,'Comptoir','Comptoir'),
  B(13,15,{label:'Chauffage'}),B(15,15,{label:'Bain'}),             // chauffage 15 A écrit sur deux lignes du répertoire
  B(25,15,{label:'Comptoir'}),B(27,15,{label:'Comptoir'}),           // deux prises de comptoir : restent séparées
  ...T(17,15,15,'Frigo','ÉCL + prises'),...T(19,15,15),...T(21,15,15),
  B(33,30,{label:'Sécheuse'}),B(35,30,{label:'Sécheuse'}),           // même désignation recopiée sur les deux pôles
  B(37,20,{label:'Chauff'}),B(39,null,{label:'eau'}),                // « Chauff » + « eau », second calibre illisible
  B(2,60,{poles:2,handle_tie:'common',label:'Sous-panneau'}),
  B(16,100,{label:'Chauffe-eau'}),B(18,100,{handle_tie:'common'}),
  B(20,15,{label:'Prise'}),B(22,15,{label:'Frigidaire'}),B(24,15),  // unipolaires de 15 A : restent séparés
  B(30,20,{label:'Plinthes'}),B(32,20,{label:'Plinthes'}),
  B(34,30,{label:'Réservoir'}),B(36,30,{label:'eau chaude'}),
  B(38,20,{label:'Pompe',handle_tie:'separate'}),B(40,20,{handle_tie:'separate'}), // manettes indépendantes : pas regroupés
 ];
 const p=scanToPanel({...scan,positions:40,empty_positions:[6,8,10,12,14],breakers});
 validate(p.circuits,{positions:p.positions});
 const at=slot=>p.circuits.find(c=>c.slots.includes(slot));
 const pos=slot=>[...new Set(at(slot).slots.map(s=>parseInt(s,10)))];
 for(const [n,amps] of [[1,40],[7,60],[13,15],[33,30],[37,20],[2,60],[16,100],[30,20],[34,30]]){
  assert.deepEqual(pos(n+'A'),[n,n+2],`bipolaire ${amps} A en ${n}-${n+2}`);assert.equal(at(n+'A').amps,amps);
 }
 assert.equal(at('1A').label,'Poêle');assert.equal(at('16A').label,'Chauffe-eau');assert.equal(at('34A').label,'Réservoir eau chaude');
 assert.equal(at('13A').label,'Chauffage Bain');assert.equal(at('37A').label,'Chauff eau');assert.equal(at('33A').label,'Sécheuse');
 assert.equal(at('1A').status,'À confirmer','bipolaire regroupé : à confirmer');
 for(const n of [11,17,19,21]){assert.deepEqual(at(n+'A').slots,[n+'A'],'jumelé '+n);assert.deepEqual(at(n+'B').slots,[n+'B']);}
 for(const n of [20,22,24,25,27,38,40])assert.deepEqual(pos(n+'A'),[n],'unipolaire '+n);
 assert.ok(!p.warnings.some(w=>/ignoré/.test(w)),'second pôle redéclaré : pas d’avertissement « ignoré »');
 assert.ok(p.warnings.some(w=>/Positions 1 et 3/.test(w)));
 // La fonction seule ne regroupe pas deux calibres différents.
 const two=[B(1,40),B(3,30)];mergeSplitPoles(two);assert.equal(two.length,2);
 const loads=[B(1,30,{label:'Sécheuse'}),B(3,30,{label:'Chauffe-eau'})];mergeSplitPoles(loads);assert.equal(loads.length,2,'deux charges de 240 V distinctes');
});

test('la consigne de l’IA décrit les bipolaires Siemens et la bande A/B',async()=>{
 const {scanPrompt}=await import('../api/_lib/ai.js');
 const t=scanPrompt();
 assert.match(t,/moulé DEUX fois/);assert.match(t,/half vide/);assert.match(t,/jumelé \(tandem\) est l’inverse/);
});

// Vraie lecture du 1er janvier 2027 (gpt-6-luna) sur la photo du Siemens EQ : aucun calibre lu, et les lignes A/B
// du répertoire recopiées comme des demi-emplacements (ex. « chauffe » sur 37B et « illisible » sur 39A).
test('lecture réelle sans calibres : demi-emplacements seuls et bipolaires regroupés',()=>{
 const B=(position,half,label,o={})=>({position,poles:1,handle_tie:'unknown',half,spans_next:false,amps:null,label,label_source:label?'directory':'none',protection:'Inconnue',confidence:.5,...o});
 const D=(position,label)=>B(position,'',label,{poles:2,handle_tie:'common'});
 const breakers=[D(1,'poêle'),B(5,'A','écl + pris'),B(5,'B','pris ext'),B(7,'B','GARAGE'),B(11,'A','comptoir'),B(13,'B','chauffage'),B(15,'B','bain'),
  B(17,'A','FRIGIDAIRE'),B(17,'B','écl. + pris'),B(19,'A','pris ext.'),B(19,'B','écl. + pris'),B(21,'A','écl. + pris'),B(21,'B','laveuse'),B(23,'A','écl. + pris'),B(23,'B','lave-vaisselle'),
  B(25,'A','comptoir'),B(27,'A','comptoir'),B(29,'A','écl. + pris'),B(29,'B','four micro-onde'),B(31,'A','comptoir'),D(33,'sécheuse'),B(37,'B','chauffe'),B(39,'A','illisible'),
  D(2,'désignation biffée'),D(16,'chauffage central'),B(20,'A','pris'),B(20,'B','prise'),B(22,'A','frigo princ'),B(22,'B','écl. + pris'),B(24,'A','écl. + pris'),B(26,'','congélateur'),
  B(28,'A','pris'),B(28,'B','écl. + pris'),D(30,'chauffage'),B(34,'','réservoir'),B(36,'A','hall'),B(36,'B','chauffage'),D(38,'POMPE')];
 const p=scanToPanel({...scan,positions:40,breakers});
 validate(p.circuits,{positions:p.positions});
 const at=slot=>p.circuits.find(c=>c.slots.includes(slot));
 const pos=slot=>[...new Set(at(slot).slots.map(s=>parseInt(s,10)))];
 assert.deepEqual(pos('13A'),[13,15]);assert.equal(at('13A').label,'chauffage bain');
 assert.deepEqual(pos('37A'),[37,39]);assert.equal(at('37A').label,'chauffe');
 assert.deepEqual(at('7A').slots,['7A','7B']);assert.equal(at('7A').label,'GARAGE','moitié seule → pleine position');
 for(const n of [5,17,19,21,23,20,22,28,36]){assert.deepEqual(at(n+'A').slots,[n+'A'],'jumelé '+n);}
 for(const n of [25,27,31])assert.deepEqual(pos(n+'A'),[n],'comptoir '+n+' seul');
 assert.ok(p.warnings.some(w=>/une seule moitié lue/.test(w)));
});
