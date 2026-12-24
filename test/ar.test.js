import test from 'node:test';import assert from 'node:assert/strict';
import {apply,mul,invert,fitHomography,ransacHomography,PlaneTracker,cellsOf,cellAt,breakerCenter,gridCorners,gridWidth,GAP,convexQuad,detectCorners,buildPyramid,lkTrack} from '../public/artrack.js';
import {blank,reshape} from '../public/model.js';

// Générateur pseudo-aléatoire reproductible.
const rng=(s=7)=>()=>((s=Math.imul(s^(s>>>15),2246822507)+0x9e3779b9>>>0)/4294967296);
const close=(a,b,eps,msg)=>assert.ok(Math.abs(a-b)<eps,`${msg??''} ${a} ≠ ${b}`);

test('homographie exacte sur 4 points et inverse',()=>{
 const src=[[0,0],[2.12,0],[2.12,32],[0,32]],dst=[[100,80],[300,95],[290,600],[95,590]];
 const H=fitHomography(src,dst);
 src.forEach((p,i)=>{const [x,y]=apply(H,...p);close(x,dst[i][0],1e-6);close(y,dst[i][1],1e-6);});
 const Hi=invert(H),[x,y]=apply(Hi,200,300),[u,v]=apply(H,x,y);close(u,200,1e-6);close(v,300,1e-6);
 const I=mul(H,Hi);close(I[0]/I[8],1,1e-9);close(I[1]/I[8],0,1e-9);
});
test('RANSAC écarte les correspondances fausses',()=>{
 const H0=[1.3,0.1,50,-0.05,1.2,30,0.0004,0.0002,1],r=rng(3);
 const src=[],dst=[];
 for(let i=0;i<40;i++){const p=[r()*300,r()*400];src.push(p);const q=apply(H0,...p);dst.push([q[0]+(r()-.5)*0.6,q[1]+(r()-.5)*0.6]);}
 for(let i=0;i<12;i++){src.push([r()*300,r()*400]);dst.push([r()*600,r()*600]);}
 const fit=ransacHomography(src,dst,{threshold:2,rand:rng(9)});
 assert.ok(fit&&fit.inliers.length>=38&&fit.inliers.length<=42,'inliers '+fit?.inliers.length);
 const [x,y]=apply(fit.H,150,200),[u,v]=apply(H0,150,200);close(x,u,1);close(y,v,1);
});
test('points alignés : pas de solution',()=>{
 assert.equal(ransacHomography([[0.5,1],[0.5,3],[0.5,5],[0.5,7],[0.5,9]],[[1,1],[1,3],[1,5],[1,7],[1,9]],{rand:rng(1)}),null);
 assert.ok(convexQuad([[0,0],[10,0],[10,10],[0,10]]));assert.ok(!convexQuad([[0,0],[10,10],[10,0],[0,10]]));
});
test('cases de la grille : unipolaire, jumelé, bipolaire',()=>{
 let c=blank(12);
 c=reshape(c,'1','double',12);c=reshape(c,'4','tandem',12);
 const cells=cellsOf({circuits:c,positions:12});
 const bi=cells.find(x=>x.id==='1');assert.deepEqual([bi.x0,bi.y0,bi.y1],[0,0,4]);
 const two=cells.find(x=>x.id==='2');assert.deepEqual([two.x0,two.y0,two.y1],[1+GAP,0,2]);
 assert.equal(cellAt(cells,0.5,3.5).id,'1');
 assert.equal(cellAt(cells,1.6,1.5).id,'2');
 const t=cells.filter(x=>x.x0===1+GAP&&x.y0>=2&&x.y1<=4);assert.equal(t.length,2,'jumelé : 2 demi-cases');
 assert.equal(cellAt(cells,-1,1),null);
 assert.deepEqual(breakerCenter({position:3,half:'',poles:1},12),{x:0.5,y:3});
 assert.deepEqual(breakerCenter({position:4,half:'B',poles:1},12),{x:1+GAP+0.5,y:3.5});
 assert.deepEqual(breakerCenter({position:1,half:'',poles:2},12),{x:0.5,y:2});
 assert.equal(breakerCenter({position:13,half:'',poles:1},12),null);
 assert.equal(gridCorners(12)[2][0],gridWidth());
});

