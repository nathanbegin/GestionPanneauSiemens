// Notifications push sur l'appareil : activation, désactivation, essai, et rappel discret sur « Mes sites ».
// iPhone et iPad : seulement dans l'app ajoutée à l'écran d'accueil (iOS ou iPadOS 16.4 et plus).
import {h,toast} from './dom.js';
import {api,NATIVE} from './api.js';

const HIDE_KEY='mp_push_nudge';
const isIOS=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>window.matchMedia?.('(display-mode: standalone)').matches||window.matchMedia?.('(display-mode: fullscreen)').matches||navigator.standalone===true;
const apiSupport=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;

/** 'ok' | 'native' | 'ios-install' | 'unsupported' */
export function pushSupport(){
 if(NATIVE)return 'native';
 if(isIOS()&&!standalone())return 'ios-install';
 return apiSupport()?'ok':'unsupported';
}
const keyBytes=b64=>{const s=atob(b64.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-b64.length%4)%4));return Uint8Array.from(s,c=>c.charCodeAt(0));};
async function registration(){return navigator.serviceWorker.getRegistration().then(r=>r||navigator.serviceWorker.register('/sw.js')).then(()=>navigator.serviceWorker.ready);}
async function currentSub(){try{return await (await registration()).pushManager.getSubscription();}catch{return null;}}
let infoCache=null;
async function serverInfo(endpoint){
 const q=endpoint?'&endpoint='+encodeURIComponent(endpoint):'';
 return api('/api/account?action=push'+q);
}

/** Demande la permission (doit suivre un geste de l'utilisateur), s'abonne et enregistre l'appareil. */
export async function enablePush(){
 const info=infoCache||await serverInfo();
 if(!info.available||!info.publicKey)throw Error('Les notifications ne sont pas encore activées sur ce serveur.');
 const perm=await Notification.requestPermission();
 if(perm!=='granted')throw Error(perm==='denied'?'Les notifications sont bloquées pour Disjonio. Autorisez-les dans les réglages du navigateur ou de l’appareil, puis réessayez.':'Autorisation non accordée.');
 const reg=await registration();
 let sub=await reg.pushManager.getSubscription();
 // Clé du serveur changée : on recrée l'abonnement.
 if(sub&&sub.options?.applicationServerKey){const a=new Uint8Array(sub.options.applicationServerKey),b=keyBytes(info.publicKey);if(a.length!==b.length||a.some((v,i)=>v!==b[i])){await sub.unsubscribe().catch(()=>{});sub=null;}}
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(info.publicKey)});
 await api('/api/account?action=push-subscribe',{method:'POST',body:{subscription:sub.toJSON()}});
 return sub;
}
export async function disablePush(){
 const sub=await currentSub();
 if(sub){try{await api('/api/account?action=push-unsubscribe',{method:'POST',body:{endpoint:sub.endpoint}});}catch{}await sub.unsubscribe().catch(()=>{});}
}
/** À la déconnexion : l'appareil ne reçoit plus les notifications de ce compte (la personne suivante devra les activer elle-même). */
export async function forgetDeviceOnLogout(){
 if(pushSupport()!=='ok')return;
 await disablePush();
}
/** Au démarrage : réenregistre l'abonnement de cet appareil (le navigateur peut le renouveler). */
export async function syncPushQuietly(){
 try{
  if(pushSupport()!=='ok'||Notification.permission!=='granted')return;
  const sub=await currentSub();if(!sub)return;
  await api('/api/account?action=push-subscribe',{method:'POST',body:{subscription:sub.toJSON()}});
 }catch{}
}

const iosHelp=()=>h('p',{class:'small muted',text:'Sur iPhone et iPad, les notifications fonctionnent seulement dans l’app installée (iOS 16.4 et plus) : dans Safari, touchez Partager, puis « Sur l’écran d’accueil », et ouvrez Disjonio depuis son icône.'});

