// Carte mentale de la hiérarchie d'alimentation : site → panneaux principaux → sous-panneaux → …
// Les boîtes s'ajustent à leur texte (aucun titre tronqué) ; la carte se déplace au doigt ou à la souris et se zoome.
import {h} from './dom.js';
import {icon} from './icons.js';
import {feedForest} from '../model.js';

const NS='http://www.w3.org/2000/svg';
const plural=(n,one,many)=>`${n} ${n>1?many:one}`;
const locality=s=>[s.city,s.province].filter(Boolean).join(', ');
const fedFrom=p=>p.fedFrom??p.details?.fedFrom??'';
const fedCircuit=p=>p.fedFromCircuit??p.details?.fedFromCircuit??'';
const mainAmps=p=>p.mainAmps??p.details?.mainAmps??null;
// Marque, modèle et nombre de positions : distinguent deux panneaux du même nom.
const equip=p=>[[p.brand??p.details?.brand,p.model??p.details?.model].filter(Boolean).join(' '),p.positions?p.positions+' pos.':''].filter(Boolean).join(' · ');
const progressOf=p=>p.progress??p.stats?.progress??null;

// ---------- Contenu des boîtes ----------
function panelBox(p){
 const circ=fedCircuit(p),amps=p.feedAmps;
 const info=[p.kind,mainAmps(p)?mainAmps(p)+' A':''].filter(Boolean).join(' · ');
 const pr=progressOf(p);
 return h('a',{class:'mm-node mm-panel'+(p.kind==='Principal'?' principal':''),href:'#/panneaux/'+p.id},
  h('span',{class:'mm-title'},p.tag?h('span',{class:'badge tag',text:p.tag}):null,h('b',{text:p.name})),
  info&&h('span',{class:'mm-line',text:info}),
  equip(p)&&h('span',{class:'mm-line',text:equip(p)}),
  fedFrom(p)&&(circ||amps)?h('span',{class:'mm-line mm-ico mm-feed'},icon('zap',13),h('span',{},h('span',{text:'Circuit '+(circ||'?')}),amps?' · '+amps+' A':'')):null,
  p.location?h('span',{class:'mm-line mm-ico'},icon('pin',13),h('span',{text:p.location})):null,
  pr!=null&&pr<100?h('span',{class:'mm-prog','aria-label':`Avancement ${pr} %`},h('i',{style:{width:Math.max(pr,2)+'%'}})):null);
}
function siteBox(s,{link}){
 const n=s.panels.length;
 return h(link?'a':'div',{class:'mm-node mm-site',...(link?{href:'#/sites/'+s.id}:{})},
  h('span',{class:'mm-title'},icon('house',16),h('b',{text:s.name})),
  h('span',{class:'mm-line'},locality(s)?h('span',{text:locality(s)}):null,locality(s)?' · ':null,h('span',{text:plural(n,'panneau','panneaux')})),
  s.shared?h('span',{class:'mm-line mm-ico'},icon('users',13),h('span',{text:'Partagé par '+s.shared.by})):null);
}
const panelTree=t=>({el:panelBox(t.panel),children:t.children.map(panelTree)});
function siteTree(s,opts){
 const kids=feedForest(s.panels).map(panelTree);
 if(!kids.length)kids.push({el:h('div',{class:'mm-node mm-empty',text:'Aucun panneau'}),children:[]});
 return {el:siteBox(s,opts),children:kids,site:true};
}

// ---------- Mise en page (arbre de gauche à droite) ----------
const count=n=>n.children.reduce((a,c)=>a+1+count(c),0);
function place(root,{pad,gap,vgap}){
 const colW=[],visible=[];
 const measure=(n,d)=>{n.depth=d;n.w=n.el.offsetWidth;n.h=n.el.offsetHeight;colW[d]=Math.max(colW[d]||0,n.w);visible.push(n);if(!n.collapsed)n.children.forEach(c=>measure(c,d+1));};
 measure(root,0);
 const colX=[pad];for(let d=1;d<colW.length;d++)colX[d]=colX[d-1]+colW[d-1]+gap;
 const bottom=[];let y=pad;
 const shift=(n,dy)=>{n.y+=dy;if(!n.collapsed)n.children.forEach(c=>shift(c,dy));};
 const mark=n=>{bottom[n.depth]=Math.max(bottom[n.depth]??-Infinity,n.y+n.h);if(!n.collapsed)n.children.forEach(mark);};
 const lay=n=>{
  n.x=colX[n.depth];
  const kids=n.collapsed?[]:n.children;
  const floor=bottom[n.depth]==null?pad:bottom[n.depth]+vgap;
  if(!kids.length){n.y=Math.max(y,floor);y=n.y+n.h+vgap;bottom[n.depth]=n.y+n.h;return;}
  kids.forEach(lay);
  const a=kids[0],b=kids[kids.length-1];
  n.y=(a.y+a.h/2+b.y+b.h/2)/2-n.h/2;
  // Boîte parente plus haute que ses enfants : on descend tout le sous-arbre au lieu de chevaucher la boîte au-dessus.
  if(n.y<floor){const dy=floor-n.y;shift(n,dy);y+=dy;}
  mark(n);
  y=Math.max(y,n.y+n.h+vgap);
 };
 lay(root);
 const W=colX[colW.length-1]+colW[colW.length-1]+pad;
 const H=Math.max(...visible.map(n=>n.y+n.h))+pad;
 return {W,H,visible};
}