// Image synthétique texturée (taches) et sa version déformée par une homographie connue.
function texture(w,h,seed=5){
 const r=rng(seed),blobs=Array.from({length:260},()=>({x:r()*w,y:r()*h,s:2+r()*7,v:r()*200-100}));
 const img=new Float32Array(w*h).fill(120);
 for(const b of blobs)for(let y=Math.max(0,b.y-b.s*3|0);y<Math.min(h,b.y+b.s*3);y++)for(let x=Math.max(0,b.x-b.s*3|0);x<Math.min(w,b.x+b.s*3);x++){const d=((x-b.x)**2+(y-b.y)**2)/(b.s*b.s);img[y*w+x]+=b.v*Math.exp(-d);}
 return img;
}
function warp(src,w,h,H){ // dst(x) = src(H⁻¹ x)
 const Hi=invert(H),out=new Float32Array(w*h).fill(120);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const [u,v]=apply(Hi,x,y);if(u<0||v<0||u>w-2||v>h-2)continue;const x0=u|0,y0=v|0,fx=u-x0,fy=v-y0,i=y0*w+x0;out[y*w+x]=(src[i]*(1-fx)+src[i+1]*fx)*(1-fy)+(src[i+w]*(1-fx)+src[i+w+1]*fx)*fy;}
 return out;
}
test('Lucas-Kanade retrouve un déplacement de 9 px',()=>{
 const w=320,h=240,a=texture(w,h),b=warp(a,w,h,[1,0,9,0,1,-5,0,0,1]);
 const pa=buildPyramid(a,w,h),pb=buildPyramid(b,w,h);
 const pts=detectCorners(pa[0],{max:40});assert.ok(pts.length>=25,'coins : '+pts.length);
 let ok=0;for(const [x,y] of pts){const f=lkTrack(pa,pb,x,y);if(f&&Math.abs(f[0]-x-9)<0.3&&Math.abs(f[1]-y+5)<0.3)ok++;}
 assert.ok(ok>=pts.length*0.85,`${ok}/${pts.length}`);
});
test('suivi d’un plan sur une séquence avec perspective',()=>{
 const w=320,h=240,base=texture(w,h,11);
 const t=new PlaneTracker({rand:rng(4)});
 t.push(base,w,h);
 assert.ok(t.anchor(),'points de départ');
 // Mouvement progressif : translation, rotation légère et perspective.
 let Htrue=[1,0,0,0,1,0,0,0,1];
 for(let k=1;k<=12;k++){
  const a=k*0.006,Hk=[Math.cos(a)*(1+k*0.004),-Math.sin(a),k*2.2,Math.sin(a),Math.cos(a)*(1+k*0.004),k*-1.1,k*1.2e-5,k*-0.8e-5,1];
  Htrue=Hk;
  const r=t.push(warp(base,w,h,Hk),w,h);
  assert.ok(!r.lost,'perdu à l’image '+k);
 }
 for(const [x,y] of [[60,50],[260,60],[250,190],[70,180],[160,120]]){
  const [u,v]=apply(t.H,x,y),[p,q]=apply(Htrue,x,y);
  close(u,p,1.5,'x');close(v,q,1.5,'y');
 }
 // Passage au repère de la grille : la grille 2,12 × 20 posée sur un rectangle de l'image d'ancrage.
 const Hg=fitHomography(gridCorners(20),[[80,40],[240,40],[240,200],[80,200]]);
 assert.ok(t.rebase(mul(t.H,Hg),[[-0.2,-1],[gridWidth()+0.2,-1],[gridWidth()+0.2,21],[-0.2,21]]));
 const r=t.push(warp(base,w,h,Htrue),w,h);assert.ok(!r.lost);
 const [u,v]=apply(t.H,gridWidth(),20),[p,q]=apply(Htrue,240,200);close(u,p,1.5);close(v,q,1.5);
});

