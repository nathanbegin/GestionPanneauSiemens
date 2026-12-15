// Suggestions d'amélioration : envoi par l'utilisateur (menu du compte).
import {h,dialog,toast} from './dom.js';
import {api} from './api.js';
import {APP_VERSION,FEEDBACK_CATEGORIES,LABEL_REQUEST_CATEGORY,LABEL_REQUEST_KINDS} from '../model.js';

const HINTS={Suggestion:'Une idée pour rendre l’application plus simple ou plus utile.',Problème:'Quelque chose ne fonctionne pas ou s’affiche mal : décrivez ce que vous faisiez.',Question:'Une fonction que vous ne trouvez pas ou ne comprenez pas.',Autre:'Tout autre commentaire.'};

export function feedbackDialog(){
 const page=(location.hash||'#/').slice(0,200);
 let category='Suggestion';
 const hint=h('p',{class:'small muted',text:HINTS[category]});
 const chips=h('div',{class:'gd-chips'});
 const drawChips=()=>chips.replaceChildren(...FEEDBACK_CATEGORIES.map(c=>h('button',{type:'button',class:'gd-chip'+(c===category?' on':''),'aria-pressed':String(c===category),onclick:()=>{category=c;hint.textContent=HINTS[c];drawChips();}},c)));
 drawChips();
 const message=h('textarea',{maxlength:3000,rows:6,required:true,placeholder:'Ex. Pouvoir trier les circuits par pièce dans la nomenclature.'});
 const count=h('span',{class:'small muted',text:'0 / 3000'});
 message.addEventListener('input',()=>{count.textContent=`${message.value.length} / 3000`;});
 const err=h('p',{class:'error',role:'alert'});
 const platform=window.Capacitor?.getPlatform?.();
 const d=dialog({title:'Suggérer une amélioration',eyebrow:'Votre avis compte',form:true,
  body:[h('p',{class:'muted',text:'Votre message est transmis directement à l’équipe de Disjonio. Merci de nous aider à améliorer l’application !'}),
   h('div',{class:'f'},h('span',{},'Type de message'),chips,hint),
   h('label',{class:'f full'},h('span',{},'Votre message'),message,count),
   h('p',{class:'small muted',text:`Page jointe automatiquement : ${page} · version ${APP_VERSION}`}),err],
  actions:[{label:'Annuler',kind:'ghost'},{label:'Envoyer',kind:'primary',submit:true}]});
 d.form.addEventListener('submit',async ev=>{
  ev.preventDefault();err.textContent='';
  if(message.value.trim().length<5){err.textContent='Décrivez votre suggestion en quelques mots.';return message.focus();}
  const btn=ev.submitter;btn&&(btn.disabled=true);
  try{
   await api('/api/account?action=feedback',{method:'POST',body:{category,message:message.value.trim(),page,version:APP_VERSION,client:platform==='ios'||platform==='android'?platform:'web'}});
   d.close();toast('Merci ! Votre message a bien été transmis.',5000);
  }catch(e){err.textContent=e.message;}
  finally{btn&&(btn.disabled=false);}
 });
 message.focus();
}

// Demande de prise en charge d'un format d'étiquettes ou d'une imprimante (onglet Documents et étiquettes).
// Arrive dans la console d'administration → Suggestions, avec la catégorie « Étiquettes ».
export function labelRequestDialog(){
 const page=(location.hash||'#/').slice(0,200);
 let kind=LABEL_REQUEST_KINDS[0];
 const PH={'Format d’étiquettes':'Ex. Avery 5163, Avery 8167, Brother TZe 12 mm','Imprimante':'Ex. Brother P-touch PT-D610BT, Dymo LabelWriter 550'};
 const model=h('input',{maxlength:200,required:true,placeholder:PH[kind]});
 const chips=h('div',{class:'gd-chips'});
 const drawChips=()=>chips.replaceChildren(...LABEL_REQUEST_KINDS.map(k=>h('button',{type:'button',class:'gd-chip'+(k===kind?' on':''),'aria-pressed':String(k===kind),onclick:()=>{kind=k;model.placeholder=PH[k];drawChips();}},k)));
 drawChips();
 const comment=h('textarea',{maxlength:2000,rows:4,placeholder:'Ex. Je travaille surtout avec des rubans de 12 mm pour les panneaux commerciaux.'});
 const err=h('p',{class:'error',role:'alert'});
 const platform=window.Capacitor?.getPlatform?.();
 const d=dialog({title:'Demander un format ou une imprimante',eyebrow:'Étiquettes',form:true,
  body:[h('p',{class:'muted',text:'Dites-nous quel format d’étiquettes ou quelle imprimante vous aimeriez utiliser. Votre demande est transmise à l’équipe de Disjonio.'}),
   h('div',{class:'fields'},
    h('div',{class:'f full'},h('span',{},'Type de demande'),chips),
    h('label',{class:'f full'},h('span',{},'Format ou modèle'),model),
    h('label',{class:'f full'},h('span',{},'Commentaire (facultatif)'),comment)),err],
  actions:[{label:'Annuler',kind:'ghost'},{label:'Envoyer la demande',kind:'primary',submit:true}]});
 d.form.addEventListener('submit',async ev=>{
  ev.preventDefault();err.textContent='';
  const m=model.value.trim();
  if(m.length<2){err.textContent='Indiquez le format ou le modèle souhaité.';return model.focus();}
  const message=[`Demande : ${kind}`,`Format ou modèle : ${m}`,comment.value.trim()&&`Commentaire : ${comment.value.trim()}`].filter(Boolean).join('\n');
  const btn=ev.submitter;btn&&(btn.disabled=true);
  try{
   await api('/api/account?action=feedback',{method:'POST',body:{category:LABEL_REQUEST_CATEGORY,message,page,version:APP_VERSION,client:platform==='ios'||platform==='android'?platform:'web'}});
   d.close();toast('Merci ! Votre demande a bien été transmise.',5000);
  }catch(e){err.textContent=e.message;}
  finally{btn&&(btn.disabled=false);}
 });
 model.focus();
}