// Téléphone : arbre indenté de haut en bas (chaque niveau décalé vers la droite), qui tient toujours dans la largeur
// de l'écran sans réduire le texte ; les boîtes prennent la largeur restante et leur texte passe à la ligne.
function placeOutline(root,{pad,indent,vgap,width}){
 const visible=[];
 const walk=(n,d)=>{n.depth=d;n.x=pad+d*indent;n.el.style.maxWidth=Math.max(120,width-n.x-pad-(n.el.classList.contains('has-fold')?14:0))+'px';visible.push(n);if(!n.collapsed)n.children.forEach(c=>walk(c,d+1));};
 walk(root,0);
 let y=pad;for(const n of visible){n.w=n.el.offsetWidth;n.h=n.el.offsetHeight;n.y=y;y+=n.h+vgap;}
 return {W:Math.max(...visible.map(n=>n.x+n.w+(n.el.classList.contains('has-fold')?14:0)))+pad,H:y-vgap+pad,visible};
}

/** sites : [{id,name,city,province,shared,panels:[{id,name,tag,kind,location,fedFrom,fedFromCircuit,feedAmps,mainAmps,progress}]}]
 *  single : carte d'un seul site (le site est la racine). */
export function mindMap(sites,{single=false}={}){
 const root=single?siteTree(sites[0],{link:false}):{el:h('div',{class:'mm-node mm-root'},h('span',{class:'mm-title'},icon('zap',16),h('b',{text:'Mes sites'})),h('span',{class:'mm-line',text:plural(sites.length,'site','sites')})),children:sites.map(s=>siteTree(s,{link:true}))};
 const all=[];const collect=n=>{all.push(n);n.children.forEach(collect);};collect(root);
 const stage=h('div',{class:'mm-stage'});
 const svg=document.createElementNS(NS,'svg');svg.setAttribute('class','mm-links');svg.setAttribute('aria-hidden','true');
 stage.append(svg,...all.map(n=>n.el));
 const sizer=h('div',{class:'mm-sizer'},stage);
 const viewport=h('div',{class:'mm-viewport',tabindex:'0','aria-label':'Carte de la hiérarchie d’alimentation (faites glisser pour vous déplacer)'},sizer);
 let scale=1,auto=true,lay=null;
 const small=()=>viewport.clientWidth<640;
 // Replier / déplier une branche (bouton rond au bord droit de la boîte).
 const folds=new Map();
 for(const n of all)if(n!==root&&n.children.some(c=>!c.el.classList.contains('mm-empty'))){
  const b=h('button',{type:'button',class:'mm-fold','data-no-icon':'',onclick:e=>{e.stopPropagation();n.collapsed=!n.collapsed;draw();}});
  folds.set(n,b);stage.append(b);n.el.classList.add('has-fold');
 }
 function hideAll(n,hide){for(const c of n.children){c.el.hidden=hide;folds.get(c)&&(folds.get(c).hidden=hide);hideAll(c,hide||c.collapsed);}}
 function draw(){
  if(!viewport.isConnected||!viewport.clientWidth)return;
  hideAll(root,false);for(const n of all)if(n.collapsed)hideAll(n,true);
  const narrow=viewport.clientWidth<560;
  stage.classList.toggle('compact',small());box.classList.toggle('outline',narrow);tools.hidden=narrow;
  if(narrow){lay=placeOutline(root,{pad:10,indent:22,vgap:8,width:viewport.clientWidth-2});lay.outline=true;}
  else{for(const n of all)n.el.style.maxWidth='';lay=place(root,small()?{pad:12,gap:34,vgap:10}:{pad:20,gap:56,vgap:14});}
  for(const n of lay.visible){n.el.style.left=n.x+'px';n.el.style.top=n.y+'px';}
  svg.setAttribute('width',lay.W);svg.setAttribute('height',lay.H);svg.setAttribute('viewBox',`0 0 ${lay.W} ${lay.H}`);
  svg.replaceChildren(...lay.visible.filter(n=>!n.collapsed).flatMap(n=>n.children.map(c=>{
   const p=document.createElementNS(NS,'path');
   if(lay.outline){const lx=n.x+10,y2=c.y+Math.min(c.h/2,18);p.setAttribute('d',`M${lx} ${n.y+n.h}V${y2-6}Q${lx} ${y2} ${lx+6} ${y2}H${c.x}`);}
   else{const x1=n.x+n.w,y1=n.y+n.h/2,x2=c.x,y2=c.y+c.h/2,mx=(x1+x2)/2;p.setAttribute('d',`M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`);}
   p.setAttribute('class',c.site?'site':c.el.classList.contains('principal')?'principal':'');return p;})));
  for(const [n,b] of folds){if(b.hidden)continue;const k=count(n);b.style.left=(n.x+n.w-13)+'px';b.style.top=(lay.outline?n.y+Math.min(n.h/2,18)-13:n.y+n.h/2-13)+'px';
   b.replaceChildren(n.collapsed?h('span',{text:'+'+k}):h('span',{text:'−'}));b.classList.toggle('closed',!!n.collapsed);
   b.setAttribute('aria-expanded',String(!n.collapsed));b.setAttribute('aria-label',(n.collapsed?'Déplier':'Replier')+` (${plural(k,'élément','éléments')})`);}
  if(narrow){auto=true;scale=1;}else if(auto)scale=fitScale();
  zoom(scale,false);
 }
 const fitScale=()=>{if(!lay)return 1;const f=(viewport.clientWidth-2)/lay.W;return Math.min(1,Math.max(small()?0.85:0.5,f));};
 const pct=h('span',{class:'mm-pct'});
 function zoom(s,manual=true){
  if(!lay)return;if(manual)auto=false;
  const cx=viewport.scrollLeft+viewport.clientWidth/2,cy=viewport.scrollTop+viewport.clientHeight/2,old=scale;
  scale=Math.min(1.6,Math.max(0.3,s));
  stage.style.width=lay.W+'px';stage.style.height=lay.H+'px';stage.style.transform=`scale(${scale})`;
  sizer.style.width=lay.W*scale+'px';sizer.style.height=lay.H*scale+'px';
  pct.textContent=Math.round(scale*100)+' %';
  if(manual){viewport.scrollLeft=cx*scale/old-viewport.clientWidth/2;viewport.scrollTop=cy*scale/old-viewport.clientHeight/2;}
 }
 // Déplacement à la souris (au doigt, le défilement natif suffit).
 let drag=null;
 viewport.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('.mm-node,.mm-fold'))return;drag={x:e.clientX,y:e.clientY,l:viewport.scrollLeft,t:viewport.scrollTop};viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');});
 viewport.addEventListener('pointermove',e=>{if(!drag)return;viewport.scrollLeft=drag.l-(e.clientX-drag.x);viewport.scrollTop=drag.t-(e.clientY-drag.y);});
 const end=()=>{drag=null;viewport.classList.remove('dragging');};
 viewport.addEventListener('pointerup',end);viewport.addEventListener('pointercancel',end);
 viewport.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();zoom(scale*(e.deltaY<0?1.1:0.9));},{passive:false});
 const btn=(label,title,fn)=>h('button',{type:'button',class:'sm','data-no-icon':'','aria-label':title,title,onclick:fn},label);
 const tools=h('div',{class:'mm-tools',role:'group','aria-label':'Zoom de la carte'},
  btn('−','Zoom arrière',()=>zoom(scale/1.2)),pct,btn('+','Zoom avant',()=>zoom(scale*1.2)),
  btn('Ajuster','Ajuster la carte à la largeur',()=>{auto=true;zoom(fitScale(),false);viewport.scrollLeft=0;}));
 // Aucune liaison : on explique comment relier un sous-panneau.
 const linked=sites.some(s=>s.panels.some(p=>fedFrom(p)&&s.panels.some(x=>x.id===fedFrom(p))));
 const hint=!linked&&sites.some(s=>s.panels.length>1)?h('p',{class:'small muted mm-hint',text:'Aucun sous-panneau n’est encore relié. Ouvrez la fiche d’un sous-panneau et choisissez « Alimenté par » (et le circuit), ou liez-le depuis le disjoncteur qui l’alimente.'}):null;
 const box=h('div',{class:'mindmap'},hint,tools,viewport);
 // Mise en page dès que la carte est affichée et à chaque changement de largeur (rotation du téléphone, fenêtre).
 let lastW=0;
 let seen=false;
 const ro=new ResizeObserver(()=>{if(!viewport.isConnected){if(seen)ro.disconnect();return;}seen=true;const w=viewport.clientWidth;if(w&&w!==lastW){lastW=w;draw();}});
 ro.observe(viewport);
 document.fonts?.ready.then(()=>{lastW=0;draw();});
 return box;
}
