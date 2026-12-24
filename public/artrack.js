// Réalité augmentée : géométrie de la grille du panneau et suivi d'image dans le navigateur, sans dépendance
// (la politique de sécurité du site interdit les scripts externes et WebAssembly). Utilisé par js/ar.js ; testé dans Node.
import {slotPos,slotOrder} from './model.js';

// ---------- Grille du panneau ----------
// Espace « grille » : x = colonne gauche [0,1], colonne droite [1+GAP, 2+GAP] ; y = demi-positions de haut en bas (0…positions),
// comme la vue schéma (impairs à gauche, pairs à droite, numérotés de haut en bas).
export const GAP=0.18;
export const gridWidth=()=>2+GAP;
const colX=n=>n%2===0?1+GAP:0;
/** Rectangle {x0,y0,x1,y1} d'un circuit (unipolaire, jumelé, bipolaire, tripolaire, paire liée). */
export function cellOf(c){
 const s=c.slots[0],x0=colX(slotPos(s)),y0=slotOrder(s);
 return {x0,x1:x0+1,y0,y1:y0+c.slots.length};
}
export const cellsOf=panel=>panel.circuits.map(c=>({id:c.id,...cellOf(c)}));
/** Circuit sous un point de la grille (tolérance de la moitié de l'entre-colonne). */
export function cellAt(cells,x,y){
 for(const c of cells)if(x>=c.x0-GAP/2&&x<=c.x1+GAP/2&&y>=c.y0&&y<=c.y1)return c;
 return null;
}
/** Centre, dans la grille, d'un disjoncteur décrit par l'IA {position, half, poles, spans_next}. */
export function breakerCenter(b,positions){
 const p=b.position;if(!Number.isInteger(p)||p<1||p>positions)return null;
 const start=Math.floor((p-1)/2)*2+(b.half==='B'?1:0);
 const span=b.spans_next?2:b.half?1:2*([1,2,3].includes(b.poles)?b.poles:1);
 if(start+span>positions+0.01)return null;
 return {x:colX(p)+0.5,y:start+span/2};
}
/** Coins de la grille complète (haut-gauche, haut-droite, bas-droite, bas-gauche). */
export const gridCorners=positions=>[[0,0],[gridWidth(),0],[gridWidth(),positions],[0,positions]];

