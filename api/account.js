// Profil, mot de passe, suppression du compte et import de l'ancienne version (clé d'accès unique).
import {createHash,timingSafeEqual} from 'node:crypto';
import {getSql} from './_lib/db.js';
import {route,body,HttpError,clientIp} from './_lib/http.js';
import {requireUser,publicUser,verifyPassword,hashPassword,checkPassword,newId,rateLimit,recordAttempt,clearSessionCookie,readToken} from './_lib/auth.js';
import {normalize,highestPosition,resize,FEEDBACK_CATEGORIES,LABEL_REQUEST_CATEGORY,formatRbq,cleanWorkers} from '../public/model.js';
import {decodeLogo} from './_lib/pdf.js';
import {entitlement} from './_lib/plans.js';
import {adminEmails} from './_lib/auth.js';
import {PDFDocument} from 'pdf-lib';
import {loadPdfSettings} from './_lib/footers.js';
import {teamAction} from './_lib/team.js';
import {shareAction} from './_lib/shares.js';
import {pushConfigured,vapidPublicKey} from './_lib/webpush.js';
import {saveSubscription,removeSubscription,countDevices,hasSubscription,notifyDevices,listDevices,deviceEndpoint} from './_lib/push.js';

const s=(v,max)=>String(v??'').trim().slice(0,max);
function cleanProfile(p={},prev={}){
 const out={lang:p.lang==='en'?'en':'fr',accountType:p.accountType==='pro'?'pro':'particulier',company:s(p.company,120),licence:s(p.licence,60),phone:s(p.phone,40),proEmail:s(p.proEmail,200),address:s(p.address,200)};
 // Licence RBQ : vérifiée seulement quand elle change (les profils existants ne sont pas bloqués).
 if(out.licence&&out.licence!==String(prev.licence||'')){const f=formatRbq(out.licence);if(f===null)throw new HttpError(400,'Le numéro de licence RBQ compte 10 chiffres (ex. 1234-5678-90).');out.licence=f;}
 // Travailleurs et avancement du profil d'entreprise : conservés quand le formulaire ne les envoie pas.
 out.workers=p.workers===undefined?cleanWorkers(prev.workers):cleanWorkers(p.workers);
 const st=p.companySetup?.state;
 if(['later','done'].includes(st))out.companySetup={state:st,at:st===prev.companySetup?.state&&prev.companySetup?.at||new Date().toISOString()};
 else if(prev.companySetup)out.companySetup=prev.companySetup;
 return out;
}
const same=(a,b)=>{const h=v=>createHash('sha256').update(String(v)).digest();return timingSafeEqual(h(a),h(b));};

