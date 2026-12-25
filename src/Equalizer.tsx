import { useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { eqKeys, label, hz, freq, db, gainStep, dragGain } from './presets'
import {FineGain} from './FineGain'
import type {Params, Values} from './contracts'
import {t} from './i18n'

type Point = [number, number]
export function curve(points: Point[]) {
  // Cubic Hermite interpolation. Horizontal tangents at local extrema avoid overshoot.
  const slopes=points.map(([x,y],i)=>{
    const prev=points[i-1], next=points[i+1]
    if(!prev||!next) return 0
    const a=(y-prev[1])/(x-prev[0]), b=(next[1]-y)/(next[0]-x)
    return a*b<=0?0:2*a*b/(a+b)
  })
  let d='M'+points[0].join(' ')
  for(let i=1;i<points.length;i++){
    const [a,b]=points[i-1], [x,y]=points[i], w=(x-a)/3
    d+=` C${a+w} ${b+w*slopes[i-1]} ${x-w} ${y-w*slopes[i]} ${x} ${y}`
  }
  return d
}
type Field=keyof Params
interface Props {
  values:Values
  set:(k:Field,n:number)=>void
  allowed:(k:Field)=>boolean
  muted:boolean
}
export function Equalizer({values,set,allowed,muted}:Props){
  const [active,highlight]=useState(-1)
  const [selected,select]=useState<Field>('eq31')
  const drag=useRef<{id:number,band:number,y:number,value:number}|null>(null)
  const graph=useRef<HTMLDivElement>(null)
  const unit=t('dB','дБ')
  const bands=eqKeys.map(k=>values[k])
  const points:Point[]=bands.map((v,i)=>[i*100+50,120-(v??0)*10])
  const d=curve([[0,points[0][1]],...points,[1000,points[9][1]]])
  function start(e:PointerEvent,band:number){
    const value=bands[band]
    if(!e.isPrimary||e.button!==0||drag.current||value==null||!allowed(eqKeys[band]))return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={id:e.pointerId,band,y:e.clientY,value}
    select(eqKeys[band])
    highlight(band)
  }
  function move(e:PointerEvent){
    const start=drag.current
    if(!start||start.id!==e.pointerId||!allowed(eqKeys[start.band]))return
    // Keep the initial offset when the finger lands off-centre on a point.
    const delta=(start.y-e.clientY)*24/graph.current!.getBoundingClientRect().height
    const next=dragGain(start.value,delta)
    if(bands[start.band]!==next)set(eqKeys[start.band],next)
  }
  function stop(e:PointerEvent){
    if(drag.current?.id!==e.pointerId)return
    drag.current=null
    highlight(-1)
  }
  function fader(key:Field,idx:number,name:string) {
    const v=values[key]
    const gain=v==null?'—':db(v)
    const percentage=100*((v??0)+12)/24
    return <div className={'fader '+(active===idx?'active':'')} key={key} data-selected={selected===key}
      onMouseEnter={()=>highlight(idx)} onMouseLeave={()=>highlight(-1)}>
      <div className="fader-track" style={{'--level':percentage+'%','--bar':Math.abs(percentage-50)+'%'} as CSSProperties}>
        <div className="rail"><i/></div><div className="knob"><b/></div>
        <input type="range" min="-12" max="12" step={gainStep} value={v??0} disabled={!allowed(key)}
          onPointerDown={()=>select(key)} onFocus={()=>{select(key);highlight(idx)}} onBlur={()=>highlight(-1)} aria-label={label[key]}
          aria-valuetext={v==null?t('Unknown','Неизвестно'):gain+' '+unit}
          onChange={e=>set(key,Number(e.target.value))} onDoubleClick={()=>set(key,0)}/>
      </div>
      <button type="button" className="band-name" onClick={()=>select(key)} aria-pressed={selected===key} aria-label={label[key]}>{name}</button>
      <output className={gain.length>4?'gain precise':'gain'} title={t('Double-click to reset','Двойной щелчок для сброса')} onDoubleClick={()=>allowed(key)&&set(key,0)}>{gain}</output>
    </div>
  }
  return <section className={'eq-body '+(muted?'bypassed':'')} aria-label={t('Ten bands and preamp','Десять полос и предусиление')}>
    <div className="eq-grid">
      <div className="response">
        <div className="scale">{[12,6,0,-6,-12].map(y=><span key={y}>{db(y)}</span>)}</div>
        <div className="plot" ref={graph}>
          <svg viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity=".36"/><stop offset="65%" stopColor="var(--accent)" stopOpacity=".12"/><stop offset="100%" stopColor="var(--accent)" stopOpacity=".015"/>
            </linearGradient></defs>
            {points.map(([x],i)=><path key={i} className={'vline '+(active===i?'active':'')} d={`M${x} 0V240`} />)}
            {[0,60,120,180,240].map(y=><path key={y} className={y===120?'zero':'hline'} d={`M0 ${y}H1000`}/>)}
            {bands.every(v=>v!=null)&&<><path d={d+' L1000 240 H0 Z'} fill="url(#fill)"/>
            <path d={d} fill="none" stroke="var(--accent)" vectorEffect="non-scaling-stroke" strokeWidth="2.6" className="eq-line"/></>}
          </svg>
          {points.map(([x,y],i)=>bands[i]!=null&&<div key={i} className={'plot-dot '+(active===i?'active':'')} style={{left:x/10+'%', top:y/2.4+'%'}}
            title={label[eqKeys[i]]+' · '+db(bands[i]!)+' '+unit}
            data-locked={!allowed(eqKeys[i])||undefined}
            onPointerDown={e=>start(e,i)} onPointerMove={move} onLostPointerCapture={stop}
            onPointerEnter={e=>{if(e.isPrimary&&!drag.current)highlight(i)}} onPointerLeave={()=>{if(!drag.current)highlight(-1)}}
            onDoubleClick={()=>allowed(eqKeys[i])&&set(eqKeys[i],0)}>
            {active===i&&<span className={y<60?'below':''}>{db(bands[i]!)} {unit}</span>}
          </div>)}
        </div>
      </div>
      <div className="faders">
        <div className="scale"><span>+12</span><span>0</span><span>−12</span></div>
        {eqKeys.map((k,i)=>fader(k,i,freq(hz[i])))}
      </div>
      <div className="preamp"><span title={label.preamp}>{t('Preamp','Предусил.')}</span>{fader('preamp',10,unit)}</div>
    </div>
    <div className="eq-fine"><strong>{label[selected]}</strong>
      <FineGain name={label[selected]} value={values[selected]} disabled={!allowed(selected)} change={n=>set(selected,n)}/>
    </div>
  </section>
}
