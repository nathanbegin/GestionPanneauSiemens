// PAGE D'ESSAI TEMPORAIRE (à retirer avant la mise en ligne) : caméra simulée par une animation du panneau
// de démonstration, et réponse simulée de l'IA, pour tester la réalité augmentée sans téléphone.
import {openAr} from './ar.js';
import {panelReal} from './panelreal.js';
import {DEMO_PANEL} from './demo-data.js';
import {slotPos,slotOrder} from '../model.js';
const log=document.getElementById('log');
const panel=structuredClone(DEMO_PANEL);
const svg=panelReal({panel});
const vb=svg.getAttribute('viewBox').split(/\s+/).map(Number);
const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
await img.decode();
const W=720,H=1280,cv=document.createElement('canvas');cv.width=W;cv.height=H;const g=cv.getContext('2d');
const bg=document.createElement('canvas');bg.width=W;bg.height=H;const b=bg.getContext('2d');
b.fillStyle='#5a5f63';b.fillRect(0,0,W,H);
let seed=3;const r=()=>((seed=(seed*16807)%2147483647)/2147483647);
for(let i=0;i<500;i++){b.fillStyle=`rgba(${r()*255|0},${r()*255|0},${r()*255|0},.25)`;b.fillRect(r()*W,r()*H,4+r()*30,4+r()*30);}
const q=new URLSearchParams(location.search);
let moving=q.get('fixe')!=='1',tAcc=0,last=performance.now(),M=new DOMMatrix();
const k=600/vb[2],dw=600,dh=vb[3]*k,dx=60,dy=H/2-dh/2;
function frame(now){
 if(moving)tAcc+=(now-last)/1000;last=now;const t=tAcc;
 g.setTransform(1,0,0,1,0,0);g.drawImage(bg,0,0);
 M=new DOMMatrix().translate(W/2+30*Math.sin(t/1.9),H/2+22*Math.sin(t/2.7)).rotate(2.5*Math.sin(t/2.3)).scale(1+0.07*Math.sin(t/3.1)).translate(-W/2,-H/2);
 g.setTransform(M);g.drawImage(img,dx,dy,dw,dh);
 requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const toCanvas=(sx,sy)=>{const p=M.transformPoint({x:dx+(sx-vb[0])*k,y:dy+(sy-vb[1])*k});return {x:p.x/W*1000,y:p.y/H*1000};};
const stream=cv.captureStream(30);
navigator.mediaDevices.getUserMedia=async()=>stream;
// Réponse simulée de l'IA, d'après la géométrie de la vue réaliste (Y0=387, pas 24, colonnes x=205 et 311, largeur 84).
const realFetch=fetch.bind(globalThis);
globalThis.fetch=async(url,opts)=>{
 if(!String(url).includes('action=ar-locate'))return realFetch(url,opts);
 const atCapture=M;const rows=Math.ceil(panel.positions/2);
 await new Promise(res=>setTimeout(res,2500));
 const keep=M;M=atCapture;
 const breakers=panel.circuits.map(c=>{const n=slotPos(c.slots[0]),o0=slotOrder(c.slots[0]),o1=slotOrder(c.slots.at(-1));const x=(n%2?205:311)+42,y=387+o0*12+(o1-o0+1)*6;const p=toCanvas(x,y);
  return {position:n,half:c.slots.length===1?c.slots[0].slice(-1):'',poles:new Set(c.slots.map(slotPos)).size,spans_next:false,x:p.x+(r()-.5)*8,y:p.y+(r()-.5)*8,confidence:.9};});
 breakers.push({position:3,half:'',poles:1,spans_next:false,...toCanvas(247,387+20*12),confidence:.4});
 const z=[[202,383],[398,383],[398,387+rows*24+4],[202,387+rows*24+4]].map(([x,y])=>toCanvas(x,y));
 M=keep;
 const locate={is_panel:true,zone:{found:true,top_left:z[0],top_right:z[1],bottom_right:z[2],bottom_left:z[3],top_position:1,bottom_position:panel.positions-1},breakers,confidence:.85,warnings:['Réponse simulée (page d’essai).']};
 return new Response(JSON.stringify({locate,model:'simulation',used:1,monthly:20}),{status:200,headers:{'Content-Type':'application/json'}});
};
const toggle=document.createElement('button');toggle.type='button';toggle.textContent=moving?'Arrêter le mouvement':'Reprendre le mouvement';
Object.assign(toggle.style,{position:'fixed',left:'8px',bottom:'8px',zIndex:2000,fontSize:'12px',minHeight:'30px',padding:'4px 8px'});
toggle.onclick=()=>{moving=!moving;toggle.textContent=moving?'Arrêter le mouvement':'Reprendre le mouvement';};
document.body.append(toggle);
log.textContent='Mode RA ouvert. Fiche ouverte : (aucune)';
openAr({panel,onOpenCircuit:id=>{log.textContent='Mode RA fermé. Fiche demandée : circuit '+id;}});
