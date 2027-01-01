// Conversion d'une lecture par IA (photo ou fichier récapitulatif) en panneau Disjonio.
// Partagé navigateur / serveur : le serveur produit la proposition, le navigateur la construit
// pas à pas et la fait confirmer avant la création.
import {blank,reshape,validate,ampsList,protections,voltages,MIN_POSITIONS,MAX_POSITIONS,sortCircuits,slotPos,nextSlot,isLinkedPair,groupCircuits,suggestLinks} from './model.js';
import {FAMILY_IDS,FAMILIES} from './catalog.js';

export const AI_CONFIDENT=0.75;
const clampPositions=n=>{n=Math.max(MIN_POSITIONS,Math.min(MAX_POSITIONS,Math.ceil(n||0)));return n%2?n+1:n;};
// Calibre lu ramené au calibre normalisé le plus proche (écart de 5 A au plus).
export function snapAmps(a){
 if(a==null||!isFinite(a))return null;
 let best=null;for(const v of ampsList)if(best==null||Math.abs(v-a)<Math.abs(best-a))best=v;
 return Math.abs(best-a)<=5?best:null;
}
const str=(v,max)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
// Désignations de charges de 240 V (normalement sur un bipolaire).
export const B240=/cuisini|poêle|poele|sécheuse|secheuse|chauffe-eau|chauffage|plinthe|thermopompe|climatis|borne|recharge|spa\b|piscine|range|dryer|water heater|heater|\bEV\b|induction/i;
const normLabel=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Mots d'un circuit de 120 V (prises, éclairage, petits appareils) : une désignation qui en contient n'est pas la suite d'une charge de 240 V.
const LOAD120=/prise|\bpris\b|\b[ée]cl|lumi|[ée]clairage|frig|r[ée]frig|comptoir|lave|micro|cong[ée]l|laveuse|t[ée]l[ée]|ordi|bureau/i;
const HEAT240=/chauff|r[ée]servoir|eau chaude|plinthe|thermopompe|climatis|air clim|s[ée]cheuse|cuisini|po[êe]le|four\b|borne|spa\b|piscine/i;
// Désignation utile : « illisible », « ? »… ne comptent pas comme une désignation.
const PLACEHOLDER=/^(illisible|illegible|unreadable|\?+|-+|n\/?a|inconnu|unknown)$/i;
const labelOf=b=>{const t=b.label_source==='none'?'':str(b.label,100);return PLACEHOLDER.test(t)?'':t;};
/**
 * Demi-emplacement seul : l'IA a noté half A ou B pour un disjoncteur, mais rien d'autre n'est lu à cette position
 * (souvent parce que le répertoire a une ligne A et une ligne B par numéro). Un jumelé a deux moitiés : un
 * disjoncteur seul sur sa position est traité comme pleine position, ce qui permet ensuite de retrouver un bipolaire.
 * Les demi-disjoncteurs à cheval (spans_next) gardent leur moitié. Modifie `breakers` sur place.
 */
