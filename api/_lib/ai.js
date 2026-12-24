// Lecture d'un panneau électrique par IA (OpenAI, API Responses, sortie JSON structurée).
// Variables : OPENAI_API_KEY (obligatoire), OPENAI_MODEL (facultatif : un modèle ou une liste séparée par des virgules ;
// défaut gpt-6.1-terra puis modèles de repli),
// OPENAI_IMAGE_DETAIL (défaut high ; « original » pour les étiquettes très petites).
import {HttpError} from './http.js';
import {FAMILY_IDS,FAMILIES} from '../../public/catalog.js';
import {voltages} from '../../public/model.js';

// Modèles essayés dans l'ordre : si le projet OpenAI n'a pas accès à l'un d'eux (model_not_found),
// on passe au suivant. OPENAI_MODEL peut contenir un modèle ou une liste séparée par des virgules.
export const DEFAULT_MODELS=['gpt-6.1-terra','gpt-6-astra','gpt-6-luna','gpt-6.1-sol','gpt-5.6-terra','gpt-5.4-mini'];
export const DEFAULT_MODEL=DEFAULT_MODELS[0];
// Modèles connus (affichés dans la console d'administration). Prix en $ US par million de jetons (entrée / sortie).
export const AI_CATALOG=[
 {id:'gpt-6.1-terra',label:'GPT-6.1 Terra',input:1,output:5,note:'Raisonnement visuel, rapide et économique (recommandé).'},
 {id:'gpt-6-astra',label:'GPT-6 Astra',input:10,output:50,note:'Le plus puissant : étiquettes difficiles, photos imparfaites.'},
 {id:'gpt-6.1-sol',label:'GPT-6.1 Sol',input:2,output:10,note:'Proche d’Astra, moins cher.'},
 {id:'gpt-6-luna',label:'GPT-6 Luna',input:0.1,output:0.5,note:'Très économique, moins précis pour les petits caractères.'},
 {id:'gpt-5.6-terra',label:'GPT-5.6 Terra',input:null,output:null,note:'Génération précédente.'},
 {id:'gpt-5.4-mini',label:'GPT-5.4 mini',input:0.75,output:4.5,note:'Génération précédente, économique.'},
];
export const IMAGE_DETAILS=['high','original','auto','low'];
export const MODEL_ID=/^[a-z0-9][a-z0-9._-]{1,63}$/i;
const parseList=v=>String(v||'').split(',').map(x=>x.trim()).filter(Boolean);
// Réglages enregistrés dans la console (table app_settings, clé « ai »). Priorité : console > OPENAI_MODEL > défaut.
export async function loadAiSettings(sql){
 try{const [r]=await sql`SELECT value FROM app_settings WHERE key='ai'`;return r?.value||{};}catch{return {};}
}
export function cleanAiSettings(input={}){
 const models=[...new Set((Array.isArray(input.models)?input.models:[]).map(m=>String(m).trim()).filter(Boolean))];
 if(models.length>8)throw new HttpError(400,'8 modèles au maximum.');
 for(const m of models)if(!MODEL_ID.test(m))throw new HttpError(400,'Identifiant de modèle invalide : '+m.slice(0,60));
 const detail=input.detail?String(input.detail):'';
 if(detail&&!IMAGE_DETAILS.includes(detail))throw new HttpError(400,'Niveau de détail invalide.');
 return {models,detail};
}
export const aiSource=(settings={})=>settings.models?.length?'console':parseList(process.env.OPENAI_MODEL).length?'variable':'defaut';
export const aiModels=(settings={})=>settings.models?.length?settings.models:parseList(process.env.OPENAI_MODEL).length?parseList(process.env.OPENAI_MODEL):DEFAULT_MODELS;
export const imageDetail=(settings={})=>settings.detail||process.env.OPENAI_IMAGE_DETAIL||'high';
export const deniedModels=(now=Date.now())=>[...deniedAt.keys()].filter(m=>isDenied(m,now));
// Modèles refusés récemment (model_not_found) : on les saute pendant 10 minutes, puis on les réessaie.
// Ainsi, un modèle qu'on vient d'autoriser dans le projet OpenAI est repris automatiquement dès qu'il est actif.
export const DENY_TTL_MS=10*60*1000;
const deniedAt=new Map();
export const resetModelCache=()=>deniedAt.clear();
const isDenied=(m,now=Date.now())=>deniedAt.has(m)&&now-deniedAt.get(m)<DENY_TTL_MS;
// Ordre d'essai : les modèles non refusés récemment d'abord (dans l'ordre préféré), puis les autres.
export const modelOrder=(settings={},now=Date.now())=>{const list=aiModels(settings);return [...list.filter(m=>!isDenied(m,now)),...list.filter(m=>isDenied(m,now))];};
export const aiModel=(settings={})=>modelOrder(settings)[0];
export const aiConfigured=()=>!!process.env.OPENAI_API_KEY;
export const MAX_FILES=6,MAX_BYTES=3*1024*1024; // ≈ 4 Mo une fois encodé en base64 (limite Vercel : 4,5 Mo).

