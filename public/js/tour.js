// Tutoriel « Comment ça marche » : visite guidée par-dessus la démonstration (données fictives, rien n'est enregistré).
// Une carte flottante explique chaque étape et met en évidence l'élément à toucher. L'étape avance toute seule
// quand l'utilisateur fait le geste demandé, ou avec « Suivant ». L'étape en cours est gardée pour la session.
import {h} from './dom.js';

const KEY='mp_tour';
const SITE='#/sites/demo-site',PANEL='#/panneaux/demo-panel';
const hash=()=>location.hash||'#/';
const onSites=()=>/^#\/sites\/?$/.test(hash());
const onSite=()=>hash().startsWith(SITE);
const onPanel=()=>hash().startsWith(PANEL);
const editorOpen=()=>!!document.querySelector('dialog.circuit-dlg[open]');
const tab=k=>dispatchEvent(new CustomEvent('mp-panel-tab',{detail:k}));
// Ferme la fiche d'un circuit (passe par sa confirmation si des modifications ne sont pas enregistrées).
const closeEditor=()=>document.querySelector('dialog.circuit-dlg[open] .dlg-head button')?.click();
const toPanel=()=>{if(!onPanel())location.hash=PANEL;};

// Chaque étape : titre, texte, cible à mettre en évidence, go() pour y amener l'application, done() pour avancer seule.
export const STEPS=[
 {title:'Bienvenue dans Disjonio',
  text:'Ce tutoriel montre l’essentiel en 2 minutes, sur une maison fictive : rien n’est enregistré. Tout s’organise du général au précis : un site (une adresse), ses panneaux, puis chaque disjoncteur.',
  go:()=>{if(!onSites())location.hash='#/sites';},next:'Commencer'},
 {title:'1. Vos sites',
  text:'Un site, c’est une adresse : maison, chalet ou client. Touchez la carte « Maison de démonstration » pour l’ouvrir.',
  target:'.site-card',go:()=>{if(!onSites())location.hash='#/sites';},done:onSite,next:'Ouvrir le site'},
 {title:'2. Les panneaux du site',
  text:'La page du site regroupe ses panneaux : principal, sous-panneau du garage… « + Ajouter un panneau » propose trois façons : par photo (IA), en mode guidé (des questions simples) ou à la main. Touchez le panneau principal.',
  target:'.panel-card',go:()=>{if(!onSite())location.hash=SITE;},done:onPanel,next:'Ouvrir le panneau'},
 {title:'3. Le panneau virtuel',
  text:'Voici votre panneau reproduit à l’écran, comme derrière la porte : positions impaires à gauche, paires à droite, calibre sur chaque manette. Vert = identifié, ambre = à confirmer. « Schéma » ou « Réaliste » change l’apparence.',
  target:'section.panel-area',go:()=>{toPanel();closeEditor();setTimeout(()=>tab('panel'),200);}},
 {title:'4. Ouvrir un disjoncteur',
  text:'Chaque disjoncteur du panneau virtuel se touche. Touchez le disjoncteur en surbrillance pour ouvrir sa fiche.',
  target:'.breakers .breaker, .real-wrap',go:()=>{toPanel();closeEditor();setTimeout(()=>tab('panel'),200);},done:editorOpen,next:'Ouvrir sa fiche'},
 {title:'5. La fiche d’un disjoncteur',
  text:'Désignation, pièce, calibre (le chiffre sur la manette), protection DDFT ou anti-arc, notes et statut. Devant le panneau, coupez un disjoncteur à la fois, notez ce qui s’éteint, puis « Enregistrer et suivant » passe au suivant.',
  target:'dialog.circuit-dlg[open]',go:()=>{toPanel();setTimeout(()=>dispatchEvent(new CustomEvent('mp-panel-open')),300);}},
 {title:'6. La nomenclature',
  text:'Tous les circuits en liste. La recherche trouve un circuit par pièce, appareil ou numéro : essayez « garage ». Sur ordinateur, la désignation et la pièce se modifient directement dans la liste.',
  target:'.toolbar-row .search',go:()=>{toPanel();closeEditor();setTimeout(()=>tab('list'),200);}},
 {title:'7. PDF et étiquettes',
  text:'Ici, vous produisez l’aide-mémoire à fixer dans la porte du panneau, le rapport PDF complet et la feuille d’étiquettes Avery 5160 (une par circuit). Dans la démonstration, un exemple de rapport s’ouvre.',
  target:'.docs > .doc-card:nth-child(-n+2), .docs > .doc-card:has(.doc-more)',group:true,go:()=>{toPanel();closeEditor();setTimeout(()=>tab('docs'),200);}},
 {title:'8. Les autres onglets',
  text:'⚡ Planification et charges : calcul de charge et liste de matériel (forfaits Électricien). 🔌 Électroménagers : les gros appareils et leur circuit. ⚙ Fiche du panneau : marque, calibre principal, positions et panneau qui l’alimente.',
  target:'.tabs',go:()=>{toPanel();closeEditor();}},
 {title:'Vous avez fait le tour !',
  text:'Dans votre compte, vous pourrez aussi partager un site avec votre équipe ou le remettre à un client, travailler hors ligne et installer Disjonio sur votre téléphone. Le guide complet détaille chaque étape.',
  last:true},
];

