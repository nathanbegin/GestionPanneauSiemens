import {mindMap} from '/js/mindmap.js';
import {icon} from '/js/icons.js';
import {h} from '/js/dom.js';
const P=(id,name,tag,kind,location,o={})=>({id,name,tag,kind,location,progress:o.progress??100,mainAmps:o.main??null,fedFrom:o.from||'',fedFromCircuit:o.circ||'',feedAmps:o.amps??null,positions:o.pos??40,brand:o.brand||'',model:o.model||''});
const claudette={id:'c',name:'Claudette',city:'Ferme-Neuve',province:'QC',panels:[P('a','Panneau principal','','Principal','',{main:200,progress:80,brand:'Siemens',model:'EQ',pos:40}),P('b','Panneau principal','','Principal','',{progress:15,pos:24}),P('s','Sous-panneau garage','','Sous-panneau','Garage',{from:'a',circ:'14/16',amps:60,progress:50,pos:12})]};
const sites=[
 {id:'s1',name:'Maison Mirabel',city:'Mirabel',province:'QC',panels:[P('p1','Panneau principal','P1','Principal','Sous-sol, salle mécanique',{main:200,brand:'Siemens',model:'EQ'}),P('g','Garage','SP1','Sous-panneau','Garage détaché',{main:100,from:'p1',circ:'14/16',amps:60,progress:80}),P('at','Atelier de menuiserie et d’ébénisterie','SP2','Sous-panneau','Garage, mezzanine',{main:60,from:'g',circ:'1/3',amps:40,progress:40}),P('x','Four à bois','SP5','Sous-panneau','Atelier',{from:'at',circ:'2/4',amps:30})]},
 claudette];
const phone=h('div',{class:'phone-frame'});
const bar=h('div',{class:'card panels-bar'},h('button',{type:'button',class:'icon-btn','data-no-icon':''},icon('checksq',22)),h('h2',{text:'Panneaux'}),h('div',{class:'view-switch three'},...['grid','list','mindmap'].map((ic,i)=>h('button',{type:'button','data-no-icon':'',class:i==2?'on':''},icon(ic,16),h('span',{text:['Tuiles','Liste','Carte'][i]})))));
phone.append(bar,mindMap([claudette],{single:true}));
document.getElementById('a').append(phone);
const phone2=h('div',{class:'phone-frame'});phone2.append(mindMap(sites));
document.getElementById('b').append(phone2);