const nullable=t=>({type:[t,'null']});
export const SCAN_SCHEMA={
 type:'object',additionalProperties:false,
 required:['is_panel','brand','series','catalog_number','nameplate_text','family','main_amps','bus_amps','positions','voltage','panel_kind','breakers','empty_positions','confidence','warnings','summary'],
 properties:{
  is_panel:{type:'boolean',description:'Vrai si les documents montrent un panneau électrique ou son répertoire.'},
  brand:{type:'string',description:'Marque lue (Siemens, Square D, Eaton, Cutler-Hammer, Schneider Electric, Federal Pioneer, Stab-Lok, Westinghouse, Commander, GE, Leviton, Generac…). Vide si illisible.'},
  series:{type:'string',description:'Gamme ou série (ex. EQ, QO, Homeline, BR, CH). Vide si inconnue.'},
  catalog_number:{type:'string',description:'Numéro de catalogue lu sur l’étiquette du fabricant. Vide si illisible.'},
  nameplate_text:{type:'string',description:'Transcription brute du texte de l’étiquette ou de la plaque du fabricant (type, « Cat. No. », CAT, numéros de modèle, calibres, nombre de circuits, « Max 40 circuits »…), tel que lu, sur 400 caractères au plus. Vide si illisible.'},
  family:{type:'string',enum:[...FAMILY_IDS,''],description:'Famille de produits correspondante dans la liste fournie, ou vide.'},
  main_amps:{...nullable('integer'),description:'Calibre du disjoncteur principal (A), null si absent ou illisible.'},
  bus_amps:{...nullable('integer'),description:'Calibre des barres omnibus (A) lu sur l’étiquette, null sinon.'},
  positions:{...nullable('integer'),description:'Nombre total de positions (espaces) du panneau, null si inconnu.'},
  voltage:{type:'string',enum:[...voltages,''],description:'Tension du panneau.'},
  panel_kind:{type:'string',enum:['Principal','Sous-panneau','Inconnu']},
  breakers:{type:'array',items:{type:'object',additionalProperties:false,
   required:['position','poles','handle_tie','half','spans_next','amps','label','label_source','protection','confidence'],
   properties:{
    position:{type:'integer',description:'Première position occupée (numérotation : impairs à gauche 1,3,5… de haut en bas ; pairs à droite 2,4,6…).'},
    poles:{type:'integer',enum:[1,2,3],description:'Nombre de pôles du disjoncteur installé : 1 unipolaire, 2 bipolaire (positions n et n+2 de la même colonne), 3 tripolaire (n, n+2 et n+4).'},
    handle_tie:{type:'string',enum:['common','separate','unknown'],description:'Pour un disjoncteur de 2 ou 3 pôles : « common » si les manettes des positions adjacentes sont reliées (barre, poignée commune ou une seule grosse manette) ; « separate » si elles bougent indépendamment (alors ce sont des unipolaires distincts) ; « unknown » si l’on ne peut pas le voir. « unknown » pour un unipolaire.'},
    half:{type:'string',enum:['','A','B'],description:'Disjoncteur jumelé (tandem) : A = moitié du haut, B = moitié du bas. Vide sinon.'},
    spans_next:{type:'boolean',description:'true si ce disjoncteur occupe aussi le demi-emplacement suivant de la même colonne (ex. un 25 A sur 5B puis 7A) : donne alors half du premier. false sinon.'},
    amps:{...nullable('integer'),description:'Calibre lu sur la manette, null si illisible.'},
    label:{type:'string',description:'Désignation du circuit (répertoire de la porte ou étiquette), recopiée telle quelle. Vide si absente.'},
    label_source:{type:'string',enum:['breaker','directory','none']},
    protection:{type:'string',enum:['Standard','DDFT','Anti-arc','DDFT + anti-arc','Inconnue'],description:'DDFT (GFCI, bouton TEST), anti-arc (AFCI/CAFCI), ou Standard.'},
    confidence:{type:'number',description:'Confiance de 0 à 1 pour ce disjoncteur.'},
   }}},
  empty_positions:{type:'array',items:{type:'integer'},description:'Positions sans disjoncteur (obturateur ou espace vide).'},
  confidence:{type:'number',description:'Confiance globale de 0 à 1.'},
  warnings:{type:'array',items:{type:'string'},description:'Doutes et éléments à vérifier, en français.'},
  summary:{type:'string',description:'Résumé en une ou deux phrases, en français.'},
 },
};

