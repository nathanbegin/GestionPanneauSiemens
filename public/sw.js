// Service worker : réseau d'abord, copie en cache pour l'ouverture hors ligne de l'interface.
const CACHE='mon-panneau-v2.75.0';
const SHELL=['/app','/app.html','/config.js','/assets/mp.css','/model.js','/catalog.js','/loadcalc.js','/js/app.js','/js/api.js','/js/dom.js','/js/forms.js','/js/panel.js','/js/ar.js','/artrack.js','/js/panelart.js','/js/library.js','/js/assign.js','/js/feeds.js','/units.js','/loadguide.js','/js/billing.js','/js/admin.js','/js/pricing.js','/js/branding.js','/js/company.js','/js/sso.js','/js/offline.js','/js/sync.js','/merge.js','/js/optimize.js','/optimize.js','/js/estimate.js','/js/convert.js','/js/trash.js','/js/history.js','/js/checklist.js','/js/handoff.js','/js/icons.js','/js/sitefont.js','/js/aiprogress.js','/fonts/manrope-latin-wght-normal.woff2','/fonts/inter-latin-wght-normal.woff2','/js/demo.js','/js/demo-data.js','/js/tour.js','/js/aiimport.js','/aiscan.js','/js/guided.js','/guided.js','/js/feedback.js','/js/panelreal.js','/js/team.js','/js/update.js','/js/push.js','/i18n.js','/i18n-core.js','/i18n-en.js','/i18n-load.js','/i18n-en-docs.js','/i18n-en-admin.js','/js/appliances.js','/appliances.js','/js/design.js','/design.js','/voltage.js','/js/compare.js','/qr.js','/vendor/qrcode.mjs','/assets/icon.svg','/favicon.ico','/branding/disjonio/svg/disjonio-symbol-simple-on-light.svg','/branding/disjonio/svg/outlined/disjonio-horizontal-no-tagline-on-light.svg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).catch(()=>{}));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/sso/')||url.pathname==='/version.json')return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('/app'))));
});
// Notifications push : affichage, puis ouverture (ou mise au premier plan) de l'application à la bonne page.
self.addEventListener('push',e=>{
 let d={};try{d=e.data?e.data.json():{};}catch{d={body:e.data?.text()||''};}
 const url=typeof d.url==='string'&&d.url.startsWith('/')&&!d.url.startsWith('//')?d.url:'/app';
 e.waitUntil(self.registration.showNotification(d.title||'Disjonio',{body:d.body||'',tag:d.tag||undefined,icon:'/assets/icon-192.png',data:{url}}));
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 const target=new URL(e.notification.data?.url||'/app',location.origin).href;
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  const win=list.find(c=>new URL(c.url).origin===location.origin&&new URL(c.url).pathname.startsWith('/app'));
  if(win)return win.focus().then(w=>(w||win).navigate?.(target)).catch(()=>clients.openWindow(target));
  return clients.openWindow(target);
 }));
});
// Le navigateur a renouvelé l'abonnement : la page le réenregistre à la prochaine ouverture (voir js/push.js).
self.addEventListener('pushsubscriptionchange',()=>{});