let card=null,hi=null,spot=null,watching=false,raf=0,grp=[];
// Rectangle à mettre en valeur : l’élément, ou l’union d’un groupe (ex. plusieurs cartes de documents).
function rectOf(el){
 if(grp.length<2||grp[0]!==el)return el.getBoundingClientRect();
 const rs=grp.filter(x=>x.isConnected).map(x=>x.getBoundingClientRect());
 if(!rs.length)return el.getBoundingClientRect();
 const l=Math.min(...rs.map(r=>r.left)),t=Math.min(...rs.map(r=>r.top)),r=Math.max(...rs.map(r=>r.right)),b=Math.max(...rs.map(r=>r.bottom));
 return {left:l,top:t,right:r,bottom:b,width:r-l,height:b-t,x:l,y:t};
}
export const tourStep=()=>{try{const v=sessionStorage.getItem(KEY);return v==null?-1:Number(v);}catch{return -1;}};
const setStep=i=>{try{i<0?sessionStorage.removeItem(KEY):sessionStorage.setItem(KEY,String(i));}catch{}};

/** Démarre (ou reprend) le tutoriel. finish : {label, onClick} du bouton final (créer un compte ou revenir au compte). */
export function startTour({from=0,finish}={}){
 setStep(from);
 if(!watching){
  watching=true;
  addEventListener('hashchange',()=>setTimeout(check,350));
  addEventListener('resize',()=>{if(hi)setTimeout(()=>positionCard(hi),100);});
  // Après un défilement (le nôtre ou celui de la personne), la carte se replace hors de l'élément.
  addEventListener('scroll',()=>{clearTimeout(startTour.s);startTour.s=setTimeout(()=>{if(hi)positionCard(hi);},180);},{passive:true,capture:true});
  new MutationObserver(()=>{clearTimeout(startTour.t);startTour.t=setTimeout(check,120);}).observe(document.body,{childList:true,subtree:true});
 }
 startTour.finish=finish;
 render(true);
}
export function stopTour(){setStep(-1);mark(null);card?.remove();card=null;}