// Photos de précision : configuration déjà établie (lecture précédente + corrections de l'utilisateur).
export function cleanPrevious(list){
 if(!Array.isArray(list))return [];
 return list.slice(0,200).filter(b=>Number.isInteger(b?.position)&&b.position>=1&&b.position<=84).map(b=>({
  position:b.position,half:b.half==='A'||b.half==='B'?b.half:'',poles:[1,2,3].includes(b.poles)?b.poles:1,spans_next:b.spans_next===true,
  amps:Number.isInteger(b.amps)?b.amps:null,label:String(b.label||'').slice(0,100),vacant:b.vacant===true,user_confirmed:b.user_confirmed===true}));
}
function previousPrompt(hint){
 const prev=cleanPrevious(hint.previous);
 if(!prev.length)return [];
 const panel={brand:String(hint.brand||'').slice(0,60),series:String(hint.series||'').slice(0,60),main_amps:Number.isInteger(hint.mainAmps)?hint.mainAmps:null,positions:Number.isInteger(hint.positions)?hint.positions:null};
 return [
  'PHOTOS DE PRÉCISION : une première lecture de ce panneau a déjà été faite. Les nouvelles photos sont des compléments (gros plans, autre angle, répertoire) pour préciser ce qui manquait ou était incertain.',
  'Renvoie la configuration COMPLÈTE du panneau : conserve les éléments déjà établis ci-dessous, ajoute ce qui manquait, et corrige seulement ce que les nouvelles photos montrent clairement. Ne modifie jamais un élément marqué user_confirmed: true (corrigé par l’utilisateur). Pour les éléments conservés sans nouvelle information, garde la même valeur et une confiance raisonnable.',
  'Panneau déjà identifié : '+JSON.stringify(panel),
  'Disjoncteurs déjà établis : '+JSON.stringify(prev),
 ];
}
export function scanPrompt(hint={}){
 const fams=Object.entries(FAMILIES).filter(([k])=>k!=='generic').map(([k,f])=>`${k} = ${f.name}`).join('; ');
 return [
  'Tu es un assistant pour maîtres électriciens au Québec. Analyse les photos et documents fournis d’un panneau de distribution résidentiel ou commercial léger (normes canadiennes).',
  'Objectif : reconstituer la configuration du panneau (marque, gamme, disjoncteur principal, nombre de positions, et chaque disjoncteur avec sa position, son nombre de pôles, son calibre et sa désignation).',
  'Numérotation canadienne habituelle : positions impaires dans la colonne de gauche (1, 3, 5… de haut en bas), paires à droite (2, 4, 6…). Un bipolaire occupe n et n+2 dans la même colonne ; donne sa première position. Un jumelé (tandem) loge deux demi-disjoncteurs dans une position : déclare-les séparément avec half A (haut) et B (bas). Vérifie chaque disjoncteur : un seul disjoncteur peut occuper deux demi-emplacements consécutifs à cheval sur deux positions, par exemple 5B et 7A (chauffage 25 A). Dans ce cas, déclare-le UNE seule fois avec half du premier demi-emplacement (B) et spans_next à true, sans déclarer le second séparément.',
  'Si les numéros sont imprimés sur le panneau ou le répertoire, ils ont priorité sur ta déduction.',
  'MODÈLE DU PANNEAU : cherche l’étiquette du fabricant (à l’intérieur de la porte, sur le côté ou près des barres) et recopie fidèlement le numéro de catalogue (« Cat. No. », « Type », « Model ») dans catalog_number, et tout le texte utile de l’étiquette dans nameplate_text. Le numéro de catalogue sert à retrouver le modèle exact dans un catalogue : ne le complète pas, ne le corrige pas, laisse vide s’il est illisible.',
  'TYPE DE DISJONCTEUR (pôles) : regarde les manettes. UNIPOLAIRE (1) : une manette, une position, 120 V. BIPOLAIRE (2) : deux manettes adjacentes de la MÊME colonne (positions n et n+2) reliées par une barre ou une poignée commune, un seul calibre moulé, 240 V (cuisinière 40-50 A, chauffe-eau 30 A, sécheuse 30 A, chauffage, thermopompe, borne de recharge, spa). TRIPOLAIRE (3) : trois manettes reliées (n, n+2, n+4), surtout dans les panneaux triphasés (208/120 V, 600 V) ou les gros appareils. Deux manettes voisines de calibres différents ou non reliées sont deux unipolaires. Les inscriptions « 2P », « 3P », « 2 POLE », « 3 POLE » sont des preuves. Renseigne handle_tie pour chaque disjoncteur de 2 ou 3 pôles et baisse la confiance si tu hésites.',
  'Le calibre est le nombre moulé sur la manette (15, 20, 30, 40…). Repère DDFT (bouton TEST, « GFCI »/« DDFT ») et anti-arc (« AFCI », « CAFCI », témoin).',
  'Les désignations viennent du répertoire collé sur la porte ou d’étiquettes : recopie-les telles quelles (français ou anglais), sans les traduire ni les inventer.',
  'Un fichier récapitulatif (PDF, CSV, texte, tableau) peut remplacer les photos : utilise ses colonnes (position, calibre, désignation).',
  'Ne devine jamais : mets null, une chaîne vide ou une confiance basse quand c’est illisible, et explique tes doutes dans warnings. N’inclus pas les positions que tu ne vois pas.',
  `Familles de produits connues : ${fams}. Choisis la famille seulement si la marque et la gamme correspondent.`,
  'ANCIENS PANNEAUX FEDERAL PIONEER « Stab-Lok » (étiquette « FEDERAL PIONEER Stab-lok », modèle du genre « BE 132-64 », « 1 PHASE 3 WIRE / MONOPHASE 3 FILS ») : famille FP. Les disjoncteurs ont ½ po : un circuit par numéro imprimé le long du panneau (impairs à droite, pairs à gauche, numérotés du bas vers le haut ; 64 circuits pour un « 132-64 »). Utilise les numéros imprimés comme positions. Un disjoncteur bipolaire (manettes reliées, souvent colorées) occupe deux numéros consécutifs d’une même colonne (ex. 1 et 3) ; les disjoncteurs pleine largeur (NA) couvrent plusieurs numéros : déclare-les selon le nombre de manettes reliées et note le doute dans warnings. Le disjoncteur principal séparé en bas n’est pas un circuit : renseigne main_amps. Recopie le modèle imprimé (ex. « BE 132-64 ») dans catalog_number.',
  hint.brand?`Indication de l’utilisateur — marque : ${String(hint.brand).slice(0,60)}.`:'',
  hint.positions?`Indication de l’utilisateur — nombre de positions : ${Number(hint.positions)||''}.`:'',
  hint.note?`Note de l’utilisateur : ${String(hint.note).slice(0,300)}`:'',
  ...previousPrompt(hint),
 ].filter(Boolean).join('\n');
}

