import test from 'node:test';import assert from 'node:assert/strict';
import {createECDH,createHmac,createDecipheriv,createPublicKey,verify} from 'node:crypto';
import {generateVapidKeys,vapidHeader,encryptPayload,validEndpoint,sendPush} from '../api/_lib/webpush.js';
import {pushText,PUSH_EVENTS,deviceId,deviceLabel,listDevices,deviceEndpoint,notifyDevices,notifyAdminsNewUser} from '../api/_lib/push.js';

const hmac=(k,d)=>createHmac('sha256',k).update(d).digest();
// Déchiffrement côté navigateur (RFC 8291), écrit indépendamment pour vérifier le chiffrement du serveur.
function uaDecrypt(buf,ua,authSecret){
 const salt=buf.subarray(0,16),rs=buf.readUInt32BE(16),idlen=buf[20],asPublic=buf.subarray(21,21+idlen),ct=buf.subarray(21+idlen);
 assert.equal(rs,4096);assert.equal(idlen,65);
 const secret=ua.computeSecret(asPublic);
 const ikm=hmac(hmac(authSecret,secret),Buffer.concat([Buffer.from('WebPush: info\0'),ua.getPublicKey(),asPublic,Buffer.from([1])]));
 const prk=hmac(salt,ikm);
 const d=createDecipheriv('aes-128-gcm',hmac(prk,Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0,16),hmac(prk,Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0,12));
 d.setAuthTag(ct.subarray(ct.length-16));
 const plain=Buffer.concat([d.update(ct.subarray(0,ct.length-16)),d.final()]);
 assert.equal(plain[plain.length-1],2,'délimiteur du dernier enregistrement');
 return plain.subarray(0,plain.length-1).toString();
}
const browser=()=>{const ua=createECDH('prime256v1');ua.generateKeys();const auth=Buffer.from('0123456789abcdef');return {ua,auth,keys:{p256dh:ua.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}};};

test('chiffrement aes128gcm lisible par le navigateur',()=>{
 const b=browser();
 const payload={title:'Invitation d’équipe',body:'Électricité Exemple vous invite.',url:'/app#/equipe'};
 const out=encryptPayload(payload,b.keys);
 assert.deepEqual(JSON.parse(uaDecrypt(out,b.ua,b.auth)),payload);
 assert.notDeepEqual(encryptPayload(payload,b.keys),out,'sel et clé éphémère neufs à chaque envoi');
 assert.throws(()=>encryptPayload('x'.repeat(4000),b.keys));
 assert.throws(()=>encryptPayload('x',{p256dh:'abc',auth:'def'}));
});