function check(){
 const i=tourStep();if(i<0||!card)return;
 const s=STEPS[i];
 if(s?.done?.()){setStep(i+1);render(false);return;}
 place();highlight();
}
function go(i){
 if(i<0||i>=STEPS.length)return;
 setStep(i);STEPS[i].go?.();render(false);
}
// La carte suit la fenêtre ouverte : une boîte modale (téléphone) rend le reste de la page inactif.
function host(){
 const modal=[...document.querySelectorAll('dialog[open]')].filter(d=>!d.classList.contains('side')).at(-1);
 return {el:modal||document.body,modal:!!modal};
}
function place(){
 if(!card)return;
 const {el,modal}=host();
 if(card.parentNode!==el)el.append(card);
 if(spot&&spot.parentNode!==el)el.insertBefore(spot,card);
 card.classList.toggle('in-dlg',modal);
}
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
// Projecteur : le reste de l'écran s'assombrit, l'élément montré reste net et encadré.
function mark(el){
 if(hi===el)return;
 hi?.classList.remove('tour-hi');hi=el;
 cancelAnimationFrame(raf);
 if(!el){spot?.remove();spot=null;return;}
 el.classList.add('tour-hi');
 if(!spot)spot=h('div',{class:'tour-spot','aria-hidden':'true'});
 place();
 bringIntoView(el);
 const follow=()=>{if(hi!==el)return;moveSpot(el);raf=requestAnimationFrame(follow);};
 follow();
 setTimeout(()=>positionCard(el),reduced()?50:450);
 setTimeout(()=>positionCard(el),1000);
}
// Fait défiler pour que l'élément soit entièrement visible, au-dessus de la carte du tutoriel.
function bringIntoView(el){
 const r=rectOf(el),room=innerHeight-(card?.offsetHeight||0)-40;
 const visible=r.top>=70&&r.bottom<=innerHeight-10;
 if(visible||getComputedStyle(el).position==='fixed')return;
 el.scrollIntoView({block:r.height>room?'start':'center',behavior:reduced()?'auto':'smooth'});
}
function moveSpot(el){
 if(!spot)return;
 const r=rectOf(el),pad=8;
 if(!r.width&&!r.height){spot.style.opacity='0';return;}
 Object.assign(spot.style,{opacity:'1',left:r.left-pad+'px',top:r.top-pad+'px',width:r.width+pad*2+'px',height:r.height+pad*2+'px'});
}
// Met la carte dans le coin qui cache le moins l'élément montré.
function positionCard(el){
 if(!card||hi!==el)return;
 const r=rectOf(el),W=innerWidth,H=innerHeight,w=card.offsetWidth,ch=card.offsetHeight,m=W<=720?8:16;
 if(!r.width&&!r.height)return;
 const spots=W<=720?[['b'],['t']]:[['b','l'],['b','r'],['t','r'],['t','l']];
 const over=([v,hz])=>{
  const x=hz==='r'?W-m-w:m,y=v==='t'?m:H-m-ch;
  const ox=Math.max(0,Math.min(x+w,r.right+8)-Math.max(x,r.left-8)),oy=Math.max(0,Math.min(y+ch,r.bottom+8)-Math.max(y,r.top-8));
  return ox*oy;
 };
 const inDlg=card.classList.contains('in-dlg');
 const order=inDlg?[...spots].reverse():spots;
 const best=order.reduce((a,b)=>over(b)<over(a)?b:a);
 card.classList.toggle('pos-t',best[0]==='t');
 card.classList.toggle('pos-b',best[0]==='b');
 card.classList.toggle('pos-r',best[1]==='r');
}
function highlight(){
 const s=STEPS[tourStep()];
 const all=s?.target?[...document.querySelectorAll(s.target)].filter(x=>x.getClientRects().length):[];
 grp=[];
 // Groupe : on garde les éléments tant que le cadre tient dans l'écran
 // (sur téléphone, une seule colonne : pas de cadre géant qui englobe des cartes non mentionnées).
 if(s?.group){
  let top=Infinity,bot=-Infinity;
  for(const x of all){
   const r=x.getBoundingClientRect(),t=Math.min(top,r.top),b=Math.max(bot,r.bottom);
   if(grp.length&&b-t>innerHeight*.9)continue;
   grp.push(x);top=t;bot=b;
  }
 }
 const el=all[0];
 mark(el||null);
}
function render(first){
 const i=tourStep(),s=STEPS[i];
 if(!s){stopTour();return;}
 if(first)s.go?.();
 const n=STEPS.length;
 const close=h('button',{type:'button',class:'ghost tour-x','aria-label':'Quitter le tutoriel',title:'Quitter le tutoriel',onclick:stopTour},'✕');
 const prev=i>0?h('button',{type:'button',class:'ghost',onclick:()=>go(i-1)},'‹ Précédent'):null;
 const fin=startTour.finish;
 const actions=s.last
  ?[prev,h('a',{class:'btn',href:'/fonctionnement',target:'_blank',rel:'noopener'},'Lire le guide complet'),fin&&h('button',{type:'button',class:'primary',onclick:()=>{stopTour();fin.onClick();}},fin.label),!fin&&h('button',{type:'button',class:'primary',onclick:stopTour},'Terminer')]
  :[prev,h('button',{type:'button',class:'primary',onclick:()=>go(i+1)},(s.next||'Suivant')+' ›')];
 const body=h('div',{class:'tour-card',role:'dialog','aria-label':'Tutoriel','aria-live':'polite'},
  h('div',{class:'tour-top'},h('span',{class:'eyebrow'},'Tutoriel',` · ${i+1} / ${n}`),close),
  h('div',{class:'tour-bar'},h('i',{style:{width:Math.round((i+1)/n*100)+'%'}})),
  h('h3',{text:s.title}),h('p',{text:s.text}),
  h('div',{class:'tour-actions'},...actions.filter(Boolean)),
  !s.last&&h('p',{class:'small muted tour-quit'},h('button',{type:'button',class:'link',onclick:stopTour},'Quitter le tutoriel et explorer la démo')));
 if(card)card.replaceWith(body);
 card=body;
 if(hi)setTimeout(()=>positionCard(hi),60);
 place();setTimeout(highlight,first?600:350);
}