// Prépare les fichiers reçus (data URL) pour l'API Responses.
export function toInputParts(files,detail=process.env.OPENAI_IMAGE_DETAIL||'high'){
 if(!Array.isArray(files)||!files.length)throw new HttpError(400,'Ajoutez au moins une photo ou un fichier.');
 if(files.length>MAX_FILES)throw new HttpError(400,`${MAX_FILES} fichiers au maximum par analyse.`);
 let total=0;const parts=[];
 for(const f of files){
  const m=/^data:([a-z0-9.+\/-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(String(f?.data||''));
  if(!m)throw new HttpError(400,'Fichier illisible : '+String(f?.name||'').slice(0,60));
  const type=m[1].toLowerCase(),size=Math.floor(m[2].length*3/4);total+=size;
  if(total>MAX_BYTES)throw new HttpError(413,'Fichiers trop lourds : 3 Mo au total au maximum (les photos sont réduites automatiquement).');
  const name=String(f.name||'fichier').replace(/[^\p{L}\p{N}._ -]/gu,'').slice(0,80)||'fichier';
  if(/^image\/(jpeg|png|webp|gif)$/.test(type))parts.push({type:'input_image',image_url:`data:${type};base64,${m[2]}`,detail:['low','high','original','auto'].includes(detail)?detail:'high'});
  else if(type==='application/pdf')parts.push({type:'input_file',filename:name.endsWith('.pdf')?name:name+'.pdf',file_data:`data:application/pdf;base64,${m[2]}`});
  else if(/^(text\/(plain|csv|tab-separated-values)|application\/json)$/.test(type)){
   const text=Buffer.from(m[2],'base64').toString('utf8').slice(0,60000);
   parts.push({type:'input_text',text:`Contenu du fichier « ${name} » :\n${text}`});
  }
  else throw new HttpError(415,`Type de fichier non pris en charge : ${type}. Utilisez une photo (JPEG, PNG, WebP), un PDF, un CSV ou un fichier texte.`);
 }
 return parts;
}

// Extrait le texte JSON de la réponse brute de l'API Responses.
export function outputText(data){
 if(typeof data?.output_text==='string')return data.output_text;
 for(const item of data?.output||[])for(const c of item.content||[]){
  if(c.type==='refusal')throw new HttpError(422,'L’analyse a été refusée par le modèle : '+String(c.refusal||'').slice(0,200));
  if(c.type==='output_text')return c.text;
 }
 throw new HttpError(502,'Réponse de l’IA vide ou incomplète.');
}

export async function scanPanel({files,hint={},settings={},lite=false},{fetchImpl=fetch,timeoutMs=55000}={}){
 if(lite){
  if(Array.isArray(files)&&files.length>LITE_MAX_FILES)throw new HttpError(400,`Analyse allégée (forfait gratuit) : ${LITE_MAX_FILES} photos au maximum par analyse.`);
  if(Array.isArray(hint.previous)&&hint.previous.length)throw new HttpError(402,'Les photos de précision sont réservées aux forfaits payants.',{quota:true});
 }
 if(!aiConfigured())throw new HttpError(503,'L’analyse par IA n’est pas configurée sur ce serveur (OPENAI_API_KEY manquante).');
 const content=[{type:'input_text',text:scanPrompt(hint)},...toInputParts(files,imageDetail(settings))];
 return runModel({content,schema:SCAN_SCHEMA,schemaName:'panneau_electrique',settings,fetchImpl,timeoutMs});
}

// Appel du modèle avec repli automatique sur les modèles suivants (modèle inexistant ou non autorisé).
// reasoning : effort de réflexion demandé au modèle (ex. {effort:'low'}) ; retiré automatiquement si le modèle le refuse.
async function runModel({content,schema,schemaName,settings={},fetchImpl=fetch,timeoutMs=55000,tools=null,reasoning=null}){
 const order=modelOrder(settings);
 const denied=[];
 const started=Date.now();
 for(const model of order){
  let res,data,withReasoning=!!reasoning;
  for(;;){
   try{
    res=await fetchImpl('https://api.openai.com/v1/responses',{method:'POST',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.OPENAI_API_KEY},
     body:JSON.stringify({model,input:[{role:'user',content}],store:false,...(tools?{tools}:{}),...(withReasoning?{reasoning}:{}),
      text:{format:{type:'json_schema',name:schemaName,strict:true,schema}}}),
     signal:AbortSignal.timeout(Math.max(5000,timeoutMs-(Date.now()-started)))});
   }catch(e){throw new HttpError(504,e?.name==='TimeoutError'?'L’analyse a pris trop de temps. Réessayez avec moins de photos ou des photos plus nettes.':'Service d’IA injoignable. Réessayez dans un instant.');}
   data=await res.json().catch(()=>({}));
   // Modèle qui n'accepte pas le réglage de réflexion : même modèle, sans ce réglage.
   if(!res.ok&&withReasoning&&res.status===400&&/reasoning|effort/i.test(String(data?.error?.param||'')+' '+String(data?.error?.message||''))){
    console.log('openai',model,'sans réglage de réflexion :',String(data?.error?.message||'').slice(0,120));withReasoning=false;continue;
   }
   break;
  }
  if(!res.ok){
   console.error('openai',model,res.status,data?.error?.code,data?.error?.message);
   // Modèle inexistant ou non autorisé pour ce projet OpenAI : on essaie le suivant.
   if(res.status===404||data?.error?.code==='model_not_found'){denied.push(model);deniedAt.set(model,Date.now());continue;}
   if(res.status===429)throw new HttpError(429,'Le service d’IA est très sollicité ou le crédit OpenAI est épuisé. Réessayez dans une minute.');
   if(res.status===401)throw new HttpError(503,'Clé OpenAI invalide : vérifiez la variable OPENAI_API_KEY.');
   throw new HttpError(502,'Le service d’IA n’a pas pu analyser ces fichiers.');
  }
  deniedAt.delete(model);
  console.log('openai ok',model,denied.length?'(repli après : '+denied.join(', ')+')':'',`${Date.now()-started} ms`,`sortie ${data.usage?.output_tokens??'?'} jetons`);
  if(data.status==='incomplete')throw new HttpError(502,'Analyse incomplète : essayez avec moins de photos.');
  let scan;try{scan=JSON.parse(outputText(data));}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(502,'Réponse de l’IA illisible.');}
  return {scan,model,denied,usage:{input:data.usage?.input_tokens||0,output:data.usage?.output_tokens||0}};
 }
 throw new HttpError(503,`Votre projet OpenAI n’a accès à aucun de ces modèles : ${denied.join(', ')}. Autorisez-en un dans platform.openai.com (Settings → Project → Limits → modèles permis), ou choisissez un modèle accessible dans Administration → Intelligence artificielle.`);
}