export function promoteLoneHalves(breakers,warnings=[]){
 const lone=[];
 for(const b of breakers){
  if(!b.half||b.spans_next===true||b.poles!==1)continue;
  const others=breakers.filter(x=>x!==b&&x.position===b.position);
  // Moitié occupée par le second demi-emplacement d'un voisin à cheval (ex. 5B + 7A) : c'est un vrai demi-disjoncteur.
  const straddled=breakers.some(x=>x.spans_next===true&&x.half==='B'&&x.position+2===b.position&&b.half==='A');
  // Deux moitiés seules voisines à cheval (ex. 9B et 11A) avec la même désignation : sans doute un seul disjoncteur
  // sur deux demi-emplacements, proposé au regroupement à la confirmation ; on les laisse en moitiés.
  const twin=breakers.find(x=>x!==b&&x.poles===1&&x.half&&(b.half==='B'?x.half==='A'&&x.position===b.position+2:x.half==='B'&&x.position===b.position-2));
  const twinAlone=twin&&!breakers.some(y=>y!==twin&&y.position===twin.position);
  if(others.length||straddled||(twinAlone&&labelOf(twin)&&normLabel(labelOf(twin))===normLabel(labelOf(b))))continue;
  b.half='';lone.push(b.position);
 }
 if(lone.length)warnings.push(`Position${lone.length>1?'s':''} ${lone.join(', ')} : une seule moitié lue, traitée comme un disjoncteur pleine position. À vérifier sur le panneau (jumelé ou non).`);
 return breakers;
}
/**
 * Bipolaire lu comme deux unipolaires : deux disjoncteurs pleine position aux numéros n et n+2 de la même colonne,
 * même calibre (ou un seul calibre lu), et l'un de ces indices : manettes reliées ; second pôle sans désignation propre
 * (ou la même) avec un calibre de 25 A et plus ou une charge de 240 V ; désignation écrite sur deux lignes du répertoire
 * (ex. « Chauff » + « eau », « Réservoir » + « eau chaude ») qui forme une charge de 240 V.
 * Les deux lectures sont fusionnées en un bipolaire à confirmer. Modifie `breakers` sur place.
 */
export function mergeSplitPoles(breakers,warnings=[]){
 const single=b=>!b.half&&b.poles===1&&!b._pole2;
 for(const a of breakers){
  if(!single(a))continue;
  const b=breakers.find(x=>x!==a&&single(x)&&x.position===a.position+2);
  if(!b||a.amps!=null&&b.amps!=null&&a.amps!==b.amps)continue;
  if(a.handle_tie==='separate'||b.handle_tie==='separate')continue;
  const amps=a.amps??b.amps;
  const la=labelOf(a),lb=labelOf(b);
  const tied=a.handle_tie==='common'||b.handle_tie==='common';
  const sameOrEmpty=!lb||!la||normLabel(la)===normLabel(lb);
  const joined=sameOrEmpty?(la||lb):`${la} ${lb}`;
  const heavy=amps>=25||B240.test(joined)||HEAT240.test(joined);
  // Sans aucun calibre lu, il faut au moins une désignation de charge de 240 V ou des manettes reliées.
  if(amps==null&&!tied&&!(B240.test(joined)||HEAT240.test(joined)))continue;
  // Deux désignations différentes : la seconde doit être la suite de la première (ni un circuit de 120 V,
  // ni une autre charge de 240 V complète comme « Sécheuse » ou « Chauffe-eau »).
  const continuation=!sameOrEmpty&&!LOAD120.test(la)&&!LOAD120.test(lb)&&!B240.test(lb)&&(amps>=25||HEAT240.test(joined));
  if(!(tied||(sameOrEmpty&&heavy)||continuation))continue;
  const src=la?a:b;
  Object.assign(a,{poles:2,handle_tie:'common',amps,label:joined.slice(0,100),label_source:joined?src.label_source:'none',
   confidence:Math.min(typeof a.confidence==='number'?a.confidence:0.5,typeof b.confidence==='number'?b.confidence:0.5,0.7)});
  b._pole2=true;
  warnings.push(`Positions ${a.position} et ${b.position} : deux pôles${amps?' de '+amps+' A':''} lus séparément, regroupés en un bipolaire${joined?' « '+joined.slice(0,60)+' »':''}. À vérifier sur le panneau.`);
 }
 for(let i=breakers.length-1;i>=0;i--)if(breakers[i]._pole2)breakers.splice(i,1);
 return breakers;
}

/**
 * scan : objet renvoyé par le modèle (voir api/_lib/ai.js, SCAN_SCHEMA).
 * Retourne {meta, positions, circuits, review:{[circuitId]:{confidence,source}}, steps:[...], warnings:[...]}
 * steps : ordre de construction (un pas par disjoncteur), utilisé pour l'animation.
 */