// ---------- Homographies (matrices 3×3 en tableau de 9) ----------
export function apply(H,x,y){const w=H[6]*x+H[7]*y+H[8];return [(H[0]*x+H[1]*y+H[2])/w,(H[3]*x+H[4]*y+H[5])/w];}
export function mul(A,B){const C=new Array(9);for(let i=0;i<3;i++)for(let j=0;j<3;j++)C[i*3+j]=A[i*3]*B[j]+A[i*3+1]*B[3+j]+A[i*3+2]*B[6+j];return C;}
export function invert(H){
 const [a,b,c,d,e,f,g,h,i]=H;
 const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;
 if(!det||!isFinite(det))return null;
 return [A/det,-(b*i-c*h)/det,(b*f-c*e)/det,B/det,(a*i-c*g)/det,-(a*f-c*d)/det,C/det,-(a*h-b*g)/det,(a*e-b*d)/det];
}
export const scaleH=(s,t=s)=>[s,0,0,0,t,0,0,0,1];
// Normalisation de Hartley : centroïde à l'origine, distance moyenne √2 (calcul bien conditionné).
function normalizer(pts){
 let mx=0,my=0;for(const [x,y] of pts){mx+=x;my+=y;}mx/=pts.length;my/=pts.length;
 let d=0;for(const [x,y] of pts)d+=Math.hypot(x-mx,y-my);d/=pts.length;
 const s=d>1e-12?Math.SQRT2/d:1;
 return [s,0,-s*mx,0,s,-s*my,0,0,1];
}
// Résolution d'un système linéaire n×n (élimination de Gauss, pivot partiel). Modifie M (n lignes de n+1).
function solve(M,n){
 for(let c=0;c<n;c++){
  let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;
  if(Math.abs(M[p][c])<1e-12)return null;
  if(p!==c)[M[p],M[c]]=[M[c],M[p]];
  for(let r=c+1;r<n;r++){const f=M[r][c]/M[c][c];if(f)for(let k=c;k<=n;k++)M[r][k]-=f*M[c][k];}
 }
 const x=new Array(n);
 for(let r=n-1;r>=0;r--){let s=M[r][n];for(let k=r+1;k<n;k++)s-=M[r][k]*x[k];x[r]=s/M[r][r];}
 return x;
}
/** Homographie src → dst par moindres carrés (4 paires ou plus, h33 = 1, points normalisés). null si dégénérée. */
export function fitHomography(src,dst){
 const n=Math.min(src.length,dst.length);if(n<4)return null;
 const Ts=normalizer(src),Td=normalizer(dst);
 const ATA=Array.from({length:8},()=>new Array(9).fill(0));
 for(let i=0;i<n;i++){
  const [x,y]=apply(Ts,src[i][0],src[i][1]),[u,v]=apply(Td,dst[i][0],dst[i][1]);
  for(const [row,rhs] of [[[x,y,1,0,0,0,-u*x,-u*y],u],[[0,0,0,x,y,1,-v*x,-v*y],v]])
   for(let a=0;a<8;a++){if(!row[a])continue;for(let b=0;b<8;b++)ATA[a][b]+=row[a]*row[b];ATA[a][8]+=row[a]*rhs;}
 }
 const h=solve(ATA,8);if(!h||h.some(v=>!isFinite(v)))return null;
 const Hn=[...h,1],Ti=invert(Td);if(!Ti)return null;
 const H=mul(Ti,mul(Hn,Ts));
 if(!isFinite(H[8])||Math.abs(H[8])<1e-15)return null;
 return H.map(v=>v/H[8]);
}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
// Échantillon de 4 points utilisable : aucun trio presque aligné (aire relative minimale).
function wellSpread(p,scale){
 const t=scale*scale*1e-3;
 for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)for(let k=j+1;k<4;k++)if(Math.abs(cross(p[i],p[j],p[k]))<t)return false;
 return true;
}
const reprojErr=(H,s,d)=>{const [x,y]=apply(H,s[0],s[1]);return Math.hypot(x-d[0],y-d[1]);};
/**
 * RANSAC : homographie robuste aux correspondances fausses (points sur la main, erreurs de lecture de l'IA).
 * threshold en unités de dst. Retourne {H, inliers:[indices]} ou null.
 */
export function ransacHomography(src,dst,{threshold=3,iterations=120,rand=Math.random,minInliers=4}={}){
 const n=Math.min(src.length,dst.length);if(n<4)return null;
 let xs=src.map(p=>p[0]),ys=src.map(p=>p[1]);
 const scale=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))||1;
 let best=null;
 const tries=n===4?1:iterations;
 for(let it=0;it<tries;it++){
  let idx;
  if(n===4)idx=[0,1,2,3];
  else{const set=new Set();let guard=0;while(set.size<4&&guard++<50)set.add(Math.floor(rand()*n));if(set.size<4)continue;idx=[...set];}
  const s=idx.map(i=>src[i]);
  if(!wellSpread(s,scale))continue;
  const H=fitHomography(s,idx.map(i=>dst[i]));if(!H)continue;
  const inl=[];for(let i=0;i<n;i++)if(reprojErr(H,src[i],dst[i])<threshold)inl.push(i);
  if(!best||inl.length>best.inliers.length)best={H,inliers:inl};
  if(best.inliers.length===n)break;
 }
 if(!best||best.inliers.length<minInliers)return null;
 // Ajustement final sur toutes les correspondances retenues, puis nouvelle sélection.
 let H=fitHomography(best.inliers.map(i=>src[i]),best.inliers.map(i=>dst[i]))||best.H;
 let inl=[];for(let i=0;i<n;i++)if(reprojErr(H,src[i],dst[i])<threshold)inl.push(i);
 if(inl.length<best.inliers.length){H=best.H;inl=best.inliers;}
 return {H,inliers:inl};
}
/** Le quadrilatère est-il convexe et non retourné (coins dans l'ordre haut-gauche, haut-droite, bas-droite, bas-gauche) ? */
export function convexQuad(q){
 let sign=0;
 for(let i=0;i<4;i++){const c=cross(q[i],q[(i+1)%4],q[(i+2)%4]);if(Math.abs(c)<1e-9)return false;const s=Math.sign(c);if(sign&&s!==sign)return false;sign=s;}
 return true;
}
export function pointInPoly(poly,x,y){
 let inside=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const [xi,yi]=poly[i],[xj,yj]=poly[j];
  if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
 }
 return inside;
}