// ---------- Plaque signalétique d'un appareil : puissance requise ----------
export const NAMEPLATE_SCHEMA={type:'object',additionalProperties:false,
 required:['is_nameplate','name','brand','model','watts','volts','amps','phases','hz','confidence','notes'],
 properties:{
  is_nameplate:{type:'boolean',description:'false si l’image ne montre pas une plaque signalétique ou une étiquette électrique lisible.'},
  name:{type:'string',description:'Nature de l’appareil en français (ex. Sécheuse, Lave-vaisselle, Chauffe-eau, Thermopompe), vide si inconnue.'},
  brand:{type:'string'},model:{type:'string',description:'Numéro de modèle lu sur la plaque.'},
  watts:{...nullable('integer'),description:'Puissance électrique absorbée en watts. Si la plaque donne des kW, convertis. Si elle donne seulement volts et ampères, calcule V × A. null si impossible.'},
  volts:{...nullable('integer'),description:'Tension nominale (120, 208, 240, 347 ou 600), null si illisible.'},
  amps:{...nullable('number'),description:'Intensité nominale en ampères, null si absente.'},
  phases:{type:'string',enum:['','1','3']},
  hz:{...nullable('integer')},
  confidence:{type:'number',description:'Confiance de 0 à 1 dans la puissance retenue.'},
  notes:{type:'string',description:'Doutes, valeur dérivée (ex. calculée à partir de V × A), plusieurs puissances (élément et moteur), en français.'},
 }};
export function nameplatePrompt(){
 return [
  'Tu lis la plaque signalétique électrique d’un appareil (électroménager, chauffage, borne, etc.) au Canada.',
  'Objectif : trouver la puissance électrique requise en watts, la tension et l’intensité. Recopie ce qui est écrit, ne devine jamais.',
  'Si la plaque indique la puissance (W ou kW), utilise-la. Sinon, si elle indique les volts et les ampères, calcule watts = volts × ampères et précise-le dans notes. Pour une plaque triphasée, tiens-en compte (√3).',
  'Si plusieurs puissances sont indiquées (élément chauffant, moteur, total), donne le total ou la plus grande et explique dans notes.',
  'Mets null et une confiance basse quand la valeur est illisible. Réponds en français.',
 ].join('\n');
}
/** Plaque signalétique : une à deux photos. Retourne {scan:{…}, model, usage}. */
export async function scanNameplate({files,settings={}},{fetchImpl=fetch,timeoutMs=45000}={}){
 if(!aiConfigured())throw new HttpError(503,'L’analyse par IA n’est pas configurée sur ce serveur (OPENAI_API_KEY manquante).');
 if(!Array.isArray(files)||files.length<1||files.length>2)throw new HttpError(400,'Fournissez une ou deux photos de la plaque signalétique.');
 const content=[{type:'input_text',text:nameplatePrompt()},...toInputParts(files,imageDetail(settings))];
 return runModel({content,schema:NAMEPLATE_SCHEMA,schemaName:'plaque_signaletique',settings,fetchImpl,timeoutMs});
}

// Test d'accès à un modèle (console d'administration) : petite requête texte, sans image.
export async function testModel(model,{fetchImpl=fetch}={}){
 if(!aiConfigured())return {ok:false,message:'OPENAI_API_KEY manquante.'};
 if(!MODEL_ID.test(model))return {ok:false,message:'Identifiant invalide.'};
 const t=Date.now();
 try{
  const res=await fetchImpl('https://api.openai.com/v1/responses',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.OPENAI_API_KEY},
   body:JSON.stringify({model,input:'Réponds seulement : OK',max_output_tokens:16,store:false}),signal:AbortSignal.timeout(20000)});
  const data=await res.json().catch(()=>({}));
  if(res.ok){deniedAt.delete(model);return {ok:true,ms:Date.now()-t,message:'Accessible'};}
  if(res.status===404||data?.error?.code==='model_not_found'){deniedAt.set(model,Date.now());return {ok:false,status:res.status,message:'Non autorisé pour ce projet OpenAI (ou modèle inexistant).'};}
  if(res.status===401)return {ok:false,status:401,message:'Clé OpenAI invalide.'};
  if(res.status===429)return {ok:false,status:429,message:'Limite atteinte ou crédit épuisé.'};
  return {ok:false,status:res.status,message:String(data?.error?.message||'Erreur '+res.status).slice(0,200)};
 }catch(e){return {ok:false,message:e?.name==='TimeoutError'?'Délai dépassé.':'Service injoignable.'};}
}