test('jeton VAPID signé ES256 pour l’origine du service',()=>{
 const k=generateVapidKeys();
 assert.equal(Buffer.from(k.publicKey,'base64url').length,65);
 const hdr=vapidHeader('https://fcm.googleapis.com/fcm/send/abc',{...k,subject:'mailto:test@example.com',now:Date.UTC(2026,11,16)});
 const [,t,key]=hdr.match(/^vapid t=([^,]+), k=(.+)$/);
 assert.equal(key,k.publicKey);
 const [h,c,s]=t.split('.');
 assert.deepEqual(JSON.parse(Buffer.from(h,'base64url')),{typ:'JWT',alg:'ES256'});
 const claims=JSON.parse(Buffer.from(c,'base64url'));
 assert.equal(claims.aud,'https://fcm.googleapis.com');assert.equal(claims.sub,'mailto:test@example.com');
 assert.equal(claims.exp,Date.UTC(2026,11,16)/1000+12*3600);
 const p=Buffer.from(k.publicKey,'base64url');
 const pub=createPublicKey({key:{kty:'EC',crv:'P-256',x:p.subarray(1,33).toString('base64url'),y:p.subarray(33).toString('base64url')},format:'jwk'});
 assert.ok(verify('sha256',Buffer.from(h+'.'+c),{key:pub,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
});

test('seuls les services de notification des navigateurs sont joints',()=>{
 for(const u of ['https://fcm.googleapis.com/fcm/send/x','https://updates.push.services.mozilla.com/wpush/v2/x','https://web.push.apple.com/QAB','https://wns2-par02p.notify.windows.com/w/?token=x'])assert.ok(validEndpoint(u),u);
 for(const u of ['http://fcm.googleapis.com/x','https://evil.example/fcm.googleapis.com','https://fcm.googleapis.com.evil.example/x','https://fcm.googleapis.com:8443/x','https://localhost/x','pas une adresse','https://u:p@fcm.googleapis.com/x'])assert.ok(!validEndpoint(u),u);
});

test('envoi : en-têtes, abonnement expiré, clés absentes',async()=>{
 const b=browser(),k=generateVapidKeys();
 const old={...process.env};
 delete process.env.VAPID_PUBLIC_KEY;delete process.env.VAPID_PRIVATE_KEY;
 assert.deepEqual(await sendPush({endpoint:'https://fcm.googleapis.com/x',keys:b.keys},{}),{ok:false,status:0});
 Object.assign(process.env,{VAPID_PUBLIC_KEY:k.publicKey,VAPID_PRIVATE_KEY:k.privateKey,VAPID_SUBJECT:'mailto:test@example.com'});
 let seen;
 const r=await sendPush({endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys:b.keys},{title:'T'},{fetchImpl:async(url,o)=>{seen={url,...o};return {status:201};}});
 assert.deepEqual(r,{ok:true,gone:false,status:201});
 assert.equal(seen.headers['Content-Encoding'],'aes128gcm');assert.equal(seen.headers.TTL,'86400');
 assert.match(seen.headers.Authorization,/^vapid t=.+, k=/);
 assert.deepEqual(JSON.parse(uaDecrypt(seen.body,b.ua,b.auth)),{title:'T'});
 assert.equal((await sendPush({endpoint:'https://fcm.googleapis.com/x',keys:b.keys},{},{fetchImpl:async()=>({status:410})})).gone,true);
 assert.equal((await sendPush({endpoint:'https://evil.example/x',keys:b.keys},{},{fetchImpl:async()=>{throw Error('ne doit pas être appelé');}})).gone,true);
 process.env=old;
});

test('textes des notifications en français et en anglais',()=>{
 for(const k of PUSH_EVENTS)for(const lang of ['fr','en']){const t=pushText(k,lang,{owner:'O',name:'N',who:'W',site:'S',email:'e@x.ca'});assert.ok(t.title&&t.body,k+' '+lang);assert.ok(!/undefined/.test(t.title+t.body),k);}
 assert.equal(pushText('joinRequest','en',{name:'Ana'}).body,'Ana asks to join your team.');
 assert.match(pushText('handoffTransfer','fr',{who:'Luc',site:'Chalet'}).body,/« Chalet »/);
});

test('noms des appareils tirés du navigateur',()=>{
 assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'),'iPhone · Safari');
 assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'),'Android · Chrome');
 assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'),'Windows · Edge');
 assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Gecko/20100101 Firefox/133.0'),'Mac · Firefox');
 assert.equal(deviceLabel(''),'');
 assert.equal(deviceId('https://fcm.googleapis.com/a'),deviceId('https://fcm.googleapis.com/a'));
 assert.notEqual(deviceId('https://fcm.googleapis.com/a'),deviceId('https://fcm.googleapis.com/b'));
 assert.equal(deviceId('x').length,22);
});

// Base de données simulée : répond selon le texte de la requête.
function fakeSql(rows,user={profile:{lang:'fr'}}){
 const log=[];
 const sql=(parts,...vals)=>{const q=parts.join('?');log.push({q,vals});
  if(/FROM app_users/.test(q))return Promise.resolve([user]);
  if(/^\s*DELETE FROM app_push_subs WHERE endpoint/.test(q)){const i=rows.findIndex(r=>r.endpoint===vals[0]);if(i>=0)rows.splice(i,1);return Promise.resolve([]);}
  if(/UPDATE app_push_subs/.test(q))return Promise.resolve([]);
  if(/FROM app_push_subs/.test(q)){const uid=vals[0];let r=rows.filter(x=>x.user_id===uid);if(vals[1])r=r.filter(x=>x.endpoint===vals[1]);return Promise.resolve(r);}
  return Promise.resolve([]);};
 return {sql,log};
}
test('liste des appareils et essai sur un seul appareil',async()=>{
 const k=generateVapidKeys();process.env.VAPID_PUBLIC_KEY=k.publicKey;process.env.VAPID_PRIVATE_KEY=k.privateKey;
 const ua=createECDH('prime256v1');ua.generateKeys();
 const keys={p256dh:ua.getPublicKey().toString('base64url'),auth:Buffer.alloc(16,7).toString('base64url')};
 const rows=[
  {endpoint:'https://web.push.apple.com/aaa',user_id:'u1',...keys,user_agent:'(iPhone) Version/18 Safari/604.1',created_at:'2026-12-16',last_sent_at:null},
  {endpoint:'https://fcm.googleapis.com/fcm/send/bbb',user_id:'u1',...keys,user_agent:'(Windows NT 10.0) Chrome/131.0 Safari/537.36',created_at:'2026-12-15',last_sent_at:null},
  {endpoint:'https://fcm.googleapis.com/fcm/send/zzz',user_id:'u2',...keys,user_agent:'',created_at:'2026-12-15',last_sent_at:null},
 ];
 const {sql}=fakeSql(rows);
 const list=await listDevices(sql,'u1','https://web.push.apple.com/aaa');
 assert.deepEqual(list.map(d=>[d.label,d.current]),[['iPhone · Safari',true],['Windows · Chrome',false]]);
 assert.ok(list.every(d=>!('endpoint' in d)),'l’adresse d’abonnement ne sort pas du serveur');
 assert.equal(await deviceEndpoint(sql,'u1',list[1].id),'https://fcm.googleapis.com/fcm/send/bbb');
 assert.equal(await deviceEndpoint(sql,'u1',deviceId('https://fcm.googleapis.com/fcm/send/zzz')),null,'appareil d’un autre compte');
 const real=globalThis.fetch;const hits=[];
 try{
  globalThis.fetch=async url=>{hits.push(url);return {status:201};};
  const r=await notifyDevices(sql,'u1','test',{},{endpoint:'https://fcm.googleapis.com/fcm/send/bbb'});
  assert.deepEqual(r,{sent:1,gone:0,failed:0});
  assert.deepEqual(hits,['https://fcm.googleapis.com/fcm/send/bbb']);
  globalThis.fetch=async()=>({status:410});
  const g=await notifyDevices(sql,'u1','test',{},{endpoint:'https://web.push.apple.com/aaa'});
  assert.deepEqual(g,{sent:0,gone:1,failed:0});
  assert.equal(rows.some(x=>x.endpoint==='https://web.push.apple.com/aaa'),false,'appareil expiré retiré');
 }finally{globalThis.fetch=real;delete process.env.VAPID_PUBLIC_KEY;delete process.env.VAPID_PRIVATE_KEY;}
});

test('nouvelle inscription : avis aux administrateurs seulement',async()=>{
 const k=generateVapidKeys();process.env.VAPID_PUBLIC_KEY=k.publicKey;process.env.VAPID_PRIVATE_KEY=k.privateKey;
 process.env.ADMIN_EMAILS='admin@exemple.ca';
 const ua=createECDH('prime256v1');ua.generateKeys();
 const keys={p256dh:ua.getPublicKey().toString('base64url'),auth:Buffer.alloc(16,7).toString('base64url')};
 const rows=[{endpoint:'https://fcm.googleapis.com/fcm/send/admin',user_id:'adm',...keys},{endpoint:'https://fcm.googleapis.com/fcm/send/autre',user_id:'reg',...keys}];
 const looked=[];
 const sql=(parts,...vals)=>{const q=parts.join('?');
  if(/lower\(email\)/.test(q)){looked.push(vals[0]);return Promise.resolve(vals[0]==='admin@exemple.ca'?[{id:'adm'}]:[{id:'reg'}]);}
  if(/FROM app_users/.test(q))return Promise.resolve([{profile:{lang:'fr'}}]);
  if(/FROM app_push_subs/.test(q))return Promise.resolve(rows.filter(r=>r.user_id===vals[0]));
  return Promise.resolve([]);};
 const real=globalThis.fetch;const hits=[];
 try{
  globalThis.fetch=async url=>{hits.push(url);return {status:201};};
  assert.equal(await notifyAdminsNewUser(sql,{name:'Marie',email:'marie@exemple.ca',profile:{accountType:'pro',signupVia:'google'}}),1);
  assert.deepEqual(hits,['https://fcm.googleapis.com/fcm/send/admin']);
  assert.deepEqual(looked,['admin@exemple.ca']);
  hits.length=0;
  assert.equal(await notifyAdminsNewUser(sql,{name:'Admin',email:'Admin@exemple.ca',profile:{}}),0,'pas d’avis pour sa propre inscription');
  assert.deepEqual(hits,[]);
  const t=pushText('newSignup','fr',{name:'Marie',email:'marie@exemple.ca',type:'pro',via:'Google'});
  assert.equal(t.body,'Marie (marie@exemple.ca) vient de créer un compte Électricien / entrepreneur avec Google.');
 }finally{globalThis.fetch=real;delete process.env.VAPID_PUBLIC_KEY;delete process.env.VAPID_PRIVATE_KEY;delete process.env.ADMIN_EMAILS;}
});
