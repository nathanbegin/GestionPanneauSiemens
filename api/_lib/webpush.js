// Web Push sans dépendance : signature VAPID (RFC 8292) et chiffrement du contenu aes128gcm (RFC 8188 / RFC 8291).
// Variables : VAPID_PUBLIC_KEY (point P-256 non compressé, base64url), VAPID_PRIVATE_KEY (scalaire de 32 octets, base64url),
// VAPID_SUBJECT (mailto:… ou https://…, contact du service de notification). Générer une paire : node scripts/vapid-keys.mjs
import {createECDH,createHmac,createCipheriv,createPrivateKey,randomBytes,sign as cryptoSign,generateKeyPairSync} from 'node:crypto';

const b64u=buf=>Buffer.from(buf).toString('base64url');
const fromB64u=s=>Buffer.from(String(s||'').replace(/=+$/,''),'base64url');
const hmac=(key,data)=>createHmac('sha256',key).update(data).digest();

export const pushConfigured=()=>!!(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY);
export const vapidPublicKey=()=>process.env.VAPID_PUBLIC_KEY||'';

/** Nouvelle paire de clés VAPID {publicKey, privateKey} en base64url. */
export function generateVapidKeys(){
 const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const j=privateKey.export({format:'jwk'});
 return {publicKey:b64u(Buffer.concat([Buffer.from([4]),fromB64u(j.x),fromB64u(j.y)])),privateKey:j.d};
}

function vapidKey(pub,priv){
 const p=fromB64u(pub);
 if(p.length!==65||p[0]!==4)throw Error('VAPID_PUBLIC_KEY invalide.');
 return createPrivateKey({key:{kty:'EC',crv:'P-256',x:b64u(p.subarray(1,33)),y:b64u(p.subarray(33)),d:String(priv).replace(/=+$/,'')},format:'jwk'});
}

/** En-tête Authorization VAPID pour l'origine du service de notification. */
export function vapidHeader(endpoint,{publicKey=process.env.VAPID_PUBLIC_KEY,privateKey=process.env.VAPID_PRIVATE_KEY,subject=process.env.VAPID_SUBJECT,now=Date.now()}={}){
 const aud=new URL(endpoint).origin;
 const header=b64u(JSON.stringify({typ:'JWT',alg:'ES256'}));
 const claims=b64u(JSON.stringify({aud,exp:Math.floor(now/1000)+12*3600,sub:subject||'https://www.disjonio.app'}));
 const data=`${header}.${claims}`;
 const sig=cryptoSign('sha256',Buffer.from(data),{key:vapidKey(publicKey,privateKey),dsaEncoding:'ieee-p1363'});
 return `vapid t=${data}.${b64u(sig)}, k=${publicKey}`;
}

/** Chiffre le contenu pour un abonnement {keys:{p256dh,auth}} (un seul enregistrement aes128gcm). */
export function encryptPayload(payload,{p256dh,auth},{salt=randomBytes(16),ecdh}={}){
 const uaPublic=fromB64u(p256dh),authSecret=fromB64u(auth);
 if(uaPublic.length!==65||authSecret.length<16)throw Error('Clés d’abonnement invalides.');
 if(!ecdh){ecdh=createECDH('prime256v1');ecdh.generateKeys();}
 const asPublic=ecdh.getPublicKey();
 const secret=ecdh.computeSecret(uaPublic);
 const prkKey=hmac(authSecret,secret);
 const ikm=hmac(prkKey,Buffer.concat([Buffer.from('WebPush: info\0'),uaPublic,asPublic,Buffer.from([1])]));
 const prk=hmac(salt,ikm);
 const cek=hmac(prk,Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0,16);
 const nonce=hmac(prk,Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0,12);
 const plain=Buffer.concat([Buffer.from(typeof payload==='string'?payload:JSON.stringify(payload)),Buffer.from([2])]);
 if(plain.length>3993)throw Error('Notification trop longue.');
 const cipher=createCipheriv('aes-128-gcm',cek,nonce);
 const body=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
 const head=Buffer.alloc(21);salt.copy(head,0);head.writeUInt32BE(4096,16);head[20]=asPublic.length;
 return Buffer.concat([head,asPublic,body]);
}

// Seuls les services de notification des navigateurs reçoivent des requêtes (pas d'adresse arbitraire fournie par un client).
const PUSH_HOSTS=['fcm.googleapis.com','android.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com','notify.windows.com'];
export function validEndpoint(endpoint){
 try{
  const u=new URL(String(endpoint));
  if(u.protocol!=='https:'||u.port||u.username||u.password)return false;
  const host=u.hostname.toLowerCase();
  return PUSH_HOSTS.some(h=>host===h||host.endsWith('.'+h));
 }catch{return false;}
}

/** Envoie une notification. Retourne {ok, gone, status} ; gone = abonnement expiré à supprimer. */
export async function sendPush(sub,payload,{ttl=86400,urgency='normal',fetchImpl=fetch}={}){
 if(!pushConfigured())return {ok:false,status:0};
 if(!validEndpoint(sub.endpoint))return {ok:false,gone:true,status:0};
 const body=encryptPayload(payload,sub.keys);
 const r=await fetchImpl(sub.endpoint,{method:'POST',headers:{Authorization:vapidHeader(sub.endpoint),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(ttl),Urgency:urgency},body,signal:AbortSignal.timeout(8000)});
 return {ok:r.status>=200&&r.status<300,gone:r.status===404||r.status===410,status:r.status};
}