// Droits : forfaits payants (abonnement actif hors forfait gratuit), fonction « ai » explicite, ou administrateurs.
// Quota mensuel : features.aiScans si défini, sinon 100 (forfaits Électricien) ou 20 (autres forfaits payants).
export function aiAllowance(e,isAdmin){
 if(isAdmin)return {allowed:true,monthly:null,lite:false};
 const f=e.plan.features||{};
 const paid=e.live&&e.plan.id!=='gratuit';
 if(!(paid||f.ai))return {allowed:false,monthly:0,lite:false};
 return {allowed:true,monthly:Number.isInteger(f.aiScans)?f.aiScans:f.planning?100:20,lite:!!f.aiLite};
}
// Analyse allégée (forfait gratuit) : moins de photos par analyse et pas de photos de précision, pour limiter le coût.
export const LITE_MAX_FILES=3;
/**
 * Coût estimé d'une analyse en dollars US : tokens d'entrée = invite + schéma (~1 650) + photos (~1 000 chacune) ; sortie ~2 500 (+ 500 par photo de plus de 3).
 * Les prix par million de tokens viennent de AI_CATALOG ; null si le modèle n'a pas de prix connu.
 */
export function estimateScanCost({model=DEFAULT_MODEL,photos=3,precision=false,outputTokens=null}={}){
 const m=AI_CATALOG.find(x=>x.id===model);
 if(!m||m.input==null)return null;
 const input=1650+photos*1000+(precision?1300:0);
 const output=outputTokens??2500+Math.max(0,photos-3)*500;
 return {input,output,usd:(input*m.input+output*m.output)/1e6};
}

// ---------- Explication comparative de deux scénarios de disposition (texte seulement, sans photo) ----------
export const EXPLAIN_SCHEMA={type:'object',additionalProperties:false,required:['summary','advantages','cautions'],
 properties:{summary:{type:'string'},advantages:{type:'array',items:{type:'string'}},cautions:{type:'array',items:{type:'string'}}}};
export function explainPrompt(data,lang='fr'){
 return `Tu es un assistant pour électriciens au Québec. On compare deux dispositions d'un panneau électrique résidentiel :
le scénario de base et un scénario optimisé calculé automatiquement (jumelage de disjoncteurs, tri par ampérage, espaces réservés à l'expansion).
Explique en ${lang==='en'?'anglais':'français'} clair et concis, sans inventer de données : (1) un résumé de 2 à 3 phrases, (2) les avantages concrets du scénario optimisé, (3) les points d'attention
(compatibilité des disjoncteurs jumelés avec le modèle de panneau, nombre maximal de circuits, équilibrage L1/L2, repérage à refaire sur le terrain, vérification par un maître électricien).
Ne recommande jamais de contourner le Code. Voici les données (JSON) : ${JSON.stringify(data)}`;
}
export async function explainLayout({data,lang='fr',settings={}},{fetchImpl=fetch,timeoutMs=45000}={}){
 if(!aiConfigured())throw new HttpError(503,'L’IA n’est pas configurée sur ce serveur (OPENAI_API_KEY manquante).');
 return runModel({content:[{type:'input_text',text:explainPrompt(data,lang)}],schema:EXPLAIN_SCHEMA,schemaName:'explication_disposition',settings,fetchImpl,timeoutMs});
}


// ---------- Estimation des coûts d'un panneau (sur demande) : prix en dollars canadiens chez les détaillants ----------
export const STORES=['Home Depot Canada','Rona','Canac','Patrick Morin','Lumen','Guillevin','Westburne','Deschênes'];
const nstr={type:['string','null']};
export const ESTIMATE_SCHEMA={type:'object',additionalProperties:false,required:['items','stores_checked','warnings'],
 properties:{
  items:{type:'array',items:{type:'object',additionalProperties:false,required:['description','qty','unit_low','unit_high','store','url','note','confidence'],
   properties:{description:{type:'string'},qty:{type:'number'},unit_low:{type:'number'},unit_high:{type:'number'},store:nstr,url:nstr,note:nstr,confidence:{type:'string',enum:['high','medium','low']}}}},
  stores_checked:{type:'array',items:{type:'string'}},
  warnings:{type:'array',items:{type:'string'}}}};
