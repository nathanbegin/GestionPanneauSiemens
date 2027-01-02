import test from 'node:test';import assert from 'node:assert/strict';
import {feedForest,feedAmps,blank,designation} from '../public/model.js';

const P=(id,kind,fedFrom='',fedFromCircuit='',name=id)=>({id,name,tag:'',kind,fedFrom,fedFromCircuit});
const shape=t=>t.map(n=>[n.panel.id,shape(n.children)]);
test('arbre d’alimentation : principal, sous-panneaux triés par circuit, petits-enfants',()=>{
 const f=feedForest([P('g','Sous-panneau','p','20/22'),P('p','Principal'),P('a','Sous-panneau','p','5/7'),P('x','Sous-panneau','g','3/5')]);
 assert.deepEqual(shape(f),[['p',[['a',[]],['g',[['x',[]]]]]]]);
});
test('source absente ou boucle : le panneau reste affiché une seule fois',()=>{
 assert.deepEqual(shape(feedForest([P('s','Sous-panneau','absent','1')])),[['s',[]]]);
 const f=feedForest([P('a','Sous-panneau','b'),P('b','Sous-panneau','a')]);
 assert.equal(f.flatMap(function all(n){return [n.panel.id,...n.children.flatMap(all)];}).length,2);
});
test('liaison lue dans details (vue d’un site)',()=>{
 const f=feedForest([{id:'p',name:'P',kind:'Principal',details:{}},{id:'s',name:'S',kind:'Sous-panneau',details:{fedFrom:'p',fedFromCircuit:'2/4'}}]);
 assert.deepEqual(shape(f),[['p',[['s',[]]]]]);
});
test('calibre du disjoncteur d’alimentation',()=>{
 const circuits=blank(24).map(c=>({...c}));
 const two=circuits.find(c=>designation(c)==='2');
 const rows=[{id:'p',details:{},circuits:circuits.map(c=>c===two?{...c,amps:60}:c)},{id:'s',details:{fedFrom:'p',fedFromCircuit:'2'}},{id:'t',details:{fedFrom:'p',fedFromCircuit:'99'}}];
 const m=feedAmps(rows);
 assert.equal(m.get('s'),60);assert.equal(m.has('t'),false);
});
