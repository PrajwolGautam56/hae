import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import ts from 'typescript';

const require=createRequire(import.meta.url),mod={exports:{}};
const source=(await readFile('app/product-combobox.tsx','utf8')).replace(/^import.*\n/gm,'');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
// Drive the real JSX handlers and effects with deterministic layout rectangles.
function harness(){
 const values=[false,0],effects=[],selected=[],typed=[],products=Array.from({length:25},(_,i)=>({id:`product-${i}`,name:`Gear oil ${i}`,stock_qty:0,unit:'L'}));
 let slot=0,tree,props={products,value:'gear',selectedId:'',label:'Item name 1',onInput:value=>typed.push(value),onSelect:product=>selected.push(product)};
 const modal={scrollTop:777},list={scrollTop:0,clientTop:1,clientHeight:230,getBoundingClientRect:()=>({top:100}),querySelector(selector){assert.equal(selector,'[role="option"][aria-selected="true"]');const index=Math.min(values[1],props.products.length);return{getBoundingClientRect:()=>({top:101+index*50-list.scrollTop,bottom:151+index*50-list.scrollTop,height:50})};}};
 const module={exports:{}};
 new Function('require','module','exports','useId','useState','useRef','useEffect','matchingProducts',js)(require,module,module.exports,()=> 'products',()=>{const index=slot++;return[values[index],value=>{values[index]=typeof value==='function'?value(values[index]):value}]},()=>({current:list}),fn=>effects.push(fn),(rows)=>rows);
 function render(){slot=0;effects.length=0;tree=module.exports.default(props);for(const effect of effects)effect();return tree;}
 function key(key,composing=false){let prevented=false;tree.props.children[0].props.onKeyDown({key,nativeEvent:{isComposing:composing},preventDefault:()=>{prevented=true}});render();return prevented;}
 render();return{values,selected,typed,list,modal,key,render,get tree(){return tree},setProducts(products){props={...props,products};render();},module};
}
test('ArrowDown opens at the first product and keeps lower choices visible without scrolling the invoice',()=>{
 const h=harness();assert.equal(h.key('ArrowDown'),true);assert.equal(h.values[1],0);assert.equal(h.list.scrollTop,0);
 for(let i=0;i<20;i++)h.key('ArrowDown');assert.equal(h.values[1],20);assert.equal(h.list.scrollTop,820);assert.equal(h.modal.scrollTop,777);
 assert.equal(h.tree.props.children[0].props['aria-activedescendant'],'products-option-20');
 h.key('Enter');assert.equal(h.selected[0].id,'product-20');assert.equal(h.values[0],false);
});
test('ArrowUp reveals earlier options, wraps consistently, and Enter can choose the custom action',()=>{
 const h=harness();h.key('ArrowDown');for(let i=0;i<20;i++)h.key('ArrowDown');for(let i=0;i<20;i++)h.key('ArrowUp');assert.equal(h.values[1],0);assert.equal(h.list.scrollTop,0);
 h.key('ArrowUp');assert.equal(h.values[1],25);assert(h.list.scrollTop>0);h.key('Enter');assert.deepEqual(h.typed,['gear']);assert.equal(h.selected.length,0);
 h.key('ArrowDown');assert.equal(h.values[1],0);assert.equal(h.list.scrollTop,0);
});
test('Escape closes suggestions, filtered options clamp the highlight, and IME input is not intercepted',()=>{
 const h=harness();h.key('ArrowDown');h.key('ArrowDown');assert.equal(h.values[1],1);h.key('Escape');assert.equal(h.values[0],false);
 h.key('ArrowDown');assert.equal(h.values[1],0);assert.equal(h.key('ArrowDown',true),false);assert.equal(h.values[1],0);assert.equal(h.key('Enter',true),false);assert.equal(h.selected.length,0);
 for(let i=0;i<20;i++)h.key('ArrowDown');h.setProducts([]);assert.equal(h.tree.props.children[0].props['aria-activedescendant'],'products-option-0');
 const listbox=h.tree.props.children[1];assert.equal(listbox.props.children[2].props['aria-selected'],true);h.key('Enter');assert.deepEqual(h.typed,['gear']);
});
test('scrolling is a nearest-edge adjustment, ignores hidden lists, and never calls page scrollIntoView',()=>{
 const h=harness(),scroll=h.module.exports.scrollProductOptionIntoView;
 let position=50;const list={clientTop:1,clientHeight:100,getBoundingClientRect:()=>({top:10}),get scrollTop(){return position},set scrollTop(value){position=value}};
 scroll(list,{getBoundingClientRect:()=>({top:20,bottom:70,height:50})});assert.equal(position,50);
 scroll(list,{getBoundingClientRect:()=>({top:100,bottom:140,height:40})});assert.equal(position,79);
 scroll(list,{getBoundingClientRect:()=>({top:0,bottom:40,height:40})});assert.equal(position,68);
 scroll({...list,clientHeight:0},null);scroll(null,null);assert.doesNotMatch(source,/\.scrollIntoView\(/);
});
