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
 {title:'3. La face du panneau',
  text:'Le panneau est reproduit comme sur la porte : positions impaires à gauche, paires à droite. Vert = identifié, ambre = à confirmer. Touchez un disjoncteur pour ouvrir sa fiche.',
  target:'.breakers, .real-wrap, .circuit-card',go:()=>{toPanel();closeEditor();setTimeout(()=>tab(matchMedia('(max-width:720px)').matches?'list':'panel'),200);},done:editorOpen,next:'Ouvrir une fiche'},
 {title:'4. La fiche d’un disjoncteur',
  text:'Désignation, pièce, calibre (le chiffre sur la manette), protection DDFT ou anti-arc, notes et statut. Devant le panneau, coupez un disjoncteur à la fois, notez ce qui s’éteint, puis « Enregistrer et suivant » passe au suivant.',
  target:'dialog.circuit-dlg[open] .next-btn',go:()=>{toPanel();setTimeout(()=>dispatchEvent(new CustomEvent('mp-panel-open')),300);}},
 {title:'5. La nomenclature',
  text:'Tous les circuits en liste. La recherche trouve un circuit par pièce, appareil ou numéro : essayez « sécheuse ». Sur ordinateur, la désignation et la pièce se modifient directement dans la liste.',
  target:'.toolbar-row .search',go:()=>{toPanel();closeEditor();setTimeout(()=>tab('list'),200);}},
 {title:'6. PDF et étiquettes',
  text:'Ici, vous produisez l’aide-mémoire à fixer dans la porte du panneau, le rapport PDF complet et la feuille d’étiquettes Avery 5160 (une par circuit). Dans la démonstration, un exemple de rapport s’ouvre.',
  target:'.tabs [role="tab"][aria-selected="true"]',go:()=>{toPanel();closeEditor();setTimeout(()=>tab('docs'),200);}},
 {title:'7. Les autres onglets',
  text:'⚡ Planification et charges : calcul de charge et liste de matériel (forfaits Électricien). 🔌 Électroménagers : les gros appareils et leur circuit. ⚙ Fiche du panneau : marque, calibre principal, positions et panneau qui l’alimente.',
  target:'.tabs',go:()=>{toPanel();closeEditor();}},
 {title:'Vous avez fait le tour !',
  text:'Dans votre compte, vous pourrez aussi partager un site avec votre équipe ou le remettre à un client, travailler hors ligne et installer Disjonio sur votre téléphone. Le guide complet détaille chaque étape.',
  last:true},
];

let card=null,hi=null,watching=false;
export const tourStep=()=>{try{const v=sessionStorage.getItem(KEY);return v==null?-1:Number(v);}catch{return -1;}};
const setStep=i=>{try{i<0?sessionStorage.removeItem(KEY):sessionStorage.setItem(KEY,String(i));}catch{}};

/** Démarre (ou reprend) le tutoriel. finish : {label, onClick} du bouton final (créer un compte ou revenir au compte). */
export function startTour({from=0,finish}={}){
 setStep(from);
 if(!watching){
  watching=true;
  addEventListener('hashchange',()=>setTimeout(check,350));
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
function place(){
 if(!card)return;
 const modal=[...document.querySelectorAll('dialog[open]')].filter(d=>!d.classList.contains('side')).at(-1);
 const host=modal||document.body;
 if(card.parentNode!==host)host.append(card);
 card.classList.toggle('in-dlg',!!modal);
}
function mark(el){
 if(hi===el)return;
 hi?.classList.remove('tour-hi');hi=el;
 if(el){el.classList.add('tour-hi');const r=el.getBoundingClientRect();if(r.bottom<60||r.top>innerHeight-200)el.scrollIntoView({block:'center',behavior:'smooth'});}
}
function highlight(){
 const s=STEPS[tourStep()];
 const el=s?.target?[...document.querySelectorAll(s.target)].find(x=>x.getClientRects().length):null;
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
 place();setTimeout(highlight,first?600:350);
}