/**
 * Réponse de l'IA (disjoncteurs repérés en coordonnées 0–1000, zone visible) → homographie grille → pixels de l'image (W×H).
 * Correspondances : centre de chaque disjoncteur + coins de la zone, filtrées par RANSAC (erreurs de lecture écartées).
 */
export function homographyFromLocate(L,W,H,positions,{rand=Math.random}={}){
 const GW=gridWidth(),src=[],dst=[];
 for(const b of L?.breakers||[]){const c=breakerCenter(b,positions);if(c){src.push([c.x,c.y]);dst.push([b.x/1000*W,b.y/1000*H]);}}
 const z=L?.zone;
 if(z?.found&&z.top_position&&z.bottom_position&&z.bottom_position>=z.top_position){
  const y0=Math.floor((z.top_position-1)/2)*2,y1=Math.floor((z.bottom_position-1)/2)*2+2;
  if(y1<=positions)[[0,y0,z.top_left],[GW,y0,z.top_right],[GW,y1,z.bottom_right],[0,y1,z.bottom_left]].forEach(([x,y,p])=>{src.push([x,y]);dst.push([p.x/1000*W,p.y/1000*H]);});
 }
 const fit=ransacHomography(src,dst,{threshold:0.035*Math.hypot(W,H),iterations:400,rand,minInliers:Math.min(5,src.length)});
 if(!fit)return null;
 const q=gridCorners(positions).map(([x,y])=>apply(fit.H,x,y));
 if(!convexQuad(q)||q.some(([x,y])=>!isFinite(x)||!isFinite(y)||Math.abs(x)>W*4||Math.abs(y)>H*4))return null;
 return fit.H;
}

// ---------- Images en niveaux de gris ----------
export function grayFromRGBA(data,w,h){
 const g=new Float32Array(w*h);
 for(let i=0,j=0;i<g.length;i++,j+=4)g[i]=0.299*data[j]+0.587*data[j+1]+0.114*data[j+2];
 return g;
}
// Lissage [1 2 1]/4 séparable : réduit le bruit du capteur avant le calcul des gradients.
function smooth(src,w,h){
 const tmp=new Float32Array(w*h),out=new Float32Array(w*h);
 for(let y=0;y<h;y++){const r=y*w;for(let x=0;x<w;x++){const l=x?src[r+x-1]:src[r+x],c=src[r+x],rr=x<w-1?src[r+x+1]:c;tmp[r+x]=(l+2*c+rr)*0.25;}}
 for(let y=0;y<h;y++){const u=y?y-1:0,d=y<h-1?y+1:y;for(let x=0;x<w;x++)out[y*w+x]=(tmp[u*w+x]+2*tmp[y*w+x]+tmp[d*w+x])*0.25;}
 return out;
}
function half(src,w,h){
 const W=w>>1,H=h>>1,out=new Float32Array(W*H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=2*y*w+2*x;out[y*W+x]=(src[i]+src[i+1]+src[i+w]+src[i+w+1])*0.25;}
 return {img:out,w:W,h:H};
}
function gradients(img,w,h){
 const gx=new Float32Array(w*h),gy=new Float32Array(w*h);
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;gx[i]=(img[i+1]-img[i-1])*0.5;gy[i]=(img[i+w]-img[i-w])*0.5;}
 return {gx,gy};
}
/** Pyramide d'images (niveau 0 lissé) avec gradients, réutilisée d'une image à la suivante. */
export function buildPyramid(gray,w,h,levels=3){
 const out=[];let cur={img:smooth(gray,w,h),w,h};
 for(let l=0;l<levels;l++){
  out.push({...cur,...gradients(cur.img,cur.w,cur.h)});
  if(l<levels-1){if(cur.w<24||cur.h<24)break;cur=half(cur.img,cur.w,cur.h);}
 }
 return out;
}
function bil(img,w,h,x,y){
 if(x<0)x=0;else if(x>w-1.001)x=w-1.001;
 if(y<0)y=0;else if(y>h-1.001)y=h-1.001;
 const x0=x|0,y0=y|0,fx=x-x0,fy=y-y0,i=y0*w+x0;
 return (img[i]*(1-fx)+img[i+1]*fx)*(1-fy)+(img[i+w]*(1-fx)+img[i+w+1]*fx)*fy;
}
/**
 * Lucas-Kanade pyramidal : position (x, y) de l'image précédente → position dans l'image courante, ou null.
 * guess : déplacement initial facultatif [dx, dy] (niveau 0).
 */