/** Carte « Notifications » de la page Mon compte. */
export function pushCard(){
 const status=h('p',{class:'small muted',role:'status',text:'Vérification…'});
 const help=h('div');
 const on=h('button',{type:'button',class:'primary',hidden:true},'Activer sur cet appareil');
 const test=h('button',{type:'button',hidden:true},'Envoyer un essai');
 const off=h('button',{type:'button',class:'ghost',hidden:true},'Désactiver sur cet appareil');
 const busy=async(btn,fn)=>{btn.disabled=true;try{await fn();}catch(x){toast(x.message,7000);}finally{btn.disabled=false;}await refresh();};
 on.onclick=()=>busy(on,async()=>{await enablePush();toast('Notifications activées sur cet appareil.');});
 off.onclick=()=>busy(off,async()=>{await disablePush();toast('Notifications désactivées sur cet appareil.');});
 test.onclick=()=>busy(test,async()=>{const sub=await currentSub();await api('/api/account?action=push-test',{method:'POST',body:{endpoint:sub?.endpoint}});toast('Notification d’essai envoyée.');});
 async function refresh(){
  on.hidden=off.hidden=test.hidden=true;help.replaceChildren();
  const sup=pushSupport();
  if(sup==='native'){status.textContent='Les notifications de l’application mobile ne sont pas encore offertes. Elles fonctionnent dans l’app web installée.';return;}
  if(sup==='ios-install'){status.textContent='Installez d’abord Disjonio sur l’écran d’accueil pour recevoir des notifications.';help.append(iosHelp());return;}
  if(sup==='unsupported'){status.textContent='Ce navigateur ne prend pas en charge les notifications.';return;}
  let info;
  try{const sub=await currentSub();info=infoCache=await serverInfo(sub?.endpoint);
   if(!info.available){status.textContent='Les notifications ne sont pas encore activées sur ce serveur.';return;}
   const perm=Notification.permission;
   if(perm==='denied'){status.textContent='Les notifications sont bloquées pour Disjonio dans ce navigateur. Autorisez-les dans les réglages du site ou de l’appareil.';return;}
   if(sub&&info.subscribed&&perm==='granted'){status.textContent=info.devices>1?`Activées sur cet appareil et ${info.devices-1} autre(s).`:'Activées sur cet appareil.';off.hidden=test.hidden=false;return;}
   status.textContent=info.devices?`Désactivées sur cet appareil (activées sur ${info.devices} autre(s)).`:'Désactivées sur cet appareil.';on.hidden=false;
  }catch{status.textContent='Impossible de vérifier les notifications (hors ligne ?).';}
 }
 const card=h('section',{class:'card form-card',id:'notifications'},h('fieldset',{class:'form-section'},h('legend',{text:'Notifications'}),
  h('p',{class:'small muted',text:'Recevez sur cet appareil les invitations d’équipe, les demandes pour joindre votre équipe et leurs réponses, ainsi que les dossiers partagés ou remis.'}),
  status,help),h('div',{class:'form-actions'},off,test,on));
 refresh();
 return card;
}

/** Rappel sur « Mes sites » : seulement dans l'app installée, si la permission n'a jamais été demandée. */
export function pushNudge(user){
 const slot=h('div');
 if(!user||pushSupport()!=='ok'||!standalone()||Notification.permission!=='default')return slot;
 const key=HIDE_KEY+':'+user.id;
 try{if(Number(localStorage.getItem(key)||0)>Date.now())return slot;}catch{}
 serverInfo().then(info=>{
  infoCache=info;
  if(!info.available)return;
  const hide=days=>{try{localStorage.setItem(key,String(Date.now()+days*864e5));}catch{}slot.replaceChildren();};
  const box=h('section',{class:'card company-nudge','aria-label':'Notifications'},
   h('div',{class:'cn-text'},h('b',{text:'Recevoir les notifications sur cet appareil ?'}),h('span',{class:'small muted',text:'Invitations d’équipe, demandes et dossiers partagés : vous êtes averti même quand Disjonio est fermé.'})),
   h('div',{class:'page-actions'},
    h('button',{type:'button',class:'ghost',onclick:()=>hide(30)},'Plus tard'),
    h('button',{type:'button',class:'primary',onclick:async ev=>{ev.target.disabled=true;try{await enablePush();toast('Notifications activées sur cet appareil.');hide(3650);}catch(x){toast(x.message,7000);ev.target.disabled=false;}}},'Activer')));
  slot.replaceChildren(box);
 }).catch(()=>{});
 return slot;
}
