// Annulation immédiate d'un abonnement Stripe avec remboursement au prorata (section 7 des conditions).
// Partagée par « Mon abonnement » (billing.js) et par la console admin (forfait offert au compte administrateur).
import {HttpError} from './http.js';
import {stripe,upsertSubscription,liveSubscriptionOrRetire} from './stripe.js';
import {prorataRefund} from './refund.js';

// dryRun : calcule seulement le remboursement. requireConfirm : exige confirm===true avant d'annuler.
export async function prorataCancel(sql,sub,{userId,dryRun=false,requireConfirm=false,confirm=false}={}){
 const live=await liveSubscriptionOrRetire(sql,sub);
 if(!live)return {retired:true,refundCents:0,currency:'cad',paid:false};
 const item=live.items?.data?.[0];
 const start=(live.current_period_start??item?.current_period_start)*1000,end=(live.current_period_end??item?.current_period_end)*1000;
 // Dernière facture payée de cet abonnement et son paiement.
 const invs=await stripe('GET','/invoices',{subscription:sub.stripe_subscription,status:'paid',limit:1,expand:['data.payments']});
 const inv=invs.data?.[0];
 let refundCents=0,pi=null,currency=inv?.currency||'cad';
 if(inv&&inv.amount_paid>0&&(inv.created*1000)>=start-86400000){
  const pay=inv.payments?.data?.find(x=>x.payment?.payment_intent)?.payment?.payment_intent||inv.payment_intent||null;
  pi=typeof pay==='string'?pay:pay?.id||null;
  let refunded=0;
  if(pi){const p=await stripe('GET','/payment_intents/'+pi,{expand:['latest_charge']});refunded=p.latest_charge?.amount_refunded||0;}
  refundCents=pi?prorataRefund({amountPaid:inv.amount_paid,alreadyRefunded:refunded,periodStart:start,periodEnd:end}).cents:0;
 }
 if(dryRun)return {refundCents,currency,paid:true,periodEnd:new Date(end).toISOString()};
 if(requireConfirm&&confirm!==true)throw new HttpError(400,'Confirmation requise.');
 const canceled=await stripe('DELETE','/subscriptions/'+sub.stripe_subscription,{prorate:false,invoice_now:false});
 await upsertSubscription(sql,canceled);
 let refundError=false;
 if(refundCents>0&&pi){
  try{await stripe('POST','/refunds',{payment_intent:pi,amount:refundCents,reason:'requested_by_customer',metadata:{subscription:sub.stripe_subscription,user_id:userId||sub.user_id,kind:'cancel_prorata'}},{idempotencyKey:'cancel-refund-'+sub.stripe_subscription});}
  catch(e){refundError=true;console.error('refund',e?.message);}
 }
 return {canceled:true,refundCents,refundError,currency};
}