export function scanToPanel(scan={}){
 const warnings=[...(Array.isArray(scan.warnings)?scan.warnings.map(w=>str(w,200)).filter(Boolean):[])];
 const breakers=(Array.isArray(scan.breakers)?scan.breakers:[]).filter(b=>Number.isInteger(b?.position)&&b.position>=1&&b.position<=MAX_POSITIONS)
  .map(b=>({...b,poles:[1,2,3].includes(b.poles)?b.poles:1,half:b.half==='A'||b.half==='B'?b.half:''}))
  // Bipolaire ou tripolaire pleine hauteur noté avec un demi-emplacement (bande A/B imprimée, ex. Siemens EQ) :
  // on garde le multipolaire. Seul un demi-disjoncteur à cheval (nB + n+2 A, spans_next) garde sa moitié.
  .map(b=>b.poles>1&&b.half&&!(b.half==='B'&&b.spans_next===true)?{...b,half:'',spans_next:false}:b)
  .sort((a,b)=>a.position-b.position||(a.half<b.half?-1:1));
 promoteLoneHalves(breakers,warnings);
 mergeSplitPoles(breakers,warnings);
 const highest=Math.max(0,...breakers.map(b=>b.position+(b.poles-1)*2),...(scan.empty_positions||[]).filter(Number.isInteger));
 let positions=clampPositions(Math.max(Number.isInteger(scan.positions)?scan.positions:0,highest,MIN_POSITIONS));
 if(Number.isInteger(scan.positions)&&scan.positions<highest)warnings.push(`Le nombre de positions lu (${scan.positions}) est inférieur à la position la plus haute (${highest}) : ${positions} positions retenues.`);
 let circuits=blank(positions);
 const review={},steps=[];
 const idAt=(slot)=>circuits.find(c=>c.slots.includes(slot))?.id;
 for(const b of breakers){
  const n=b.position;
  // 2e demi-emplacement d'un disjoncteur déjà groupé (déclaré avec spans_next) : rien à refaire.
  const owner=b.half&&circuits.find(c=>c.slots.includes(`${n}${b.half}`));
  if(owner&&review[owner.id]&&isLinkedPair(owner))continue;
  try{
   let id=idAt(`${n}${b.half||'A'}`);
   if(!id)throw Error('position introuvable');
   // Position déjà occupée par un disjoncteur lu précédemment (ex. 2e pôle d'un bipolaire).
   const cur=circuits.find(c=>c.id===id);
   // Second pôle d'un multipolaire déjà placé, redéclaré par l'IA avec le même calibre : rien à ajouter.
   if(review[id]&&!b.half&&slotPos(cur.slots[0])!==n&&new Set(cur.slots.map(slotPos)).size>1&&(b.amps==null||snapAmps(b.amps)===cur.amps))continue;
   if(review[id]&&!(b.half&&cur.slots.length===2)||slotPos(cur.slots[0])!==n)throw Error(`position déjà occupée par le circuit ${cur.label||cur.id}`);
   if(b.half){circuits=reshape(circuits,id,'tandem',positions);id=idAt(`${n}${b.half}`);}
   else if(b.poles>1)circuits=reshape(circuits,id,b.poles===2?'double':'triple',positions);
   let conf=typeof b.confidence==='number'?Math.max(0,Math.min(1,b.confidence)):0.5;
   // Multipolaire dont les manettes ne sont pas reliées : sans doute des unipolaires séparés.
   if(b.poles>1&&b.handle_tie==='separate'){warnings.push(`Position ${n} : ${b.poles===2?'bipolaire':'tripolaire'} déclaré, mais les manettes ne semblent pas reliées : vérifiez s’il s’agit de ${b.poles} unipolaires distincts.`);conf=Math.min(conf,0.55);}
   else if(b.poles>1&&b.handle_tie==='unknown')conf=Math.min(conf,0.7);
   const label=b.label_source==='none'?'':str(b.label,100);
   const amps=snapAmps(b.amps);
   if(b.amps!=null&&amps==null)warnings.push(`Position ${n} : calibre lu (${b.amps} A) non standard, à vérifier.`);
   circuits=circuits.map(c=>c.id!==id?c:{...c,label,amps,
    status:label&&conf>=AI_CONFIDENT?'Identifié':'À confirmer',
    ...(protections.includes(b.protection)?{protection:b.protection}:{}),
    notes:`Relevé assisté par IA (confiance ${Math.round(conf*100)} %${label?', étiquette lue sur '+(b.label_source==='directory'?'le répertoire':'le disjoncteur'):''}).`});
   review[id]={confidence:conf,source:b.label_source||'none'};
   steps.push(id);
   // Disjoncteur sur deux demi-emplacements consécutifs (ex. chauffage 25 A sur 5B + 7A).
   if(b.half&&b.spans_next===true){
    const nx=nextSlot(`${n}${b.half}`);
    let other=circuits.find(c=>c.slots.includes(nx));
    // Position voisine encore entière (nA + nB) : on la sépare en demi-emplacements pour pouvoir en prendre la moitié.
    if(other&&other.slots.length===2&&slotPos(other.slots[0])===slotPos(other.slots[1])&&!review[other.id]){circuits=reshape(circuits,other.id,'tandem',positions);other=circuits.find(c=>c.slots.includes(nx));}
    if(other&&other.slots.length===1&&!review[other.id]){
     circuits=groupCircuits(circuits,id,other.id,positions);
     warnings.push(`Disjoncteur ${amps?amps+' A':''}${label?' « '+label+' »':''} sur deux emplacements (${n}${b.half} + ${nx}) : à vérifier sur le panneau.`);
    }else warnings.push(`Position ${n}${b.half} : l’IA indique un disjoncteur sur deux emplacements, mais ${nx} est déjà occupé ou introuvable.`);
   }
  }catch(e){
   warnings.push(`Position ${n}${b.half||''} : disjoncteur ignoré (${e.message.replace(/\.$/,'')}).`);
  }
 }
 // Charges de 240 V lues comme unipolaires : probablement un bipolaire mal vu.
 for(const c of circuits){
  if(c.slots.length===2&&slotPos(c.slots[0])===slotPos(c.slots[1])&&c.label&&B240.test(c.label)&&(c.amps||0)>=25&&review[c.id])
   warnings.push(`Position ${slotPos(c.slots[0])} : « ${c.label} » (${c.amps} A) est lu comme unipolaire, mais ce type de charge est normalement sur un bipolaire (positions ${slotPos(c.slots[0])} et ${slotPos(c.slots[0])+2}). À vérifier sur le panneau.`);
 }
 for(const n of (scan.empty_positions||[]).filter(Number.isInteger)){
  const c=circuits.find(x=>x.slots.length===2&&slotPos(x.slots[0])===n&&!x.label&&x.amps==null);
  if(c){circuits=circuits.map(x=>x===c?{...x,status:'Libre',vacant:true}:x);steps.push(c.id);}
 }
 circuits=validate(sortCircuits(circuits),{positions});
 const links=suggestLinks(circuits);
 for(const l of links)warnings.push(`Emplacements ${l.slots[0]} et ${l.slots[1]} : même calibre (${l.amps} A) et même désignation « ${l.label} ». Un seul disjoncteur sur deux emplacements ? Vous pouvez les grouper à la confirmation.`);
 const family=FAMILY_IDS.includes(scan.family)?scan.family:'';
 const mainAmps=Number.isInteger(scan.main_amps)&&scan.main_amps>=15&&scan.main_amps<=1200?scan.main_amps:null;
 const kind=scan.panel_kind==='Sous-panneau'?'Sous-panneau':'Principal';
 const meta={
  name:kind==='Principal'?'Panneau principal':'Sous-panneau',
  tag:'',kind,location:'',
  details:{brand:str(scan.brand,60)||(family?FAMILIES[family].brand:''),model:str(scan.series,60),mainAmps,
   voltage:voltages.includes(scan.voltage)?scan.voltage:voltages[0],family,
   notes:str([scan.catalog_number&&'N° de catalogue lu : '+scan.catalog_number,scan.summary].filter(Boolean).join(' — '),2000)},
 };
 return {meta,positions,circuits,review,steps,warnings,links,confidence:typeof scan.confidence==='number'?scan.confidence:null};
}
