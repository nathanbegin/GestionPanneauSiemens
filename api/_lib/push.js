// Notifications push sur les appareils où l'application est installée : abonnements par appareil et envoi par événement.
// Les envois ne bloquent jamais l'action qui les déclenche (une erreur est seulement journalisée).
import {sendPush,pushConfigured,validEndpoint} from './webpush.js';
import {normLang} from './i18n.js';
import {HttpError} from './http.js';

const MAX_DEVICES=10;
const s=(v,max)=>String(v??'').trim().slice(0,max);

// Textes courts (titre + message), dans la langue du destinataire. url = page ouverte au toucher de la notification.
const T={
 invite:{fr:({owner})=>({title:'Invitation d’équipe',body:`${owner} vous invite à rejoindre son équipe sur Disjonio.`}),en:({owner})=>({title:'Team invitation',body:`${owner} invites you to join their team on Disjonio.`})},
 joinRequest:{fr:({name})=>({title:'Demande pour joindre votre équipe',body:`${name} demande à rejoindre votre équipe.`}),en:({name})=>({title:'Request to join your team',body:`${name} asks to join your team.`})},
 joinAccepted:{fr:({owner})=>({title:'Demande acceptée',body:`Vous faites maintenant partie de l’équipe ${owner}.`}),en:({owner})=>({title:'Request accepted',body:`You are now part of the ${owner} team.`})},
 joinDeclined:{fr:({owner})=>({title:'Demande refusée',body:`${owner} a refusé votre demande pour joindre son équipe.`}),en:({owner})=>({title:'Request declined',body:`${owner} declined your request to join their team.`})},
 memberJoined:{fr:({name})=>({title:'Nouveau membre',body:`${name} a rejoint votre équipe.`}),en:({name})=>({title:'New team member',body:`${name} joined your team.`})},
 handoffAccess:{fr:({who,site})=>({title:'Accès à un dossier',body:`${who} vous donne accès au dossier « ${site} ».`}),en:({who,site})=>({title:'Access to a file',body:`${who} is giving you access to the file “${site}”.`})},
 handoffTransfer:{fr:({who,site})=>({title:'Dossier à recevoir',body:`${who} vous remet une copie du dossier « ${site} ».`}),en:({who,site})=>({title:'File to receive',body:`${who} is handing you a copy of the file “${site}”.`})},
 handoffAccepted:{fr:({name,site})=>({title:'Dossier accepté',body:`${name} a accepté le dossier « ${site} ».`}),en:({name,site})=>({title:'File accepted',body:`${name} accepted the file “${site}”.`})},
 test:{fr:()=>({title:'Disjonio',body:'Les notifications fonctionnent sur cet appareil.'}),en:()=>({title:'Disjonio',body:'Notifications work on this device.'})},
};
export const PUSH_EVENTS=Object.keys(T);
export const pushText=(key,lang,vars={})=>T[key][normLang(lang)](vars);

// ---------- Abonnements ----------
export async function saveSubscription(sql,userId,sub,userAgent=''){
 const endpoint=s(sub?.endpoint,1000),p256dh=s(sub?.keys?.p256dh,200),auth=s(sub?.keys?.auth,100);
 if(!validEndpoint(endpoint)||!p256dh||!auth)throw new HttpError(400,'Abonnement aux notifications invalide.');
 // Un appareil n'appartient qu'à un compte à la fois (changement de compte sur le même navigateur).
 await sql`INSERT INTO app_push_subs(endpoint,user_id,p256dh,auth,user_agent) VALUES(${endpoint},${userId},${p256dh},${auth},${s(userAgent,200)})
  ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,user_agent=EXCLUDED.user_agent,updated_at=now()`;
 await sql`DELETE FROM app_push_subs WHERE user_id=${userId} AND endpoint NOT IN (SELECT endpoint FROM app_push_subs WHERE user_id=${userId} ORDER BY updated_at DESC LIMIT ${MAX_DEVICES})`;
}
export async function removeSubscription(sql,userId,endpoint){
 await sql`DELETE FROM app_push_subs WHERE user_id=${userId} AND endpoint=${s(endpoint,1000)}`;
}
export async function countDevices(sql,userId){
 const [r]=await sql`SELECT count(*)::int AS n FROM app_push_subs WHERE user_id=${userId}`;
 return r?.n||0;
}
export async function hasSubscription(sql,userId,endpoint){
 const [r]=await sql`SELECT 1 FROM app_push_subs WHERE user_id=${userId} AND endpoint=${s(endpoint,1000)}`;
 return !!r;
}

// ---------- Envoi ----------
/** Envoie l'événement à tous les appareils du compte. Retourne le nombre d'appareils joints. */
export async function notifyUser(sql,userId,key,vars={},{url='/app#/sites',endpoint}={}){
 if(!pushConfigured()||!userId||!T[key])return 0;
 try{
  const [u]=await sql`SELECT profile FROM app_users WHERE id=${userId}`;
  if(!u)return 0;
  const subs=endpoint?await sql`SELECT * FROM app_push_subs WHERE user_id=${userId} AND endpoint=${endpoint}`:await sql`SELECT * FROM app_push_subs WHERE user_id=${userId}`;
  if(!subs.length)return 0;
  const {title,body}=pushText(key,u.profile?.lang,vars);
  const payload={title,body,url,tag:key};
  let sent=0;
  await Promise.all(subs.map(async row=>{
   try{
    const r=await sendPush({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},payload);
    if(r.ok){sent++;await sql`UPDATE app_push_subs SET last_sent_at=now() WHERE endpoint=${row.endpoint}`;}
    else if(r.gone)await sql`DELETE FROM app_push_subs WHERE endpoint=${row.endpoint}`;
    else console.error('push',r.status);
   }catch(e){console.error('push',e?.message);}
  }));
  return sent;
 }catch(e){console.error('push',e?.message);return 0;}
}
/** Même chose, pour le compte qui correspond à un courriel (s'il existe). */
export async function notifyEmail(sql,email,key,vars,opts){
 if(!pushConfigured()||!email)return 0;
 try{
  const [u]=await sql`SELECT id FROM app_users WHERE lower(email)=${String(email).trim().toLowerCase()}`;
  return u?await notifyUser(sql,u.id,key,vars,opts):0;
 }catch(e){console.error('push',e?.message);return 0;}
}
