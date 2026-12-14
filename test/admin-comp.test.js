// Forfait offert au compte administrateur : son abonnement payé est annulé avec remboursement au prorata.
import test from 'node:test';import assert from 'node:assert/strict';
import {prorataCancel} from '../api/_lib/cancel.js';
import {upsertSubscription} from '../api/_lib/stripe.js';

const now=Math.floor(Date.now()/1000),start=now-86400*3,end=now+86400*27;
function fakeStripe(){
 const calls=[];
 globalThis.fetch=async(url,{method,body})=>{
  const path=url.replace('https://api.stripe.com/v1','').split('?')[0];calls.push({method,path,body:String(body||'')});
  const json=(status,data)=>({ok:status<300,status,json:async()=>data});
  if(path==='/subscriptions/sub_live1'&&method==='GET')return json(200,{id:'sub_live1',status:'active',customer:'cus_1',metadata:{user_id:'u1',plan_id:'proprietaire'},items:{data:[{current_period_start:start,current_period_end:end,price:{id:'price_m',recurring:{interval:'month'}}}]}});
  if(path==='/subscriptions/sub_live1'&&method==='DELETE')return json(200,{id:'sub_live1',status:'canceled',customer:'cus_1',metadata:{user_id:'u1',plan_id:'proprietaire'},items:{data:[{current_period_start:start,current_period_end:end,price:{id:'price_m',recurring:{interval:'month'}}}]}});
  if(path==='/invoices')return json(200,{data:[{amount_paid:399,currency:'cad',created:start,payments:{data:[{payment:{payment_intent:'pi_1'}}]}}]});
  if(path==='/payment_intents/pi_1')return json(200,{id:'pi_1',latest_charge:{amount_refunded:0}});
  if(path==='/refunds')return json(200,{id:'re_1'});
  return json(400,{error:{message:'non géré '+path}});
 };
 return calls;
}
const sql=(s,...v)=>{const q=s.join('?');if(/FROM app_users/.test(q))return [{id:'u1'}];if(/FROM app_plans/.test(q))return [{id:'proprietaire'}];if(/SELECT stripe_subscription,status/.test(q))return [{stripe_subscription:'sub_live1',status:'active'}];return [];};

test('annulation immédiate avec remboursement au prorata de la période non utilisée',async()=>{
 process.env.STRIPE_SECRET_KEY='rk_live_test';const calls=fakeStripe();
 const r=await prorataCancel(sql,{user_id:'u1',stripe_subscription:'sub_live1',status:'active'},{userId:'u1'});
 assert.equal(r.canceled,true);assert.equal(r.refundError,false);
 assert.ok(r.refundCents>300&&r.refundCents<399,'environ 27 jours sur 30 remboursés : '+r.refundCents);
 assert.ok(calls.some(c=>c.method==='DELETE'&&c.path==='/subscriptions/sub_live1'));
 const ref=calls.find(c=>c.path==='/refunds');assert.ok(ref);assert.match(ref.body,new RegExp('amount='+r.refundCents));
});
test('aperçu : rien n’est annulé ni remboursé',async()=>{
 process.env.STRIPE_SECRET_KEY='rk_live_test';const calls=fakeStripe();
 const r=await prorataCancel(sql,{user_id:'u1',stripe_subscription:'sub_live1',status:'active'},{dryRun:true});
 assert.ok(r.refundCents>0);assert.ok(!calls.some(c=>c.method==='DELETE'||c.path==='/refunds'));
});
test('un événement tardif d’annulation ne remplace pas un forfait offert',async()=>{
 const writes=[];const sql2=(s,...v)=>{const q=s.join('?');if(/FROM app_users/.test(q))return [{id:'u1'}];if(/FROM app_plans/.test(q))return [{id:'proprietaire'}];
  if(/SELECT stripe_subscription,status/.test(q))return [{stripe_subscription:null,status:'comp'}];if(/INSERT INTO app_subscriptions/.test(q))writes.push(q);return [];};
 await upsertSubscription(sql2,{id:'sub_live1',status:'canceled',customer:'cus_1',metadata:{user_id:'u1',plan_id:'proprietaire'},items:{data:[{price:{id:'price_m'}}]}});
 assert.equal(writes.length,0);
});
