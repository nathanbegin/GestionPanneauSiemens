// Démonstration sans inscription : un faux serveur en mémoire (rien n'est envoyé ni enregistré).
import {DEMO_SITE,DEMO_PANEL} from './demo-data.js';
import {stats,validate,normalize,cleanPanelMeta,panelTitle} from '../model.js';

export const DEMO_USER={id:'demo',name:'Visiteur',email:'demo@exemple.ca',profile:{accountType:'pro',lang:'fr'},isAdmin:false,hasPassword:true};
const PLAN={id:'demo',name:'Démonstration',audience:'electricien',features:{planning:true,branding:false,team:false},panelLimit:null,siteLimit:null,quotaType:'active'};
const fail=(status,message)=>Object.assign(new Error(message),{status});

export function createDemoApi(){
 let panel=structuredClone(DEMO_PANEL);
 const summary=()=>({id:panel.id,name:panel.name,tag:panel.tag,kind:panel.kind,location:panel.location,positions:panel.positions,details:panel.details,stats:stats(panel.circuits),updatedAt:new Date().toISOString(),progress:stats(panel.circuits).progress});
 const siteOut=()=>({...DEMO_SITE,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
 return async function demoApi(path,{method='GET',body}={}){
  const u=new URL(path,'http://demo.local'),p=u.pathname,q=u.searchParams;
  if(p==='/api/auth')return {user:DEMO_USER,features:{}};
  if(p==='/api/billing')return {plan:{...PLAN,name:'Accès complet'},live:true,subscription:null,limit:500,used:7,credits:5,activePanels:7,sites:4,canCreatePanel:true,canCreateSite:true,seats:1,teamSize:1,creditPacks:[],promo:false};
  if(p==='/api/sites'&&q.get('action')==='handoff-inbox')return {items:[]};
  if(p==='/api/sites'&&q.get('action')==='trash')return {items:[]};
  if(p==='/api/sites'&&q.get('search')!==null)return {results:[]};
  if(p==='/api/sites'&&!q.get('id')){const d=n=>new Date(Date.UTC(2026,10,n,15)).toISOString();const mk=(id,name,n,panels,extra={})=>({...siteOut(),id,name,street:'',city:'',province:'QC',postalCode:'',client:'',updatedAt:d(n),panelCount:panels.length,panels,...extra});const pp=(id,tag,name,progress)=>({id,tag,name,progress});
   return {sites:[{...siteOut(),panelCount:1,panels:[summary()]},mk('s1','L2c',17,[pp('a','','Sous-panneau',60),pp('b','P-1','Principal',100)]),mk('s2','Résidence Desjardins-Lapointe',12,[pp('c','P-1','Principal',100),pp('e','P-2','Garage',100)]),mk('s3','Maison principale',9,[pp('f','P-2','Principal',5),pp('g','','Test',19)],{client:'Nathan Bégin-Tremblay',city:'Saint-Jean-sur-Richelieu'}),mk('s4','M5a',3,[])]};}
  if(p==='/api/sites'&&q.get('id')){const st=(i,c)=>({...summary().stats,identified:i,toConfirm:c,progress:Math.round(i/(i+c||1)*100)});return {site:{...siteOut(),client:'Nathan Bégin'},panels:[summary(),{...summary(),id:'x1',tag:'',name:'Panneau du garage détaché arrière',kind:'Sous-panneau',location:'',positions:24,details:{mainAmps:60,fedFrom:panel.id,fedFromCircuit:'1'},stats:st(0,22)},{...summary(),id:'x2',tag:'P-2',name:'test',kind:'Sous-panneau',location:'',positions:20,details:{building:'Abri jardin'},stats:st(1,18)}],access:'owner'};}
  if(p==='/api/panels'&&q.get('id')){
   if(method==='GET'&&q.get('action')==='history')return {versions:[]};
   if(method==='GET')return {panel,site:siteOut(),siblings:[{id:panel.id,name:panel.name,tag:panel.tag,kind:panel.kind,fedFrom:'',fedFromCircuit:''}],children:[],access:'owner',sharedBy:null};
   if(method==='PUT'){
    if(body.circuits!==undefined)panel={...panel,circuits:validate(normalize(body.circuits,{positions:panel.positions}),{positions:panel.positions})};
    if(body.meta){const m=cleanPanelMeta(body.meta);panel={...panel,name:m.name,tag:m.tag,kind:m.kind,location:m.location,details:m.details};}
    panel.revision++;return {panel};
   }
  }
  throw fail(404,'Cette fonction n’est pas disponible dans la démonstration. Créez un compte gratuit pour l’essayer.');
 };
}