export function lkTrack(prev,cur,x,y,{win=6,iters=8,guess=null}={}){
 const L=Math.min(prev.length,cur.length);
 let gx=guess?guess[0]/2**(L-1):0,gy=guess?guess[1]/2**(L-1):0;
 const n=(2*win+1)**2,T=new Float32Array(n),IX=new Float32Array(n),IY=new Float32Array(n);
 let dx=0,dy=0;
 for(let l=L-1;l>=0;l--){
  const P=prev[l],C=cur[l],s=2**l,px=x/s,py=y/s;
  if(px<win||py<win||px>P.w-1-win||py>P.h-1-win){if(l===0)return null;gx*=2;gy*=2;continue;}
  let a=0,b=0,c=0,k=0;
  for(let j=-win;j<=win;j++)for(let i=-win;i<=win;i++,k++){
   const ix=bil(P.gx,P.w,P.h,px+i,py+j),iy=bil(P.gy,P.w,P.h,px+i,py+j);
   IX[k]=ix;IY[k]=iy;T[k]=bil(P.img,P.w,P.h,px+i,py+j);a+=ix*ix;b+=ix*iy;c+=iy*iy;
  }
  const det=a*c-b*b;
  if(det<1e-6*n*n){if(l===0)return null;gx*=2;gy*=2;continue;}
  let vx=0,vy=0;
  for(let it=0;it<iters;it++){
   let bx=0,by=0;k=0;
   const cx=px+gx+vx,cy=py+gy+vy;
   if(cx<1||cy<1||cx>C.w-2||cy>C.h-2)return null;
   for(let j=-win;j<=win;j++)for(let i=-win;i<=win;i++,k++){const d=T[k]-bil(C.img,C.w,C.h,cx+i,cy+j);bx+=d*IX[k];by+=d*IY[k];}
   const ex=(c*bx-b*by)/det,ey=(a*by-b*bx)/det;
   vx+=ex;vy+=ey;
   if(ex*ex+ey*ey<1e-4)break;
  }
  dx=gx+vx;dy=gy+vy;
  if(l>0){gx=2*dx;gy=2*dy;}
 }
 const nx=x+dx,ny=y+dy;
 const C0=cur[0];
 if(!isFinite(nx)||!isFinite(ny)||nx<0||ny<0||nx>C0.w-1||ny>C0.h-1)return null;
 return [nx,ny];
}
/**
 * Coins de Shi-Tomasi dans un polygone (niveau 0 de la pyramide). Un coin au plus par case de « cell » pixels,
 * à l'écart des points existants. Retourne [[x,y], …] triés du plus fort au plus faible.
 */
export function detectCorners(level,{poly=null,max=80,cell=12,avoid=[],minDist=7,margin=8}={}){
 const {gx,gy,w,h}=level;
 let x0=margin,y0=margin,x1=w-1-margin,y1=h-1-margin;
 if(poly){const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]);x0=Math.max(x0,Math.floor(Math.min(...xs)));x1=Math.min(x1,Math.ceil(Math.max(...xs)));y0=Math.max(y0,Math.floor(Math.min(...ys)));y1=Math.min(y1,Math.ceil(Math.max(...ys)));}
 if(x1-x0<4||y1-y0<4)return [];
 const cand=[];let top=0;
 for(let y=y0;y<=y1;y+=2)for(let x=x0;x<=x1;x+=2){
  let a=0,b=0,c=0;
  for(let j=-2;j<=2;j++){const r=(y+j)*w;for(let i=-2;i<=2;i++){const ix=gx[r+x+i],iy=gy[r+x+i];a+=ix*ix;b+=ix*iy;c+=iy*iy;}}
  const lam=(a+c)/2-Math.sqrt(((a-c)/2)**2+b*b);
  if(lam>top)top=lam;
  cand.push([x,y,lam]);
 }
 const thr=Math.max(top*0.03,40);
 const best=new Map();
 for(const p of cand){
  if(p[2]<thr)continue;
  if(poly&&!pointInPoly(poly,p[0],p[1]))continue;
  const key=Math.floor(p[0]/cell)+':'+Math.floor(p[1]/cell);
  const cur=best.get(key);if(!cur||cur[2]<p[2])best.set(key,p);
 }
 const out=[];
 for(const p of [...best.values()].sort((u,v)=>v[2]-u[2])){
  if(avoid.some(q=>Math.abs(q[0]-p[0])<minDist&&Math.abs(q[1]-p[1])<minDist))continue;
  if(out.some(q=>Math.abs(q[0]-p[0])<minDist&&Math.abs(q[1]-p[1])<minDist))continue;
  out.push([p[0],p[1]]);if(out.length>=max)break;
 }
 return out;
}

