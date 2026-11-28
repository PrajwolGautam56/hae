"use client";
import{useEffect,useId,useRef,useState}from"react";
import{matchingProducts,type SearchProduct}from"../lib/product-search";
import"./product-combobox.css";
/** Scroll only the suggestions, never the surrounding invoice/modal or page. */
export function scrollProductOptionIntoView(list:HTMLElement|null,option:HTMLElement|null){
  if(!list||!option||list.clientHeight<=0)return;
  const top=list.getBoundingClientRect().top+list.clientTop,bottom=top+list.clientHeight,row=option.getBoundingClientRect();
  if(row.top<top||(row.height>list.clientHeight&&row.bottom>bottom))list.scrollTop+=row.top-top;
  else if(row.bottom>bottom)list.scrollTop+=row.bottom-bottom;
}
export default function ProductCombobox({products,value,selectedId,label,inputRef,onInput,onSelect,rememberCustomOnSave=false}:{products:SearchProduct[];value:string;selectedId:string;label:string;inputRef?:(element:HTMLInputElement|null)=>void;onInput:(text:string)=>void;onSelect:(product:SearchProduct)=>void;rememberCustomOnSave?:boolean}){
  const id=useId(),[open,setOpen]=useState(false),[active,setActive]=useState(0);
  const list=useRef<HTMLDivElement>(null),matches=matchingProducts(products,value),count=matches.length+1,activeIndex=Math.min(active,count-1);
  useEffect(()=>{if(open)scrollProductOptionIntoView(list.current,list.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')||null);},[open,activeIndex,value,products]);
  function choose(index:number){if(index<matches.length)onSelect(matches[index]);else onInput(value);setOpen(false);}
  return <div className="product-combobox"><input ref={inputRef} role="combobox" aria-label={label} autoComplete="off" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-options`} aria-activedescendant={open?`${id}-option-${activeIndex}`:undefined} value={value} placeholder="Type product name or SKU" onFocus={()=>{setOpen(true);setActive(0);}} onBlur={()=>setOpen(false)} onChange={event=>{onInput(event.target.value);setActive(0);setOpen(true);}} onKeyDown={event=>{if(event.nativeEvent?.isComposing)return;if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();setOpen(true);setActive(index=>!open?(event.key==="ArrowDown"?0:count-1):(Math.min(index,count-1)+(event.key==="ArrowDown"?1:-1)+count)%count);}else if(event.key==="Enter"&&open){event.preventDefault();choose(activeIndex);}else if(event.key==="Escape"){event.preventDefault();setOpen(false);}}}/>
    {open&&<div ref={list} id={`${id}-options`} role="listbox" aria-label={`${label} suggestions`} className="product-combobox-options">{matches.map((product,index)=><button type="button" tabIndex={-1} role="option" id={`${id}-option-${index}`} key={product.id} aria-selected={activeIndex===index} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(index)}><strong>{product.name}</strong><small>{product.sku?`${product.sku} · `:""}Stock {product.stock_qty??0} {product.unit||"pcs"}</small></button>)}{!matches.length&&<p>No matching saved product.</p>}<button type="button" tabIndex={-1} role="option" id={`${id}-option-${matches.length}`} aria-selected={activeIndex===matches.length} onPointerDown={event=>event.preventDefault()} onClick={()=>choose(matches.length)}>{rememberCustomOnSave?"Use custom item · remember in ready-to-sell product list":"Use typed name as custom / non-inventory item"}</button></div>}
    <small className="product-combobox-hint">{selectedId?"Saved product selected · stock is linked to this invoice":rememberCustomOnSave?"On saving this invoice, new custom names are remembered as ready-to-sell products with 0 stock. This custom line stays non-inventory; existing products remain unchanged.":"Custom / non-inventory until you select a saved product · stock will not change"}</small>
  </div>;
}
