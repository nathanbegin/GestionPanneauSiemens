// Passage du bac à sable au mode réel : les identifiants Stripe du bac à sable restés en base sont recréés.
import test from 'node:test';import assert from 'node:assert/strict';
import {eventMatchesMode,syncPlanPrices,syncPackPrice,ensureCustomer,liveSubscriptionOrRetire} from '../api/_lib/stripe.js';

// Faux Stripe : seuls les objets créés avec la clé courante existent.
function fakeStripe(){
 const objs=new Map(),calls=[];let n=0;
 globalThis.fetch=async(url,{method,body})=>{
  const path=url.replace('https://api.stripe.com/v1','').split('?')[0];calls.push(method+' '+path);
  const p=new URLSearchParams(body||'');const json=(status,data)=>({ok:status<300,status,json:async()=>data});
  const missing=()=>json(404,{error:{code:'resource_missing',message:'No such object'}});
  const m=path.match(/^\/(products|prices|customers|subscriptions)(?:\/(.+))?$/);
  if(m&&m[2]){const o=objs.get(m[2]);if(!o)return missing();if(method==='POST'&&p.get('active')==='false')o.active=false;return json(200,o);}
  if(m&&method==='POST'){const id={products:'prod',prices:'price',customers:'cus'}[m[1]]+'_live'+(++n);
   const o={id,active:true,unit_amount:Number(p.get('unit_amount'))||undefined,product:p.get('product')||undefined};objs.set(id,o);return json(200,o);}
  return json(400,{error:{message:'non géré'}});
 };
 return {objs,calls};
}
// Faux client SQL : renvoie la ligne mise à jour à partir des valeurs interpolées.
const fakeSql=row=>{const log=[];const sql=(strings,...v)=>{log.push(strings.join('?'));
 if(/UPDATE app_plans/.test(strings.join('')))return [{...row,stripe_product:v[0],stripe_price_month:v[1],stripe_price_year:v[2]}];
 if(/UPDATE app_packs/.test(strings.join('')))return [{...row,stripe_price:v[0]}];return [];};sql.log=log;return sql;};

test('événements de webhook filtrés selon le mode de la clé',()=>{
 assert.equal(eventMatchesMode({livemode:true},'rk_live_x'),true);
 assert.equal(eventMatchesMode({livemode:false},'rk_live_x'),false);
 assert.equal(eventMatchesMode({livemode:false},'rk_test_x'),true);
 assert.equal(eventMatchesMode({livemode:true},'sk_test_x'),false);
});
test('forfait avec identifiants du bac à sable : nouveau produit et nouveaux prix en mode réel',async()=>{
 process.env.STRIPE_SECRET_KEY='rk_live_test';const {calls}=fakeStripe();
 const plan={id:'proprietaire',name:'Propriétaire',price_month:399,price_year:2900,stripe_product:'prod_sandbox',stripe_price_month:'price_sb_m',stripe_price_year:'price_sb_y'};
 const row=await syncPlanPrices(fakeSql(plan),plan);
 assert.match(row.stripe_product,/^prod_live/);assert.match(row.stripe_price_month,/^price_live/);assert.match(row.stripe_price_year,/^price_live/);
 assert.ok(!calls.includes('POST /prices/price_sb_m'),'aucune désactivation d’un prix introuvable');
 // Deuxième passage : rien de neuf n'est créé.
 const before=calls.filter(c=>c==='POST /prices').length;await syncPlanPrices(fakeSql(row),row);
 assert.equal(calls.filter(c=>c==='POST /prices').length,before);
});
test('forfait de panneaux et client du bac à sable recréés',async()=>{
 process.env.STRIPE_SECRET_KEY='rk_live_test';fakeStripe();
 const pack={id:'pack-10',name:'10 panneaux',price:2900,stripe_price:'price_sb'};
 assert.match((await syncPackPrice(fakeSql(pack),pack)).stripe_price,/^price_live/);
 assert.match(await ensureCustomer(fakeSql({}),{id:'u1',email:'a@b.c',name:'A',stripe_customer:'cus_sandbox'}),/^cus_live/);
});
test('abonnement de test introuvable en mode réel : marqué annulé',async()=>{
 process.env.STRIPE_SECRET_KEY='rk_live_test';fakeStripe();const sql=fakeSql({});
 assert.equal(await liveSubscriptionOrRetire(sql,{user_id:'u1',stripe_subscription:'sub_sandbox'}),null);
 assert.ok(sql.log.some(q=>/UPDATE app_subscriptions SET status='canceled'/.test(q)));
 delete process.env.STRIPE_SECRET_KEY;
});
