import { useEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import {ChevronDown, X} from 'lucide-react'
export function IconButton({children, title, onClick, disabled, className=''}:{children:ReactNode,title:string,onClick:()=>void,disabled?:boolean,className?:string}) {
  return <button type="button" className={'icon-btn '+className} aria-label={title} title={title} onClick={onClick} disabled={disabled}>{children}</button>
}
export function Switch({name,value,onChange,disabled}:{name:string,value:number|undefined,onChange:(n:number)=>void,disabled?:boolean}) {
  return <button className="switch" type="button" role="switch" aria-label={name} aria-checked={value===1}
    title={value==null?'Нет данных':name} disabled={disabled || value==null} onClick={()=>onChange(value?0:1)}><i/></button>
}
export function Dialog({title,children,close}:{title:string,children:ReactNode,close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
  return <dialog ref={ref} onCancel={e=>{e.preventDefault();close()}} aria-label={title}
    onClick={e=>{if(e.target===ref.current)close()}}>
    <div className="modal"><header><h2>{title}</h2><IconButton title="Закрыть" onClick={close}><X/></IconButton></header>{children}</div>
  </dialog>
}
export function Select({name,value,options,disabled,onChange}:{name:string,value:number|undefined,options:[number,string][],disabled:boolean,onChange:(n:number)=>void}){
  return <div className="select"><select aria-label={name} value={value??''} disabled={disabled || value==null} onChange={e=>onChange(Number(e.target.value))}>
    {value==null&&<option value="">Нет данных</option>}
    {options.map(([v,title])=><option value={v} key={v} disabled={name==='Фильтр ЦАП'&&v===3}>{title}</option>)}
  </select><ChevronDown/></div>
}
export function Slider({name,value,onChange,disabled,min=0,max=100,step=1,unit='%'}:{name:string,value?:number,onChange:(n:number)=>void,disabled:boolean,min?:number,max?:number,step?:number,unit?:string}){
  return <div className="range"><input aria-label={name} type="range" min={min} max={max} step={step} disabled={disabled||value==null}
    style={{'--fill':100*((value??min)-min)/(max-min)+'%'} as CSSProperties} value={value??min} onChange={e=>onChange(Number(e.target.value))}/>
    <span>{value==null?'—':value+' '+unit}</span></div>
}
