import {mindMap} from '/js/mindmap.js';
const P=(id,name,tag,kind,location,o={})=>({id,name,tag,kind,location,progress:o.progress??100,mainAmps:o.main??null,fedFrom:o.from||'',fedFromCircuit:o.circ||'',feedAmps:o.amps??null});
const sites=[
 {id:'s1',name:'Maison Mirabel',city:'Mirabel',province:'QC',panels:[P('p1','Panneau principal','P1','Principal','Sous-sol, salle mécanique',{main:200}),P('g','Garage','SP1','Sous-panneau','Garage détaché',{main:100,from:'p1',circ:'14/16',amps:60,progress:80}),P('at','Atelier de menuiserie et d’ébénisterie','SP2','Sous-panneau','Garage, mezzanine',{main:60,from:'g',circ:'1/3',amps:40,progress:40}),P('ss','Sous-sol','SP3','Sous-panneau','',{main:100,from:'p1',circ:'18/20',amps:100}),P('spa','Spa','SP4','Sous-panneau','Cour arrière',{from:'p1',circ:'30/32',amps:50})]},
 {id:'s2',name:'Chalet du lac Supérieur — bâtiment principal et annexe',city:'Lac-Supérieur',province:'QC',shared:{by:'Marc Tremblay'},panels:[P('c1','Principal chalet','P','Principal','Entrée',{main:200}),P('c2','Annexe (dortoir des invités)','A','Sous-panneau','Annexe',{from:'c1',circ:'2/4',amps:60,progress:90})]},
 {id:'s3',name:'Duplex rue Saint-Eustache',city:'Saint-Eustache',province:'QC',panels:[P('d1','Logement 1','L1','Principal','Sous-sol',{main:100}),P('d2','Logement 2','L2','Principal','Sous-sol',{main:100,progress:60})]},
 {id:'s4',name:'Nouveau client',city:'Blainville',province:'QC',panels:[]}];
document.getElementById('a').append(mindMap(sites));
document.getElementById('b').append(mindMap([sites[0]],{single:true}));