import {homographyFromLocate} from '../public/artrack.js';
import {cleanLocate,cleanLayout,locateBreakers,LOCATE_SCHEMA} from '../api/_lib/ai.js';
test('calage IA : grille posée malgré une lecture fausse',()=>{
 // Panneau de 20 positions vu en perspective sur une image 720×1280.
 const W=720,Hh=1280,Htrue=fitHomography(gridCorners(20),[[180,300],[560,320],[540,1000],[200,980]]);
 const toN=([x,y])=>({x:x/W*1000,y:y/Hh*1000});
 const breakers=[];
 for(const p of [1,2,3,4,5,8,9,12,13,15,17,18,19,20]){const c=breakerCenter({position:p,half:'',poles:1},20);const q=toN(apply(Htrue,c.x,c.y));breakers.push({position:p,half:'',poles:1,spans_next:false,x:q.x+3,y:q.y-2});}
 breakers.push({position:6,half:'',poles:1,spans_next:false,...toN(apply(Htrue,0.5,15))}); // 6 lu à la place de 15 : écarté
 const H=homographyFromLocate({breakers,zone:{found:false}},W,Hh,20,{rand:rng(2)});
 assert.ok(H);
 for(const [x,y] of gridCorners(20)){const [u,v]=apply(H,x,y),[p,q]=apply(Htrue,x,y);close(u,p,12);close(v,q,12);}
 // Une seule colonne lue : la zone complète l'information.
 const left=breakers.filter(b=>b.position%2===1&&b.position<=19&&b.position!==6);
 const z={found:true,top_position:1,bottom_position:19,...Object.fromEntries(['top_left','top_right','bottom_right','bottom_left'].map((k,i)=>[k,toN(apply(Htrue,...gridCorners(20)[i]))]))};
 const H2=homographyFromLocate({breakers:left,zone:z},W,Hh,20,{rand:rng(5)});
 assert.ok(H2);const [u,v]=apply(H2,gridWidth(),10),[p,q]=apply(Htrue,gridWidth(),10);close(u,p,12);close(v,q,12);
 assert.equal(homographyFromLocate({breakers:left.slice(0,3),zone:{found:false}},W,Hh,20),null,'trop peu de points');
});
test('repérage IA : nettoyage et appel du modèle',async()=>{
 const l=cleanLayout({positions:20,brand:'Siemens',breakers:[{pos:'1/3',amps:40,format:'double',label:'Cuisinière'},{pos:'',amps:15}]});
 assert.equal(l.breakers.length,1);assert.throws(()=>cleanLayout({positions:7.5}));
 const c=cleanLocate({is_panel:true,zone:{found:true,top_left:{x:-5,y:2000}},breakers:[{position:3,x:500,y:400,poles:2},{position:99,x:1,y:1}],confidence:3},20);
 assert.deepEqual(c.zone.top_left,{x:0,y:1000});assert.equal(c.breakers.length,1);assert.equal(c.confidence,1);
 assert.ok(LOCATE_SCHEMA.required.includes('breakers'));
 process.env.OPENAI_API_KEY='test';
 let sent;
 const fetchImpl=async(url,o)=>{sent=JSON.parse(o.body);return {ok:true,status:200,json:async()=>({output_text:JSON.stringify({is_panel:true,zone:{found:false},breakers:[{position:1,half:'',poles:1,spans_next:false,x:100,y:200,confidence:.9}],confidence:.8,warnings:[]}),usage:{input_tokens:10,output_tokens:5}})};};
 const out=await locateBreakers({image:'data:image/jpeg;base64,/9j/AAAA',layout:{positions:20,breakers:[]}},{fetchImpl});
 assert.equal(out.scan.breakers[0].x,100);assert.equal(sent.text.format.name,'reperage_disjoncteurs');
 assert.equal(sent.input[0].content[1].type,'input_image');
 await assert.rejects(locateBreakers({image:'data:application/pdf;base64,AAAA',layout:{positions:20}},{fetchImpl}));
 delete process.env.OPENAI_API_KEY;
});
test('repérage IA : réflexion réduite, retirée si le modèle la refuse',async()=>{
 process.env.OPENAI_API_KEY='test';
 const bodies=[];
 const ok={output_text:JSON.stringify({is_panel:true,zone:{found:false},breakers:[],confidence:.5,warnings:[]}),usage:{input_tokens:1,output_tokens:1}};
 const fetchImpl=async(url,o)=>{const b=JSON.parse(o.body);bodies.push(b);
  if(b.reasoning)return {ok:false,status:400,json:async()=>({error:{param:'reasoning.effort',message:'Unsupported parameter'}})};
  return {ok:true,status:200,json:async()=>ok};};
 await locateBreakers({image:'data:image/jpeg;base64,/9j/AAAA',layout:{positions:20,breakers:[]}},{fetchImpl});
 assert.equal(bodies.length,2);assert.deepEqual(bodies[0].reasoning,{effort:'low'});assert.equal(bodies[1].reasoning,undefined);assert.equal(bodies[1].model,bodies[0].model);
 delete process.env.OPENAI_API_KEY;
});