export function cleanEstimateInput(input={}){
 const items=(Array.isArray(input.items)?input.items:[]).slice(0,60).map(i=>({description:String(i?.description||'').slice(0,200),qty:Math.max(1,Math.min(999,Number(i?.qty)||1))})).filter(i=>i.description);
 if(!items.length)throw new HttpError(400,'Aucun article à estimer : ajoutez des disjoncteurs au panneau.');
 const c=input.context&&typeof input.context==='object'?input.context:{};
 return {items,context:{family:String(c.family||'').slice(0,80),model:String(c.model||'').slice(0,200),mainAmps:Number(c.mainAmps)||null,positions:Number(c.positions)||null,province:String(c.province||'QC').slice(0,20)}};
}
export function estimatePrompt({items,context},lang='fr',live=true){
 return `Tu estimes le coût du matériel d'un panneau électrique résidentiel au Québec (dollars canadiens, AVANT taxes).
${live?`Utilise la recherche web pour trouver les prix actuels chez : ${STORES.join(', ')}. Les disjoncteurs de marque (Siemens, Square D, Eaton, Murray, GE…) se trouvent souvent chez Home Depot, Rona, Canac, Patrick Morin ; les références spécialisées (jumelés, DDFT, anti-arc, quad) surtout chez les grossistes (Lumen, Guillevin, Westburne, Deschênes).`:'La recherche web est indisponible : donne des fourchettes de prix réalistes selon tes connaissances et mets confidence « low ».'}
Pour CHAQUE article de la liste, retourne : une fourchette de prix unitaire (unit_low, unit_high), le magasin le plus pertinent, l'adresse (url) de la page produit seulement si tu l'as réellement trouvée (sinon null — n'invente JAMAIS d'adresse), une courte note, et un niveau de confiance (high = prix vu en ligne, medium = produit équivalent, low = estimation).
Conserve la même description et la même quantité que la liste. Ajoute dans warnings les points d'attention (prix variables, article vendu seulement en grossiste, compatibilité à vérifier, taxes non incluses). Réponds en ${lang==='en'?'anglais':'français'}.
Contexte du panneau : ${JSON.stringify(context)}.
Articles : ${JSON.stringify(items)}.`;
}
export async function estimateCosts({input,lang='fr',settings={}},{fetchImpl=fetch,timeoutMs=55000}={}){
 if(!aiConfigured())throw new HttpError(503,'L’IA n’est pas configurée sur ce serveur (OPENAI_API_KEY manquante).');
 const clean=cleanEstimateInput(input);
 const started=Date.now();
 try{
  const r=await runModel({content:[{type:'input_text',text:estimatePrompt(clean,lang,true)}],schema:ESTIMATE_SCHEMA,schemaName:'estimation_couts',settings,fetchImpl,timeoutMs:Math.max(15000,timeoutMs-8000),tools:[{type:'web_search'}]});
  return {...r,live:true,input:clean};
 }catch(e){
  // Recherche web non disponible pour ce modèle / ce projet : estimation générale, clairement signalée.
  if(e.status===429||e.status===401||e.status===504||e.status===503)throw e;
  const left=timeoutMs-(Date.now()-started);if(left<8000)throw e;
  const r=await runModel({content:[{type:'input_text',text:estimatePrompt(clean,lang,false)}],schema:ESTIMATE_SCHEMA,schemaName:'estimation_couts',settings,fetchImpl,timeoutMs:left});
  return {...r,live:false,input:clean};
 }
}


// ---------- Réalité augmentée : repérage des disjoncteurs sur une photo de la caméra ----------
// Le modèle donne la position (numéro) et le centre de chaque disjoncteur visible, en coordonnées 0–1000 de l'image.
// Le navigateur en tire la perspective (homographie) qui pose la grille enregistrée du panneau sur l'image.
const PT={type:'object',additionalProperties:false,required:['x','y'],properties:{x:{type:'number',description:'0 = bord gauche, 1000 = bord droit de l’image.'},y:{type:'number',description:'0 = haut, 1000 = bas de l’image.'}}};
export const LOCATE_SCHEMA={type:'object',additionalProperties:false,required:['is_panel','zone','breakers','confidence','warnings'],
 properties:{
  is_panel:{type:'boolean',description:'Vrai si la photo montre les disjoncteurs d’un panneau électrique.'},
  zone:{type:'object',additionalProperties:false,required:['found','top_left','top_right','bottom_right','bottom_left','top_position','bottom_position'],
   description:'Rectangle (déformé par la perspective) qui entoure les rangées de disjoncteurs VISIBLES, des deux colonnes, bords extérieurs compris.',
   properties:{found:{type:'boolean'},top_left:PT,top_right:PT,bottom_right:PT,bottom_left:PT,
    top_position:{type:['integer','null'],description:'Numéro impair (colonne gauche) de la rangée du haut de la zone.'},
    bottom_position:{type:['integer','null'],description:'Numéro impair (colonne gauche) de la rangée du bas de la zone.'}}},
  breakers:{type:'array',items:{type:'object',additionalProperties:false,required:['position','half','poles','spans_next','x','y','confidence'],
   properties:{
    position:{type:'integer',description:'Première position occupée (impairs à gauche 1,3,5… de haut en bas ; pairs à droite).'},
    half:{type:'string',enum:['','A','B'],description:'Demi-disjoncteur d’un jumelé : A en haut, B en bas. Vide sinon.'},
    poles:{type:'integer',enum:[1,2,3]},
    spans_next:{type:'boolean',description:'Vrai si le disjoncteur occupe aussi le demi-emplacement suivant (ex. 5B et 7A).'},
    x:{type:'number',description:'Centre du disjoncteur (sa manette), 0–1000 de gauche à droite.'},
    y:{type:'number',description:'Centre du disjoncteur (sa manette), 0–1000 de haut en bas.'},
    confidence:{type:'number'}}}},
  confidence:{type:'number',description:'Confiance globale de 0 à 1.'},
  warnings:{type:'array',items:{type:'string'},description:'Doutes, en français.'},
 }};
