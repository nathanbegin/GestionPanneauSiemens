// Réalité augmentée : la caméra filme le panneau, la grille enregistrée des disjoncteurs est posée sur l'image
// et suit les mouvements du téléphone. Toucher un disjoncteur montre sa fiche.
// Calage : automatique par IA (photo figée envoyée seulement quand l'utilisateur le demande) ou à la main par 4 coins.
// Suivi : points de la façade suivis d'une image à l'autre (voir artrack.js), tout dans le navigateur.
import {h,toast} from './dom.js';
import {api,demo} from './api.js';
import {t} from '../i18n.js';
import {designation,panelTitle,formatOf,isLinkedPair} from '../model.js';
import {PlaneTracker,grayFromRGBA,apply,mul,invert,fitHomography,ransacHomography,scaleH,cellsOf,cellAt,gridCorners,gridWidth,convexQuad,homographyFromLocate} from '../artrack.js';

const TRACK_SIDE=360;   // grand côté de l'image de suivi (pixels)
const SEND_SIDE=1280;   // grand côté de la photo envoyée à l'IA
const STATUS_FILL={'Identifié':'41,196,161','À confirmer':'224,164,58','Non visible':'224,164,58','Libre':'154,165,173'};

export function openAr({panel,onOpenCircuit}){
 const P=panel.positions,GW=gridWidth(),cells=cellsOf(panel);
 const byId=new Map(panel.circuits.map(c=>[c.id,c]));
 const gridRegion=[[-0.3,-1.5],[GW+0.3,-1.5],[GW+0.3,P+1.5],[-0.3,P+1.5]];
 const S={mode:'boot',closed:false,stream:null,raf:0,lastT:-1,vw:0,vh:0,tw:0,th:0,ts:1,
  tracker:new PlaneTracker(),trackMode:'none',frozen:null,fw:0,fh:0,Hcal:null,Hfrozen:null,corners:[],drag:-1,
  smooth:null,selected:null,prev:null,lost:false,busy:null,torch:false};
 const dpr=Math.min(2,globalThis.devicePixelRatio||1);

 const video=h('video',{class:'ar-video',playsinline:true,muted:true,autoplay:true,'aria-hidden':'true'});
 video.muted=true;video.setAttribute('webkit-playsinline','');
 const canvas=h('canvas',{class:'ar-canvas','aria-label':'Vue de la caméra avec la grille des disjoncteurs'});
 const ctx=canvas.getContext('2d');
 const work=document.createElement('canvas');
 const wctx=work.getContext('2d',{willReadFrequently:true});
 const msg=h('p',{class:'ar-msg',role:'status','aria-live':'polite'});
 const actions=h('div',{class:'ar-actions'});
 const card=h('div',{class:'ar-card',hidden:true});
 const torchBtn=h('button',{type:'button',class:'ar-icon',hidden:true,'aria-label':'Lampe de poche','aria-pressed':'false',onclick:toggleTorch},'🔦');
 const stage=h('div',{class:'ar-stage'},video,canvas);
 const root=h('div',{class:'ar-view',role:'dialog','aria-modal':'true','aria-label':'Réalité augmentée'},
  h('div',{class:'ar-top'},
   h('div',{class:'ar-title'},h('b',{text:'Réalité augmentée'}),h('span',{text:panelTitle(panel)})),
   torchBtn,
   h('button',{type:'button',class:'ar-icon','aria-label':'Fermer',onclick:close},'✕')),
  stage,
  h('div',{class:'ar-bottom'},msg,card,actions));
 document.body.append(root);document.body.classList.add('ar-open');

 // ---------- Caméra ----------
 async function start(){
  setMode('boot');
  if(!navigator.mediaDevices?.getUserMedia){fail('Ce navigateur ne donne pas accès à la caméra. Ouvrez Disjonio dans Chrome (Android) ou Safari (iPhone).');return;}
  try{
   S.stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   if(S.closed){stopStream();return;}
   video.srcObject=S.stream;
   await video.play().catch(()=>{});
   const track=S.stream.getVideoTracks()[0];
   try{if(track?.getCapabilities?.().torch)torchBtn.hidden=false;}catch{}
   setMode('idle');
   S.raf=requestAnimationFrame(loop);
  }catch(e){
   const name=e?.name||'';
   fail(name==='NotAllowedError'||name==='SecurityError'?'Accès à la caméra refusé. Autorisez la caméra pour ce site dans les réglages du navigateur, puis réessayez.':
    name==='NotFoundError'||name==='OverconstrainedError'?'Aucune caméra arrière trouvée sur cet appareil.':'La caméra n’a pas pu démarrer : '+(e?.message||name));
  }
 }
 function fail(text){S.mode='error';msg.textContent=t(text);actions.replaceChildren(h('button',{type:'button',class:'primary',onclick:start},'Réessayer'),h('button',{type:'button',onclick:close},'Fermer'));}
 function stopStream(){S.stream?.getTracks().forEach(tr=>tr.stop());S.stream=null;}
 async function toggleTorch(){
  const track=S.stream?.getVideoTracks()[0];if(!track)return;
  try{S.torch=!S.torch;await track.applyConstraints({advanced:[{torch:S.torch}]});torchBtn.setAttribute('aria-pressed',String(S.torch));}
  catch{S.torch=false;toast('La lampe n’a pas pu s’allumer.');}
 }

 // ---------- Boucle : suivi et dessin ----------
 function sizes(){
  const vw=video.videoWidth,vh=video.videoHeight;if(!vw||!vh)return false;
  if(vw!==S.vw||vh!==S.vh){
   const changed=S.vw>0;
   S.vw=vw;S.vh=vh;S.ts=TRACK_SIDE/Math.max(vw,vh);S.tw=Math.round(vw*S.ts);S.th=Math.round(vh*S.ts);
   work.width=S.tw;work.height=S.th;S.tracker=new PlaneTracker();S.trackMode='none';S.smooth=null;
   if(changed&&['live','frozen','review','manual','ai'].includes(S.mode)){S.frozen=null;setMode('idle');msg.textContent=t('L’orientation de l’image a changé : refaites le calage.');}
  }
  return true;
 }
 function grab(){
  wctx.drawImage(video,0,0,S.tw,S.th);
  const img=wctx.getImageData(0,0,S.tw,S.th);
  const r=S.tracker.push(grayFromRGBA(img.data,S.tw,S.th),S.tw,S.th);
  if(S.trackMode!=='none'&&r.lost&&!S.lost){S.lost=true;onLost();}
  else if(S.trackMode!=='none'&&!r.lost&&S.lost){S.lost=false;refreshMsg();}
 }
 function loop(){
  if(S.closed)return;
  S.raf=requestAnimationFrame(loop);
  if(video.readyState>=2&&sizes()&&video.currentTime!==S.lastT){S.lastT=video.currentTime;try{grab();}catch(e){console.error('ar',e);}}
  draw();
 }
 // Grille → pixels de l'image vidéo (direct) : suivi exprimé dans l'image réduite, puis lissage des coins.
 function liveH(){
  if(S.trackMode!=='grid'||!S.tracker.H)return null;
  const H=mul(scaleH(1/S.ts),S.tracker.H);
  const pts=gridCorners(P).map(([x,y])=>apply(H,x,y));
  if(pts.some(p=>!isFinite(p[0])||!isFinite(p[1])))return null;
  const diag=Math.hypot(S.vw,S.vh);
  if(!S.smooth||pts.some((p,i)=>Math.hypot(p[0]-S.smooth[i][0],p[1]-S.smooth[i][1])>diag*0.12))S.smooth=pts;
  else S.smooth=S.smooth.map((q,i)=>[q[0]*0.45+pts[i][0]*0.55,q[1]*0.45+pts[i][1]*0.55]);
  return fitHomography(gridCorners(P),S.smooth);
 }
 function view(){
  const rect=canvas.getBoundingClientRect();
  const cw=Math.round(rect.width*dpr),ch=Math.round(rect.height*dpr);
  if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
  const iw=S.frozen&&showFrozen()?S.fw:S.vw,ih=S.frozen&&showFrozen()?S.fh:S.vh;
  if(!iw||!ih)return null;
  const s=Math.min(cw/iw,ch/ih);
  return {cw,ch,s,ox:(cw-iw*s)/2,oy:(ch-ih*s)/2,iw,ih};
 }
 const showFrozen=()=>['manual','review','frozen'].includes(S.mode);
 function draw(){
  const v=view();if(!v)return;
  const D=[v.s,0,v.ox,0,v.s,v.oy,0,0,1];
  ctx.clearRect(0,0,v.cw,v.ch);
  if(S.frozen&&showFrozen()){ctx.fillStyle='#000';ctx.fillRect(0,0,v.cw,v.ch);ctx.drawImage(S.frozen,v.ox,v.oy,v.iw*v.s,v.ih*v.s);}
  let Hg=null;
  if(S.mode==='review')Hg=S.Hcal;
  else if(S.mode==='frozen')Hg=S.Hfrozen;
  else if(S.mode==='live')Hg=liveH();
  if(Hg)drawGrid(mul(D,Hg),S.mode==='live'&&S.lost?0.35:1);
  if(S.mode==='manual'||S.mode==='review')drawCorners(D);
 }
 function quad(M,x0,y0,x1,y1){return [[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>apply(M,x,y));}
 function path(q){ctx.beginPath();ctx.moveTo(q[0][0],q[0][1]);for(let i=1;i<4;i++)ctx.lineTo(q[i][0],q[i][1]);ctx.closePath();}
 function drawGrid(M,alpha){
  ctx.save();ctx.globalAlpha=alpha;ctx.lineJoin='round';
  const outer=quad(M,-0.08,-0.25,GW+0.08,P+0.25);
  path(outer);ctx.setLineDash([6*dpr,5*dpr]);ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=1.2*dpr;ctx.stroke();ctx.setLineDash([]);
  // Hauteur à l'écran d'une position : sert à décider si les numéros sont lisibles.
  const a=apply(M,0.5,P/2-1),b=apply(M,0.5,P/2+1),posH=Math.hypot(a[0]-b[0],a[1]-b[1]);
  const showNum=posH>=15*dpr;
  ctx.font=`600 ${Math.max(9,Math.min(13,posH/dpr*0.5))*dpr}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
  let sel=null;
  for(const c of cells){
   const circ=byId.get(c.id);if(!circ)continue;
   const q=quad(M,c.x0+0.05,c.y0+0.07,c.x1-0.05,c.y1-0.07);
   if(c.id===S.selected){sel={c,circ,q};continue;}
   path(q);
   const rgb=circ.vacant?'40,48,56':STATUS_FILL[circ.status]||STATUS_FILL['À confirmer'];
   ctx.fillStyle=`rgba(${rgb},${circ.vacant?.28:.2})`;ctx.fill();
   ctx.strokeStyle=circ.vacant?'rgba(255,255,255,.35)':'rgba(255,255,255,.9)';ctx.lineWidth=1.4*dpr;ctx.stroke();
   if(showNum){const [cx,cy]=apply(M,(c.x0+c.x1)/2,(c.y0+c.y1)/2);label(designation(circ),cx,cy,'#fff');}
  }
  if(sel){
   path(sel.q);ctx.fillStyle='rgba(255,196,0,.38)';ctx.fill();ctx.strokeStyle='#ffc400';ctx.lineWidth=3*dpr;ctx.stroke();
   pill(sel);
  }
  ctx.restore();
 }
 function label(text,x,y,color){ctx.lineWidth=3*dpr;ctx.strokeStyle='rgba(0,0,0,.65)';ctx.strokeText(text,x,y);ctx.fillStyle=color;ctx.fillText(text,x,y);}
 // Étiquette jaune au-dessus du disjoncteur choisi, gardée dans le cadre (texte raccourci au besoin).
 function pill({circ,q}){
  ctx.save();
  const fs=13*dpr;ctx.font=`700 ${fs}px system-ui,sans-serif`;ctx.textAlign='left';ctx.textBaseline='middle';
  let text=`${designation(circ)} · ${circLabel(circ)}`;
  const maxW=canvas.width-24*dpr;
  if(ctx.measureText(text).width+20*dpr>maxW){while(text.length>4&&ctx.measureText(text+'…').width+20*dpr>maxW)text=text.slice(0,-1);text+='…';}
  const w=ctx.measureText(text).width+20*dpr,hgt=fs+12*dpr;
  const top=Math.min(...q.map(p=>p[1])),bottom=Math.max(...q.map(p=>p[1])),cx=q.reduce((s,p)=>s+p[0],0)/4;
  let x=Math.max(12*dpr,Math.min(canvas.width-12*dpr-w,cx-w/2)),y=top-hgt-6*dpr;
  if(y<6*dpr)y=Math.min(canvas.height-hgt-6*dpr,bottom+6*dpr);
  ctx.fillStyle='#ffc400';ctx.beginPath();ctx.roundRect?ctx.roundRect(x,y,w,hgt,6*dpr):ctx.rect(x,y,w,hgt);ctx.fill();
  ctx.fillStyle='#1d1a10';ctx.fillText(text,x+10*dpr,y+hgt/2);
  ctx.restore();
 }
 const circLabel=c=>c.vacant?t('Espace inutilisé'):c.status==='Libre'?t('Libre'):c.label||t('À identifier');
 function drawCorners(D){
  const names=['1','2','3','4'];
  S.corners.forEach((p,i)=>{
   const [x,y]=apply(D,p[0],p[1]);
   ctx.beginPath();ctx.arc(x,y,13*dpr,0,Math.PI*2);ctx.fillStyle=S.drag===i?'rgba(255,196,0,.55)':'rgba(255,196,0,.28)';ctx.fill();
   ctx.lineWidth=2.5*dpr;ctx.strokeStyle='#ffc400';ctx.stroke();
   ctx.beginPath();ctx.moveTo(x-5*dpr,y);ctx.lineTo(x+5*dpr,y);ctx.moveTo(x,y-5*dpr);ctx.lineTo(x,y+5*dpr);ctx.strokeStyle='#fff';ctx.lineWidth=1.5*dpr;ctx.stroke();
   if(S.mode==='manual'){ctx.font=`700 ${12*dpr}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';label(names[i],x,y-22*dpr,'#ffc400');}
  });
 }

 // ---------- Figer une image (calage, consultation) ----------
 function capture(){
  const c=document.createElement('canvas');c.width=S.vw;c.height=S.vh;
  c.getContext('2d').drawImage(video,0,0,S.vw,S.vh);
  S.frozen=c;S.fw=S.vw;S.fh=S.vh;
  // Même image pour le suivi : le repère « ancre » permet de rattraper les mouvements pendant le calage.
  try{grab();}catch{}
  // Grille suivie avant le recalage (grille → image de suivi actuelle) : permet d'annuler le recalage sans tout perdre.
  S.anchorFrom=S.trackMode==='grid'&&!S.tracker.lost&&S.tracker.H?S.tracker.H:null;
  S.trackMode='anchor';S.lost=false;
  S.anchorOk=S.tracker.anchor();
 }
 function sendable(){
  const r=Math.min(1,SEND_SIDE/Math.max(S.fw,S.fh)),c=document.createElement('canvas');
  c.width=Math.round(S.fw*r);c.height=Math.round(S.fh*r);c.getContext('2d').drawImage(S.frozen,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',0.85);
 }
 function layout(){
  const det=panel.details||{};
  return {positions:P,brand:det.brand||'',model:det.model||'',breakers:panel.circuits.map(c=>({pos:designation(c),amps:Number.isInteger(c.amps)?c.amps:null,
   format:isLinkedPair(c)?'pair':formatOf(c),label:c.label||'',vacant:!!c.vacant}))};
 }

 // ---------- Calage automatique (IA) ----------
 async function autoCal(){
  if(demo.active){toast(t('L’IA n’est pas offerte dans la démonstration : calez la grille à la main.'),6000);return;}
  if(!S.vw)return;
  S.prev=snapshot();capture();setMode('ai');
  const job=S.busy={};
  try{
   const r=await api('/api/panels?action=ar-locate',{method:'POST',body:{image:sendable(),layout:layout()}});
   if(S.closed||S.busy!==job||S.mode!=='ai')return;
   S.busy=null;
   const L=r.locate||{};
   if(!L.is_panel){cancelCal();msg.textContent=t('L’IA ne voit pas de panneau sur cette photo. Cadrez la zone des disjoncteurs, porte ouverte, puis réessayez.');return;}
   const H=fromLocate(L);
   if(!H){toManual(t('L’IA n’a pas trouvé assez de disjoncteurs pour poser la grille. Touchez les 4 coins de la zone des disjoncteurs.'));return;}
   const warn=(L.warnings||[]).slice(0,2).join(' ');
   if(S.trackMode==='anchor'&&S.anchorOk&&!S.tracker.lost&&S.tracker.H){
    // Le suivi a continué pendant l'analyse : la grille se pose directement sur l'image en direct.
    S.tracker.rebase(mul(S.tracker.H,mul(scaleH(S.ts),H)),gridRegion);
    Object.assign(S,{trackMode:'grid',lost:false,smooth:null,frozen:null,anchorFrom:null,prev:null});
    setMode('live');
    msg.textContent=t('Grille posée par l’IA. Si elle est décalée, touchez « Ajuster les coins ».')+(warn?' '+warn:'');
   }else{
    S.corners=gridCorners(P).map(([x,y])=>apply(H,x,y));S.Hcal=H;
    setMode('review');
    msg.textContent=t('Vérifiez la grille : elle doit tomber sur les disjoncteurs. Glissez un coin pour l’ajuster.')+(warn?' '+warn:'');
   }
   if(r.monthly!=null&&r.used!=null)toast(t(`Analyse IA : ${r.used} / ${r.monthly} ce mois-ci.`));
  }catch(e){
   if(S.closed||S.busy!==job)return;
   S.busy=null;
   toManual(e.message+' '+t('Vous pouvez caler la grille à la main.'));
  }
 }
 const fromLocate=L=>homographyFromLocate(L,S.fw,S.fh,P);

 // ---------- Calage à la main (4 coins) ----------
 const STEPS=()=>[`Touchez le coin haut-gauche de la zone des disjoncteurs (au-dessus de la position 1).`,
  `Touchez le coin haut-droite (au-dessus de la position 2).`,
  `Touchez le coin bas-droite (sous la position ${P}).`,
  `Touchez le coin bas-gauche (sous la position ${P-1}).`];
 function manualCal(){if(!S.vw)return;S.prev=snapshot();capture();toManual();}
 function toManual(note){
  if(!S.frozen)capture();
  S.corners=[];S.Hcal=null;setMode('manual');
  msg.textContent=(note?note+' ':'')+t(STEPS()[0]);
 }
 function setCorners(){
  const H=convexQuad(S.corners)?fitHomography(gridCorners(P),S.corners):null;
  if(H)S.Hcal=H;
  return !!H;
 }
 function confirmCal(){
  if(!S.Hcal)return;
  S.selected=null;showCard();
  const Ht=mul(scaleH(S.ts),S.Hcal); // grille → image de suivi figée (repère ancre)
  if(S.trackMode==='anchor'&&S.anchorOk&&!S.tracker.lost&&S.tracker.H){
   S.tracker.rebase(mul(S.tracker.H,Ht),gridRegion);
   S.trackMode='grid';S.lost=false;S.smooth=null;S.frozen=null;S.anchorFrom=null;S.prev=null;
   setMode('live');
  }else{
   // La caméra a trop bougé pendant le calage : la grille reste sur la photo figée.
   S.trackMode='none';S.Hfrozen=S.Hcal;
   S.anchorFrom=null;S.prev=null;setMode('frozen');
   msg.textContent=t('La caméra a bougé pendant le calage : la grille reste sur la photo figée. Touchez un disjoncteur, ou recalez en gardant le téléphone pointé sur le panneau pour le direct.');
  }
 }
 // État affiché avant un recalage, pour l'annuler.
 function snapshot(){return S.mode==='live'||S.mode==='frozen'?{mode:S.mode,Hfrozen:S.Hfrozen,frozen:S.frozen,fw:S.fw,fh:S.fh}:null;}
 function cancelCal(){
  S.busy=null;const p=S.prev;S.prev=null;S.corners=[];S.Hcal=null;
  // Le suivi a continué pendant le calage (repère ancre) : on revient à la grille d'avant.
  if(S.trackMode==='anchor'&&S.anchorFrom&&S.tracker.H&&!S.tracker.lost){
   S.tracker.rebase(mul(S.tracker.H,S.anchorFrom),gridRegion);S.trackMode='grid';S.smooth=null;S.lost=false;
  }else if(S.trackMode==='anchor')S.trackMode='none';
  S.anchorFrom=null;
  if(p?.mode==='frozen'){Object.assign(S,{frozen:p.frozen,fw:p.fw,fh:p.fh,Hfrozen:p.Hfrozen});setMode('frozen');return;}
  S.frozen=null;setMode(S.trackMode==='grid'?'live':'idle');
 }

 // ---------- Toucher l'image ----------
 function toImage(e){
  const v=view();if(!v)return null;
  const r=canvas.getBoundingClientRect();
  const x=(e.clientX-r.left)*dpr,y=(e.clientY-r.top)*dpr;
  return [(x-v.ox)/v.s,(y-v.oy)/v.s];
 }
 canvas.addEventListener('pointerdown',e=>{
  const p=toImage(e);if(!p)return;
  if(S.mode==='manual'){
   S.corners.push(p);
   if(S.corners.length<4){msg.textContent=t(STEPS()[S.corners.length]);return;}
   if(!setCorners()){S.corners=[];msg.textContent=t('Les coins se croisent. Touchez-les dans l’ordre : haut-gauche, haut-droite, bas-droite, bas-gauche.')+' '+t(STEPS()[0]);return;}
   setMode('review');msg.textContent=t('Vérifiez la grille : elle doit tomber sur les disjoncteurs. Glissez un coin pour l’ajuster.');
   return;
  }
  if(S.mode==='review'){
   const v=view(),reach=30*dpr/v.s;
   let best=-1,bd=Infinity;S.corners.forEach((q,i)=>{const d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(d<bd){bd=d;best=i;}});
   if(bd<=reach){S.drag=best;canvas.setPointerCapture?.(e.pointerId);e.preventDefault();}
   return;
  }
  if(S.mode==='live'||S.mode==='frozen'){
   const H=S.mode==='frozen'?S.Hfrozen:liveHCurrent();if(!H)return;
   const Hi=invert(H);if(!Hi)return;
   const [gx,gy]=apply(Hi,p[0],p[1]);
   const c=cellAt(cells,gx,gy);
   S.selected=c&&c.id!==S.selected?c.id:null;
   showCard();
  }
 });
 canvas.addEventListener('pointermove',e=>{
  if(S.drag<0||S.mode!=='review')return;
  const p=toImage(e);if(!p)return;
  const old=S.corners[S.drag];S.corners[S.drag]=p;
  if(!setCorners())S.corners[S.drag]=old;
 });
 const endDrag=()=>{S.drag=-1;};
 canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);
 const liveHCurrent=()=>S.smooth?fitHomography(gridCorners(P),S.smooth):null;

 // ---------- Fiche du disjoncteur touché ----------
 function showCard(){
  const c=S.selected&&byId.get(S.selected);
  if(!c){card.hidden=true;card.replaceChildren();return;}
  const meta=[c.room,c.usage&&c.usage!=='Autre'?c.usage:'',c.protection&&c.protection!=='Standard'?c.protection:'',c.status].filter(Boolean).join(' · ');
  card.replaceChildren(
   h('div',{class:'ar-card-head'},
    h('span',{class:'ar-card-kind',text:'Disjoncteur'}),h('span',{class:'ar-pos',text:designation(c)}),
    h('span',{class:'ar-amps',text:c.amps?`⚡ ${c.amps} A`:'⚡ — A'}),
    h('button',{type:'button',class:'ar-icon sm','aria-label':'Fermer la fiche',onclick:()=>{S.selected=null;showCard();}},'✕')),
   h('p',{class:'ar-label',text:c.vacant?'Espace inutilisé':c.status==='Libre'?'Libre':c.label||'À identifier'}),
   meta&&h('p',{class:'ar-meta',text:meta}),
   c.exceptions&&h('p',{class:'ar-meta warn',text:'⚠ '+c.exceptions}),
   c.notes&&h('p',{class:'ar-meta',text:c.notes}),
   h('div',{class:'ar-card-actions'},h('button',{type:'button',class:'primary sm',onclick:()=>{const id=c.id;close();onOpenCircuit?.(id);}},'Ouvrir la fiche')));
  card.hidden=false;
 }

 // ---------- Modes et boutons ----------
 function onLost(){
  if(S.mode==='live')msg.textContent=t('Suivi perdu : ramenez la caméra sur le panneau, ou recalez la grille.');
  if(S.trackMode==='anchor')S.anchorOk=false;
 }
 function refreshMsg(){if(S.mode==='live')msg.textContent=t('Touchez un disjoncteur pour voir sa fiche. Bougez lentement : la grille suit le panneau.');}
 function btn(label,fn,kind=''){return h('button',{type:'button',class:kind,onclick:fn},label);}
 function setMode(mode,{keep=false}={}){
  S.mode=mode;S.drag=-1;
  clearInterval(S.timer);S.timer=0;
  if(mode==='ai'){const t0=Date.now();S.timer=setInterval(()=>{if(S.mode==='ai')msg.textContent=t(`Analyse par l’IA… ${Math.round((Date.now()-t0)/1000)} s. Gardez la caméra pointée sur le panneau : la grille se posera d’elle-même.`);},1000);}
  root.dataset.mode=mode;
  if(mode!=='live'&&mode!=='frozen'){S.selected=null;showCard();}
  if(mode==='idle'&&!keep){S.frozen=null;}
  const recal=btn('↻ Recaler',()=>{S.prev=snapshot();setMode('idle',{keep:true});S.frozen=null;});
  const list={
   boot:[],
   idle:[btn('✨ Caler automatiquement (IA)',autoCal,'primary'),btn('✋ 4 coins à la main',manualCal),S.prev&&btn('Annuler',cancelCal,'ghost')],
   ai:[btn('Annuler',cancelCal)],
   manual:[btn('Recommencer',()=>toManual()),btn('Annuler',cancelCal,'ghost')],
   review:[btn('✓ C’est bon',confirmCal,'primary'),btn('Refaire à la main',()=>toManual()),btn('Annuler',cancelCal,'ghost')],
   live:[btn('❄ Figer l’image',freezeLive),btn('✋ Ajuster les coins',adjustCorners),recal],
   frozen:[S.trackMode==='grid'&&btn('▶ Revenir au direct',()=>{S.frozen=null;setMode('live');}),recal],
  }[mode]||[];
  actions.replaceChildren(...list.filter(Boolean));
  const text={boot:'Ouverture de la caméra…',
   idle:'Cadrez la zone des disjoncteurs, porte ouverte, puis lancez le calage. L’IA reçoit une seule photo, seulement quand vous touchez « Caler automatiquement ».',
   ai:'Analyse par l’IA… gardez la caméra pointée sur le panneau : la grille se posera d’elle-même.',
   live:S.lost?'Suivi perdu : ramenez la caméra sur le panneau, ou recalez la grille.':'Touchez un disjoncteur pour voir sa fiche. Bougez lentement : la grille suit le panneau.',
   frozen:'Image figée. Touchez un disjoncteur pour voir sa fiche.'}[mode];
  if(text)msg.textContent=t(text);
  root.classList.toggle('busy',mode==='ai');
 }
 // Ajuster la grille posée : image figée maintenant, coins de la grille actuelle à glisser.
 function adjustCorners(){
  if(!liveHCurrent())return toast(t('La grille n’est pas encore posée.'));
  S.prev=snapshot();capture();
  const H=S.anchorFrom?mul(scaleH(1/S.ts),S.anchorFrom):liveHCurrent();
  S.Hcal=H;S.corners=gridCorners(P).map(([x,y])=>apply(H,x,y));
  setMode('review');
 }
 function freezeLive(){
  const H=liveHCurrent();if(!H)return toast(t('La grille n’est pas encore posée.'));
  const c=document.createElement('canvas');c.width=S.vw;c.height=S.vh;c.getContext('2d').drawImage(video,0,0,S.vw,S.vh);
  S.frozen=c;S.fw=S.vw;S.fh=S.vh;S.Hfrozen=H;
  setMode('frozen');showCard();
 }

 // ---------- Fermeture ----------
 const onKey=e=>{if(e.key==='Escape')close();};
 const onHash=()=>close();
 addEventListener('keydown',onKey);addEventListener('hashchange',onHash);
 function close(){
  if(S.closed)return;S.closed=true;S.busy=null;clearInterval(S.timer);
  cancelAnimationFrame(S.raf);stopStream();
  removeEventListener('keydown',onKey);removeEventListener('hashchange',onHash);
  root.remove();document.body.classList.remove('ar-open');
 }
 start();
 return {close};
}