export default route(['GET','PUT','POST','DELETE'],async(req,res)=>{
 const sql=await getSql();
 const user=await requireUser(req,sql);
 const action=String(req.query?.action||'');
 // Équipes (invitations, annuaire, demandes, gestion).
 if(['team-shares','team-share','team-unshare'].includes(action)){const r=await shareAction(sql,req,res,user,action,req.method==='GET'?{}:body(req));if(r!==false)return r;}
 if(action.startsWith('team')){const r=await teamAction(sql,req,res,user,action,req.method==='GET'?{}:body(req));if(r!==false)return r;}
 // Image de marque des PDF (logo, couleurs, pied de page).
 const canBrand=async()=>adminEmails().includes(user.email)||!!(await entitlement(sql,user.id)).plan.features?.branding;
 // Un compte électricien peut préparer son image de marque dès l'inscription ; elle s'applique aux PDF avec un forfait qui l'inclut (api/report.js).
 const canEditBrand=async()=>user.profile?.accountType==='pro'||await canBrand();
 if(req.method==='GET'&&action==='branding'){const ps=await loadPdfSettings(sql);return res.status(200).json({branding:user.branding||{},allowed:await canBrand(),editable:await canEditBrand(),footers:(ps.footers||[]).map(({id,label,text})=>({id,label,text})),legal:ps.legal||''});}
 // Notifications push : clé publique, appareils inscrits, abonnement, retrait et essai (cet appareil ou un autre du compte).
 if(action.startsWith('push')){
  const d=req.method==='GET'?{}:body(req);
  // Appareil visé : identifiant court de la liste, sinon l'adresse d'abonnement de l'appareil qui fait la demande.
  const target=async()=>d.device?await deviceEndpoint(sql,user.id,String(d.device)):d.endpoint?String(d.endpoint):null;
  if(req.method==='GET'&&action==='push'){
   const endpoint=req.query?.endpoint?String(req.query.endpoint):'';
   const list=await listDevices(sql,user.id,endpoint);
   return res.status(200).json({available:pushConfigured(),publicKey:vapidPublicKey(),devices:list.length,subscribed:list.some(x=>x.current),list});
  }
  if(req.method==='POST'&&action==='push-subscribe'){
   if(!pushConfigured())throw new HttpError(503,'Les notifications ne sont pas encore activées sur ce serveur.');
   await rateLimit(sql,'push:'+user.id,20,60);await recordAttempt(sql,'push:'+user.id);
   await saveSubscription(sql,user.id,d.subscription,req.headers['user-agent']);
   return res.status(201).json({ok:true,devices:await countDevices(sql,user.id)});
  }
  if(req.method==='POST'&&action==='push-unsubscribe'){const ep=await target();if(ep)await removeSubscription(sql,user.id,ep);return res.status(200).json({ok:true,devices:await countDevices(sql,user.id)});}
  if(req.method==='POST'&&action==='push-test'){
   await rateLimit(sql,'pushtest:'+user.id,10,10);await recordAttempt(sql,'pushtest:'+user.id);
   const ep=await target();
   if(!ep)throw new HttpError(404,'Cet appareil n’est plus inscrit aux notifications.');
   const r=await notifyDevices(sql,user.id,'test',{},{url:'/app#/compte',endpoint:ep});
   if(r.gone)throw new HttpError(410,'Cet appareil ne reçoit plus les notifications (app désinstallée ou autorisation retirée). Il a été retiré de la liste.');
   if(!r.sent)throw new HttpError(502,'La notification d’essai n’a pas pu être envoyée à cet appareil. Réessayez dans un moment.');
   return res.status(200).json({ok:true,sent:r.sent});
  }
 }
 if(req.method==='GET')return res.status(200).json({user:publicUser(user)});
 const data=body(req);
 if(req.method==='PUT'&&action==='branding'){
  if(!await canEditBrand())throw new HttpError(402,'La personnalisation des documents est incluse dans les forfaits Électricien.',{quota:true});
  const color=v=>{const c=String(v||'').trim();if(!c)return '';if(!/^#[0-9a-fA-F]{6}$/.test(c))throw new HttpError(400,'Couleur invalide (format #RRVVBB).');return c.toLowerCase();};
  const branding={primary:color(data.primary),accent:color(data.accent),tableHead:color(data.tableHead),footer:s(data.footer,140),footerId:s(data.footerId,40)};
  if(branding.footerId){const ps=await loadPdfSettings(sql);if(!(ps.footers||[]).some(f=>f.id===branding.footerId))throw new HttpError(400,'Modèle de pied de page introuvable.');}
  if(data.logo){
   let l;try{l=decodeLogo(data.logo);}catch(e){throw new HttpError(400,e.message);}
   if(!l)throw new HttpError(400,'Le logo doit être une image PNG ou JPEG.');
   // Vérifie que l'image s'intègre réellement dans un PDF.
   try{const doc=await PDFDocument.create();l.type==='png'?await doc.embedPng(l.buf):await doc.embedJpg(l.buf);}catch{throw new HttpError(400,'Image du logo illisible.');}
   branding.logo=String(data.logo);
  }
  const [u]=await sql`UPDATE app_users SET branding=${JSON.stringify(branding)}::jsonb,updated_at=now() WHERE id=${user.id} RETURNING branding`;
  return res.status(200).json({branding:u.branding,brand:{logo:!!u.branding?.logo,colors:!!(u.branding?.primary||u.branding?.accent)}});
 }
 if(req.method==='PUT'&&action==='password'){
  await rateLimit(sql,'pwd:'+user.id,8,15);
  // Compte créé par connexion externe : aucun mot de passe actuel à vérifier.
  if(user.password_hash&&!await verifyPassword(String(data.current||''),user.password_hash)){await recordAttempt(sql,'pwd:'+user.id);throw new HttpError(400,'Mot de passe actuel incorrect.');}
  checkPassword(data.password);
  const hash=await hashPassword(data.password);
  await sql`UPDATE app_users SET password_hash=${hash},updated_at=now() WHERE id=${user.id}`;
  // Ferme les autres sessions.
  const current=createHash('sha256').update(readToken(req).token).digest('hex');
  await sql`DELETE FROM app_sessions WHERE user_id=${user.id} AND id<>${current}`;
  return res.status(200).json({ok:true});
 }
 if(req.method==='PUT'){
  const name=s(data.name,100);if(!name)throw new HttpError(400,'Indiquez votre nom.');
  // Les mentions d'acceptation des conditions et d'origine du compte ne se modifient pas depuis le profil.
  const keep=Object.fromEntries(['termsVersion','termsAcceptedAt','signupVia'].filter(k=>user.profile?.[k]!==undefined).map(k=>[k,user.profile[k]]));
  const profile={...cleanProfile(data.profile,user.profile||{}),...keep};
  const [u]=await sql`UPDATE app_users SET name=${name},profile=${JSON.stringify(profile)}::jsonb,updated_at=now() WHERE id=${user.id} RETURNING *`;
  return res.status(200).json({user:publicUser(u)});
 }
 if(req.method==='DELETE'){
  // Sans mot de passe (connexion externe), on demande de taper SUPPRIMER.
  const confirmed=user.password_hash?await verifyPassword(String(data.password||''),user.password_hash):String(data.password||'').trim().toUpperCase()==='SUPPRIMER';
  if(!confirmed)throw new HttpError(400,'Mot de passe incorrect. Le compte n’a pas été supprimé.');
  await sql`DELETE FROM app_users WHERE id=${user.id}`;
  clearSessionCookie(req,res);
  return res.status(200).json({ok:true});
 }
 if(req.method==='POST'&&action==='feedback'){
  // Suggestion d'amélioration : 10 envois par heure au maximum.
  await rateLimit(sql,'fb:'+user.id,10,60);
  const category=[...FEEDBACK_CATEGORIES,LABEL_REQUEST_CATEGORY].includes(data.category)?data.category:'Suggestion';
  const message=s(data.message,3000);
  if(message.length<5)throw new HttpError(400,'Décrivez votre suggestion en quelques mots.');
  const client=['web','ios','android'].includes(data.client)?data.client:'web';
  await recordAttempt(sql,'fb:'+user.id);
  await sql`INSERT INTO app_feedback(user_id,email,name,category,message,page,app_version,client) VALUES(${user.id},${user.email},${user.name},${category},${message},${s(data.page,200)},${s(data.version,20)},${client})`;
  return res.status(201).json({ok:true});
 }
 if(req.method==='POST'&&action==='legacy-import'){
  // Copie (sans rien supprimer) les panneaux de la version 1.x protégés par PANEL_ACCESS_KEY.
  await rateLimit(sql,'legacy:'+clientIp(req),6,30);
  if(!process.env.PANEL_ACCESS_KEY)throw new HttpError(404,'Aucune ancienne version n’est configurée sur ce serveur.');
  if(!same(String(data.key||''),process.env.PANEL_ACCESS_KEY)){await recordAttempt(sql,'legacy:'+clientIp(req));throw new HttpError(401,'Clé d’accès de l’ancienne version incorrecte.');}
  const panels=[];
  try{const [row]=await sql`SELECT circuits FROM panel_state WHERE id=1`;if(row)panels.push({name:'Panneau principal',kind:'Principal',circuits:row.circuits});}catch{}
  try{for(const r of await sql`SELECT name,circuits FROM panels_extra ORDER BY name`)panels.push({name:r.name,kind:'Sous-panneau',circuits:r.circuits});}catch{}
  if(!panels.length)throw new HttpError(404,'Aucun panneau trouvé dans l’ancienne version.');
  const siteId=newId();
  await sql`INSERT INTO app_sites(id,user_id,name,notes) VALUES(${siteId},${user.id},${s(data.siteName,100)||'Ma maison'},'Importé depuis la version 1.x.')`;
  for(const p of panels){
   let circuits=normalize(p.circuits),positions=Math.max(32,highestPosition(circuits));if(positions%2)positions++;
   circuits=resize(circuits,positions);
   await sql`INSERT INTO app_panels(id,user_id,site_id,name,kind,positions,details,circuits) VALUES(${newId()},${user.id},${siteId},${s(p.name,100)},${p.kind},${positions},${JSON.stringify({brand:'Siemens',model:'EQ',mainAmps:200,voltage:'120/240 V monophasé'})}::jsonb,${JSON.stringify(circuits)}::jsonb)`;
  }
  return res.status(201).json({siteId,count:panels.length});
 }
 throw new HttpError(404,'Action inconnue.');
});
