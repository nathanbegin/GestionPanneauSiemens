// Profil d'entreprise des électriciens : assistant en 3 étapes (entreprise et RBQ, image de marque, travailleurs),
// proposé juste après l'inscription, qu'on peut remettre à plus tard et reprendre depuis « Mes sites », le menu ou « Mon compte ».
import {h,field,select,toast} from './dom.js';
import {api} from './api.js';
import {resizeLogo} from './branding.js';
import {formatRbq,cleanWorkers,companyProfileStatus,WORKER_ROLES,MAX_WORKERS} from '../model.js';

const DEFAULTS={primary:'#183c32',accent:'#e4f7a8'};
const STEPS=['Entreprise','Image de marque','Travailleurs'];
const HIDE_KEY='mp_company_nudge';
const lum=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.03928?c/12.92:((c+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};

/** Enregistre le profil (le serveur attend le nom et le profil complet). */
async function saveProfile(app,patch){
 const u=app.user;
 const out=await api('/api/account',{method:'PUT',body:{name:u.name,profile:{...(u.profile||{}),...patch}}});
 app.setUser({...out.user,brand:out.user.brand||u.brand});
 return out.user;
}
/** Remet le profil à plus tard : retour aux sites, le rappel reste affiché. */
async function later(app){
 try{await saveProfile(app,{companySetup:{state:'later'}});}catch{}
 toast('Pas de souci : vous pourrez terminer votre profil d’entreprise depuis « Mes sites » ou « Mon compte ».',6000);
 location.hash='#/sites';
}

function progressBar(st){
 const pc=Math.round(st.done/st.total*100);
 return h('span',{class:'progress company-progress',role:'progressbar','aria-valuemin':'0','aria-valuemax':String(st.total),'aria-valuenow':String(st.done),'aria-label':`Profil d’entreprise : ${st.done} sur ${st.total}`},h('i',{style:{width:pc+'%'}}));
}

/** Rappel affiché sur « Mes sites » tant que le profil d'entreprise est incomplet (masquable 7 jours sur l'appareil). */
export function companyNudge(user){
 if(user?.profile?.accountType!=='pro')return null;
 const st=companyProfileStatus(user);if(st.complete)return null;
 const key=HIDE_KEY+':'+user.id;
 try{if(Number(localStorage.getItem(key)||0)>Date.now())return null;}catch{}
 const box=h('section',{class:'card company-nudge','aria-label':'Profil d’entreprise à terminer'},
  h('div',{class:'cn-text'},
   h('b',{text:st.done?'Terminez votre profil d’entreprise':'Configurez votre profil d’entreprise'}),
   h('span',{class:'small muted',text:`${st.done} sur ${st.total} éléments remplis. Entreprise, licence RBQ, logo, couleurs et travailleurs apparaissent sur vos rapports PDF et vos étiquettes.`}),
   progressBar(st)),
  h('div',{class:'page-actions'},
   h('button',{type:'button',class:'ghost',onclick:()=>{try{localStorage.setItem(key,String(Date.now()+7*864e5));}catch{}box.remove();}},'Masquer'),
   h('a',{class:'btn primary',href:'#/entreprise'},st.done?'Terminer mon profil':'Configurer mon entreprise')));
 return box;
}

/** Carte de « Mon compte » : état du profil d'entreprise et accès à l'assistant. */
export function companyCard(user){
 if(user?.profile?.accountType!=='pro')return null;
 const st=companyProfileStatus(user);
 return h('section',{class:'card form-card company-card'},h('fieldset',{class:'form-section'},h('legend',{text:'Profil d’entreprise'}),
  h('p',{class:'small muted',text:st.complete?'Votre entreprise, votre image de marque et vos travailleurs sont configurés.':`${st.done} sur ${st.total} éléments remplis. Entreprise, licence RBQ, logo, couleurs et travailleurs en quelques minutes.`}),
  progressBar(st),
  h('ul',{class:'company-checklist'},...st.items.map(i=>h('li',{class:i.done?'ok':''},h('span',{'aria-hidden':'true',text:i.done?'✓':'○'}),' ',i.label))),
  h('div',{class:'form-actions'},h('a',{class:'btn'+(st.complete?'':' primary'),href:'#/entreprise'},st.complete?'Revoir mon profil d’entreprise':'Ouvrir l’assistant'))));
}

/**
 * Assistant du profil d'entreprise. app = {user, setUser(u), crumbs}.
 * welcome : affiché juste après l'inscription.
 */
export async function companyView(app,{welcome=false,step=1}={}){
 app.crumbs([['Mes sites','#/sites'],['Profil d’entreprise']]);
 let b={},brandInfo={allowed:false,editable:false};
 try{const r=await api('/api/account?action=branding');b=r.branding||{};brandInfo=r;}catch{}
 let current=Math.min(3,Math.max(1,step|0));
 const body=h('div',{class:'company-body'});
 const stepper=h('ol',{class:'company-steps','aria-label':'Étapes'});
 const title=h('h1',{text:'Profil de votre entreprise'});
 const eyebrow=h('div',{class:'eyebrow'});
 const draw=()=>{
  eyebrow.textContent=`Étape ${current} sur ${STEPS.length}`;
  stepper.replaceChildren(...STEPS.map((s,i)=>h('li',{class:i+1===current?'on':i+1<current?'past':'','aria-current':i+1===current?'step':null},h('button',{type:'button',class:'link',onclick:()=>{current=i+1;draw();}},`${i+1}. `,s))));
  body.replaceChildren(current===1?companyStep():current===2?brandStep():workersStep());
  body.querySelector('input,select')?.focus({preventScroll:true});
 };
 const go=n=>{current=n;draw();window.scrollTo({top:0,behavior:'smooth'});};
 const actions=(err,onNext,{last=false,back=true}={})=>h('div',{class:'form-actions company-actions'},
  h('button',{type:'button',class:'ghost',onclick:()=>later(app)},'Terminer plus tard'),
  h('span',{class:'spacer'}),
  back&&current>1?h('button',{type:'button',onclick:()=>go(current-1)},'← Retour'):null,
  !last?h('button',{type:'button',class:'ghost',onclick:()=>go(current+1)},'Passer cette étape'):null,
  h('button',{type:'submit',class:'primary'},last?'Terminer':'Enregistrer et continuer'));
 const submitting=(form,err,fn)=>form.addEventListener('submit',async ev=>{
  ev.preventDefault();err.textContent='';const btn=form.querySelector('[type=submit]');btn.disabled=true;
  try{await fn();}catch(x){err.textContent=x.message;}finally{btn.disabled=false;}
 });

 // ---- Étape 1 : entreprise, licence RBQ, coordonnées ----
 function companyStep(){
  const p=app.user.profile||{};
  const rbq=h('input',{name:'licence',value:p.licence||'',maxlength:60,placeholder:'1234-5678-90',inputmode:'numeric',autocomplete:'off'});
  const rbqHint=h('span',{class:'hint',text:'10 chiffres, tels qu’inscrits sur votre licence de la Régie du bâtiment du Québec.'});
  rbq.addEventListener('blur',()=>{const f=formatRbq(rbq.value);if(f)rbq.value=f;rbqHint.classList.toggle('error',f===null);rbqHint.textContent=f===null?'Le numéro de licence RBQ compte 10 chiffres (ex. 1234-5678-90).':'10 chiffres, tels qu’inscrits sur votre licence de la Régie du bâtiment du Québec.';});
  const err=h('p',{class:'error',role:'alert'});
  const form=h('form',{class:'card form-card',novalidate:true},
   h('fieldset',{class:'form-section'},h('legend',{text:'Votre entreprise'}),
    h('p',{class:'small muted',text:'Ces renseignements figurent dans l’en-tête « Préparé par » de vos rapports PDF.'}),
    h('div',{class:'fields'},
     field('Nom de l’entreprise',h('input',{name:'company',value:p.company||'',maxlength:120,placeholder:'Électricité Exemple inc.',autocomplete:'organization'}),{full:true}),
     h('label',{class:'f'},h('span',{},'Licence RBQ'),rbq,rbqHint),
     field('Téléphone',h('input',{name:'phone',value:p.phone||'',maxlength:40,type:'tel',autocomplete:'tel'})),
     field('Courriel professionnel',h('input',{name:'proEmail',value:p.proEmail||'',maxlength:200,type:'email',autocomplete:'email'})),
     field('Adresse de l’entreprise',h('input',{name:'address',value:p.address||'',maxlength:200,autocomplete:'street-address'}),{full:true}))),
   err,actions(err));
  submitting(form,err,async()=>{
   const f=Object.fromEntries(new FormData(form));
   const lic=formatRbq(f.licence);
   if(lic===null){rbq.focus();throw Error('Le numéro de licence RBQ compte 10 chiffres (ex. 1234-5678-90).');}
   await saveProfile(app,{company:f.company,licence:lic,phone:f.phone,proEmail:f.proEmail,address:f.address});
   toast('Entreprise enregistrée.');go(2);
  });
  return form;
 }

 // ---- Étape 2 : logo et couleurs ----
 function brandStep(){
  let logo=b.logo||'';
  const primary=h('input',{type:'color',name:'primary',value:b.primary||DEFAULTS.primary});
  const accent=h('input',{type:'color',name:'accent',value:b.accent||DEFAULTS.accent});
  const file=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/svg+xml',class:'sr-only',id:'companyLogo'});
  const err=h('p',{class:'error',role:'alert'});
  const company=app.user.profile?.company||'Électricité Exemple inc.';
  const pvLogo=h('img',{alt:'Logo de l’entreprise'}),pvLogoBox=h('div',{class:'bp-logo'},pvLogo),pvBar=h('i',{class:'bp-bar'});
  const pvOver=h('div',{class:'bp-over',text:'RAPPORT DE PANNEAU ÉLECTRIQUE'}),pvTitle=h('div',{class:'bp-title',text:'P-1 · Panneau principal'}),pvSub=h('div',{class:'bp-sub'},'Préparé par ',h('span',{text:company}));
  const preview=h('div',{class:'brand-preview','aria-label':'Aperçu de l’en-tête des PDF'},pvLogoBox,pvBar,h('div',{},pvOver,pvTitle,pvSub));
  const removeBtn=h('button',{type:'button',class:'ghost',onclick:()=>{logo='';refresh();}},'Retirer le logo');
  const refresh=()=>{
   preview.style.background=primary.value;const light=lum(primary.value)>.45;
   pvTitle.style.color=light?'#141414':'#fff';pvSub.style.color=light?'#404040':'rgba(255,255,255,.8)';
   pvOver.style.color=accent.value;pvBar.style.background=accent.value;
   pvLogoBox.hidden=!logo;if(logo)pvLogo.src=logo;removeBtn.hidden=!logo;
  };
  file.addEventListener('change',async()=>{err.textContent='';const f=file.files[0];file.value='';if(!f)return;try{logo=await resizeLogo(f);refresh();}catch(e){err.textContent=e.message;}});
  for(const el of [primary,accent])el.addEventListener('input',refresh);
  const planNote=brandInfo.allowed?null:h('p',{class:'notice info'},'Votre logo et vos couleurs sont enregistrés dès maintenant. Ils remplaceront l’en-tête Disjonio sur vos PDF et vos étiquettes avec un forfait Électricien. ',h('a',{href:'#/abonnement',text:'Voir les forfaits'}),'.');
  const form=h('form',{class:'card form-card',novalidate:true},
   h('fieldset',{class:'form-section'},h('legend',{text:'Image de marque'}),
    h('p',{class:'small muted',text:'Votre logo et vos couleurs remplacent l’en-tête Disjonio sur vos rapports, aide-mémoire et étiquettes.'}),
    preview,
    h('div',{class:'fields'},
     h('div',{class:'f full'},h('span',{},'Logo'),h('div',{class:'page-actions'},h('label',{class:'btn',for:'companyLogo'},'Choisir une image…'),file,removeBtn),h('span',{class:'hint',text:'PNG avec fond transparent idéalement. Redimensionné automatiquement.'})),
     field('Couleur principale',primary,{hint:'Fond de l’en-tête des PDF.'}),
     field('Couleur d’accent',accent,{hint:'Barre et sur-titres de l’en-tête.'})),
    planNote,
    h('p',{class:'small muted'},'Pied de page et couleur des tableaux : dans ',h('a',{href:'#/compte',text:'Mon compte'}),'.')),
   err,actions(err));
  submitting(form,err,async()=>{
   // On garde les autres réglages (pied de page, en-têtes de tableau) tels quels.
   const out=await api('/api/account?action=branding',{method:'PUT',body:{primary:primary.value,accent:accent.value,tableHead:b.tableHead||'',footer:b.footer||'',footerId:b.footerId||'',logo}});
   b=out.branding||b;app.setUser({...app.user,brand:out.brand||{logo:!!logo,colors:true}});
   toast('Image de marque enregistrée.');go(3);
  });
  queueMicrotask(refresh);
  return form;
 }

 // ---- Étape 3 : travailleurs ----
 function workersStep(){
  const list=h('div',{class:'worker-list'});
  const err=h('p',{class:'error',role:'alert'});
  const addRow=(w={})=>{
   if(list.children.length>=MAX_WORKERS){err.textContent=`${MAX_WORKERS} travailleurs au maximum.`;return;}
   const name=h('input',{name:'wname',value:w.name||'',maxlength:80,placeholder:'Nom complet','aria-label':'Nom du travailleur',autocomplete:'off'});
   const role=select('wrole',[['','Fonction…'],...WORKER_ROLES.map(r=>[r,r])],WORKER_ROLES.includes(w.role)?w.role:w.role?'Autre':'');
   role.setAttribute('aria-label','Fonction');
   const row=h('div',{class:'worker-row'},name,role,h('button',{type:'button',class:'ghost','aria-label':'Retirer ce travailleur',onclick:()=>{row.remove();if(!list.children.length)addRow();}},'✕'));
   list.append(row);return name;
  };
  const existing=cleanWorkers(app.user.profile?.workers);
  if(existing.length)existing.forEach(addRow);else addRow({name:app.user.name,role:'Maître électricien'});
  const team=h('p',{class:'small muted'},'Pour leur donner accès à vos sites dans Disjonio, invitez-les depuis ',h('a',{href:'#/equipe',text:'Mon équipe'}),' (forfait Électricien Équipe).');
  const form=h('form',{class:'card form-card',novalidate:true},
   h('fieldset',{class:'form-section'},h('legend',{text:'Vos travailleurs'}),
    h('p',{class:'small muted',text:'Les personnes qui font vos relevés. Leurs noms sont proposés dans le champ « Relevé effectué par » de chaque panneau, qui figure sur les rapports.'}),
    list,
    h('div',{class:'page-actions'},h('button',{type:'button',onclick:()=>addRow()?.focus()},'+ Ajouter un travailleur')),
    team),
   err,actions(err,null,{last:true}));
  submitting(form,err,async()=>{
   const workers=cleanWorkers([...list.querySelectorAll('.worker-row')].map(r=>({name:r.querySelector('[name=wname]').value,role:r.querySelector('[name=wrole]').value})));
   const u=await saveProfile(app,{workers,companySetup:{state:'done'}});
   const st=companyProfileStatus({...u,brand:app.user.brand});
   toast(st.complete?'Profil d’entreprise terminé. Il s’applique à vos prochains rapports.':'Profil enregistré. Il reste quelques éléments : vous pourrez les ajouter plus tard.',6000);
   location.hash='#/sites';
  });
  return form;
 }

 draw();
 const intro=welcome
  ?h('p',{class:'company-intro',text:`Bienvenue, ${app.user.name.split(' ')[0]} ! Configurez votre entreprise : nom, licence RBQ, logo, couleurs et travailleurs. Vous pouvez le faire maintenant ou plus tard, depuis « Mes sites » ou « Mon compte ».`})
  :h('p',{class:'muted',text:'Ces renseignements apparaissent sur vos rapports PDF et vos étiquettes. Chaque étape s’enregistre séparément : vous pouvez vous arrêter en tout temps.'});
 return h('div',{class:'container narrow company-wizard'},h('div',{class:'page-head'},h('div',{},eyebrow,title,intro)),stepper,body);
}