/**
 * Suivi d'un plan (la façade du panneau) d'une image à l'autre.
 * Chaque point suivi garde ses coordonnées de référence (rx, ry) : le repère est soit une image figée
 * (« ancre », pendant un calage), soit la grille du panneau. H = référence → image courante.
 */
export class PlaneTracker{
 constructor({levels=3,maxPoints=90,minInliers=10,threshold=2.5,rand=Math.random}={}){
  Object.assign(this,{levels,maxPoints,minInliers,threshold,rand});
  this.pyr=null;this.points=[];this.H=null;this.region=null;this.lost=true;this.frames=0;this.inliers=0;
 }
 /** Image suivante (niveaux de gris w×h). Retourne {H, lost, inliers}. */
 push(gray,w,h){
  const pyr=buildPyramid(gray,w,h,this.levels);
  const prev=this.pyr;this.pyr=pyr;this.frames++;
  if(prev&&this.H&&this.points.length){
   const kept=[];
   for(const p of this.points){
    const f=lkTrack(prev,pyr,p.x,p.y);if(!f)continue;
    const b=lkTrack(pyr,prev,f[0],f[1]);if(!b||Math.hypot(b[0]-p.x,b[1]-p.y)>1)continue;
    kept.push({...p,x:f[0],y:f[1]});
   }
   const fit=kept.length>=this.minInliers?ransacHomography(kept.map(p=>[p.rx,p.ry]),kept.map(p=>[p.x,p.y]),{threshold:this.threshold,iterations:80,rand:this.rand,minInliers:this.minInliers}):null;
   if(fit){this.H=fit.H;this.points=fit.inliers.map(i=>kept[i]);this.inliers=fit.inliers.length;this.lost=false;}
   else{this.points=[];this.inliers=0;this.lost=true;}
  }
  if(this.H&&!this.lost&&(this.points.length<this.maxPoints*0.6||this.frames%15===0))this.seed();
  return {H:this.H,lost:this.lost,inliers:this.inliers};
 }
 seed(){
  const Hi=invert(this.H);if(!Hi||!this.pyr)return;
  const poly=this.region?this.region.map(([x,y])=>apply(this.H,x,y)):null;
  const room=this.maxPoints-this.points.length;if(room<5)return;
  const pts=detectCorners(this.pyr[0],{poly,max:room,avoid:this.points.map(p=>[p.x,p.y])});
  for(const [x,y] of pts){const [rx,ry]=apply(Hi,x,y);this.points.push({x,y,rx,ry});}
 }
 /** Repère = l'image courante (ancre). region : polygone de référence où chercher des points (défaut : image entière). */
 anchor(region=null){
  if(!this.pyr)return false;
  const {w,h}=this.pyr[0];
  this.H=[1,0,0,0,1,0,0,0,1];this.points=[];this.lost=false;
  this.region=region||[[w*0.04,h*0.04],[w*0.96,h*0.04],[w*0.96,h*0.96],[w*0.04,h*0.96]];
  this.seed();this.inliers=this.points.length;
  return this.points.length>=this.minInliers;
 }
 /** Nouveau repère : H = nouvelle référence → image courante ; region dans ce repère. Les points suivis sont conservés. */
 rebase(H,region){
  const Hi=invert(H);if(!Hi)return false;
  this.H=H;this.region=region;
  this.points=this.points.filter(p=>pointInPoly(region.map(([x,y])=>apply(H,x,y)),p.x,p.y)).map(p=>{const [rx,ry]=apply(Hi,p.x,p.y);return {...p,rx,ry};});
  this.lost=false;this.seed();this.inliers=this.points.length;
  return this.points.length>=this.minInliers;
 }
 reset(){this.points=[];this.H=null;this.lost=true;this.region=null;}
}
