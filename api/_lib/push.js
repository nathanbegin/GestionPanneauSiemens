// Notifications push sur les appareils où l'application est installée : abonnements par appareil et envoi par événement.
// Les envois ne bloquent jamais l'action qui les déclenche (une erreur est seulement journalisée).
import {sendPush,pushConfigured,validEndpoint} from './webpush.js';
import {normLang} from './i18n.js';
import {HttpError} from './http.js';
import {createHash} from 'node:crypto';
import {adminEmails} from './auth.js';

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
 newSignup:{fr:({name,email,type,via})=>({title:'Nouvelle inscription',body:`${name} (${email}) vient de créer un compte ${type==='pro'?'Électricien / entrepreneur':'Particulier'}${via?` avec ${via}`:''}.`}),en:({name,email,type,via})=>({title:'New sign-up',body:`${name} (${email}) just created ${type==='pro'?'an Electrician / contractor':'an Individual'} account${via?` with ${via}`:''}.`})},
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
// Identifiant court d'un appareil (l'adresse d'abonnement n'est jamais renvoyée au navigateur).
export const deviceId=endpoint=>createHash('sha256').update(String(endpoint)).digest('base64url').slice(0,22);
// Nom lisible tiré du navigateur : « iPhone · Safari », « Windows · Edge »…
export function deviceLabel(ua=''){
 const u=String(ua);
 const os=/iPad/.test(u)?'iPad':/iPhone|iPod/.test(u)?'iPhone':/Android/.test(u)?'Android':/CrOS/.test(u)?'ChromeOS':/Windows/.test(u)?'Windows':/Macintosh|Mac OS X/.test(u)?'Mac':/Linux/.test(u)?'Linux':'';
 const br=/EdgiOS|EdgA?\//.test(u)?'Edge':/SamsungBrowser/.test(u)?'Samsung Internet':/OPR\/|Opera/.test(u)?'Opera':/FxiOS|Firefox\//.test(u)?'Firefox':/CriOS|Chrome\//.test(u)?'Chrome':/Safari\//.test(u)?'Safari':'';
 return [os,br].filter(Boolean).join(' · ');
}
/** Appareils inscrits du compte, du plus récent au plus ancien. current = l'appareil qui fait la demande. */
export async function listDevices(sql,userId,currentEndpoint){
 const rows=await sql`SELECT endpoint,user_agent,created_at,last_sent_at FROM app_push_subs WHERE user_id=${userId} ORDER BY created_at DESC`;
 return rows.map(r=>({id:deviceId(r.endpoint),label:deviceLabel(r.user_agent),createdAt:r.created_at,lastSentAt:r.last_sent_at,current:!!currentEndpoint&&r.endpoint===currentEndpoint}));
}
/** Retrouve l'adresse d'un appareil du compte à partir de son identifiant court. */
export async function deviceEndpoint(sql,userId,id){
 if(!id)return null;
 const rows=await sql`SELECT endpoint FROM app_push_subs WHERE user_id=${userId}`;
 return rows.find(r=>deviceId(r.endpoint)===String(id))?.endpoint||null;
}
export async function hasSubscription(sql,userId,endpoint){
 const [r]=await sql`SELECT 1 FROM app_push_subs WHERE user_id=${userId} AND endpoint=${s(endpoint,1000)}`;
 return !!r;
}

// ---------- Envoi ----------
// Envoie à une liste d'abonnements ; un appareil désinstallé ou sans autorisation (404/410) est retiré.
async function sendRows(sql,rows,payload){
 const out={sent:0,gone:0,failed:0};
 await Promise.all(rows.map(async row=>{
  try{
   const r=await sendPush({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},payload);
   if(r.ok){out.sent++;await sql`UPDATE app_push_subs SET last_sent_at=now() WHERE endpoint=${row.endpoint}`;}
   else if(r.gone){out.gone++;await sql`DELETE FROM app_push_subs WHERE endpoint=${row.endpoint}`;}
   else{out.failed++;console.error('push',r.status);}
  }catch(e){out.failed++;console.error('push',e?.message);}
 }));
 return out;
}
/** Envoie l'événement aux appareils du compte (ou à un seul avec endpoint). Retourne {sent,gone,failed}. */
export async function notifyDevices(sql,userId,key,vars={},{url='/app#/sites',endpoint}={}){
 const none={sent:0,gone:0,failed:0};
 if(!pushConfigured()||!userId||!T[key])return none;
 try{
  const [u]=await sql`SELECT profile FROM app_users WHERE id=${userId}`;
  if(!u)return none;
  const subs=endpoint?await sql`SELECT * FROM app_push_subs WHERE user_id=${userId} AND endpoint=${endpoint}`:await sql`SELECT * FROM app_push_subs WHERE user_id=${userId}`;
  if(!subs.length)return none;
  const {title,body}=pushText(key,u.profile?.lang,vars);
  return await sendRows(sql,subs,{title,body,url,tag:key});
 }catch(e){console.error('push',e?.message);return none;}
}
/** Envoie l'événement à tous les appareils du compte. Retourne le nombre d'appareils joints. */
export async function notifyUser(sql,userId,key,vars,opts){
 return (await notifyDevices(sql,userId,key,vars,opts)).sent;
}
/** Même chose, pour le compte qui correspond à un courriel (s'il existe). */
export async function notifyEmail(sql,email,key,vars,opts){
 if(!pushConfigured()||!email)return 0;
 try{
  const [u]=await sql`SELECT id FROM app_users WHERE lower(email)=${String(email).trim().toLowerCase()}`;
  return u?await notifyUser(sql,u.id,key,vars,opts):0;
 }catch(e){console.error('push',e?.message);return 0;}
}
/** Nouvelle inscription : avertit seulement les comptes administrateurs (ADMIN_EMAILS), jamais les autres utilisateurs. */
const VIA={google:'Google',apple:'Apple',microsoft:'Microsoft'};
export async function notifyAdminsNewUser(sql,user){
 if(!pushConfigured()||!user)return 0;
 const admins=adminEmails().filter(e=>e!==String(user.email||'').toLowerCase());
 let sent=0;
 for(const email of admins)sent+=await notifyEmail(sql,email,'newSignup',{name:user.name||'',email:user.email||'',type:user.profile?.accountType,via:VIA[user.profile?.signupVia]||''},{url:'/app#/admin'});
 return sent;
}