// Disposition enregistrée, envoyée par le navigateur : nettoyée et réduite au nécessaire.
export function cleanLayout(input={}){
 const positions=Number.isInteger(input.positions)&&input.positions>=2&&input.positions<=84?input.positions:null;
 if(!positions)throw new HttpError(400,'Disposition du panneau invalide.');
 const breakers=(Array.isArray(input.breakers)?input.breakers:[]).slice(0,170).map(b=>({
  pos:String(b?.pos||'').slice(0,12),amps:Number.isInteger(b?.amps)?b.amps:null,format:['single','double','triple','tandem','pair'].includes(b?.format)?b.format:'single',
  label:String(b?.label||'').replace(/\s+/g,' ').slice(0,40),vacant:b?.vacant===true})).filter(b=>b.pos);
 return {positions,brand:String(input.brand||'').slice(0,60),model:String(input.model||'').slice(0,80),breakers};
}
export function locatePrompt(layout){
 return [
  'Tu aides un électricien au Québec à superposer, en réalité augmentée, la grille enregistrée d’un panneau électrique sur une photo prise avec son téléphone.',
  'Réponds vite : il suffit de 8 à 14 disjoncteurs VISIBLES bien répartis (le plus haut et le plus bas de chaque colonne, puis quelques-uns au milieu), choisis parmi les plus nets. Donne pour chacun sa position (numéro) et le centre de sa manette, en coordonnées normalisées : x de 0 (bord gauche) à 1000 (bord droit), y de 0 (haut) à 1000 (bas) de l’image telle que reçue.',
  'Numérotation : positions impaires dans la colonne de gauche (1, 3, 5… de haut en bas), paires à droite (2, 4, 6…), sauf si d’autres numéros sont imprimés sur le panneau (ils ont alors priorité). Un bipolaire occupe n et n+2 : donne sa première position et poles 2 ; son centre est entre les deux manettes. Un jumelé : deux entrées, half A (haut) et B (bas).',
  'Sers-toi de la disposition enregistrée ci-dessous (formats, calibres, espaces vides) pour savoir quelle rangée correspond à quelle position : compte les rangées depuis le haut de la zone des disjoncteurs et vérifie avec les bipolaires, les calibres lisibles et les obturateurs. Si une partie du panneau est hors de la photo ou cachée (main, porte, reflet), ne donne que ce que tu vois.',
  'Donne aussi la zone : les 4 coins de la zone des rangées visibles (les deux colonnes ensemble, bords extérieurs), et le numéro impair de sa rangée du haut et de sa rangée du bas.',
  'Sois précis sur les coordonnées : elles servent à aligner la grille au pixel près. Ne devine pas : omets un disjoncteur incertain et explique tes doutes dans warnings. is_panel à false si ce n’est pas un panneau.',
  'Disposition enregistrée (JSON) : '+JSON.stringify(layout),
 ].join('\n');
}
/** Photo de la caméra (data URL JPEG) + disposition enregistrée → {scan, model, usage}. */
export async function locateBreakers({image,layout,settings={}},{fetchImpl=fetch,timeoutMs=50000}={}){
 if(!aiConfigured())throw new HttpError(503,'L’analyse par IA n’est pas configurée sur ce serveur (OPENAI_API_KEY manquante).');
 const clean=cleanLayout(layout);
 const parts=toInputParts([{name:'camera.jpg',data:image}],imageDetail(settings));
 if(parts[0]?.type!=='input_image')throw new HttpError(415,'Envoyez une image de la caméra.');
 const out=await runModel({content:[{type:'input_text',text:locatePrompt(clean)},...parts],schema:LOCATE_SCHEMA,schemaName:'reperage_disjoncteurs',settings,fetchImpl,timeoutMs,reasoning:{effort:'low'}});
 out.scan=cleanLocate(out.scan,clean.positions);
 return out;
}
const coord=v=>Math.max(0,Math.min(1000,Number(v)||0));
const cpt=p=>({x:coord(p?.x),y:coord(p?.y)});
export function cleanLocate(s={},positions=84){
 const z=s.zone||{};
 const okPos=v=>Number.isInteger(v)&&v>=1&&v<=positions?v:null;
 return {
  is_panel:s.is_panel!==false,
  zone:{found:z.found===true,top_left:cpt(z.top_left),top_right:cpt(z.top_right),bottom_right:cpt(z.bottom_right),bottom_left:cpt(z.bottom_left),top_position:okPos(z.top_position),bottom_position:okPos(z.bottom_position)},
  breakers:(Array.isArray(s.breakers)?s.breakers:[]).slice(0,170).filter(b=>Number.isInteger(b?.position)&&b.position>=1&&b.position<=positions).map(b=>({
   position:b.position,half:b.half==='A'||b.half==='B'?b.half:'',poles:[1,2,3].includes(b.poles)?b.poles:1,spans_next:b.spans_next===true,
   x:coord(b.x),y:coord(b.y),confidence:Math.max(0,Math.min(1,Number(b.confidence)||0))})),
  confidence:Math.max(0,Math.min(1,Number(s.confidence)||0)),
  warnings:(Array.isArray(s.warnings)?s.warnings:[]).slice(0,8).map(w=>String(w).slice(0,200)),
 };
}
