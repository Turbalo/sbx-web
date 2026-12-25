import {useId,useMemo,useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import {ChevronDown, Info, SlidersHorizontal} from 'lucide-react'
import {FineGain} from './FineGain'
import {Switch} from './components'
import type {Params, Preset, Values} from './contracts'
import {db,dragGain,gainStep,label,match,presetKey,presetName} from './presets'
import {t} from './i18n'
import './micEq.css'

const bands=['micBand1','micBand2','micBand3','micBand4','micBand5','micBand6','micBand7','micBand8'] as const
type Band=typeof bands[number]
interface Curve {
  key:string
  preset:Preset
  gains:Params
  included:Band[]
  missing:number[]
}

function micCurves(presets:Preset[]) {
  const curves:Curve[]=[]
  const factory=new Set<string>()
  for(const preset of presets){
    if(preset.kind!=='other')continue
    const included=bands.filter(k=>preset.headphones[k]!=null)
    if(!included.length)continue
    // Built-ins precede Command imports. Preserve custom names and the position of any gaps.
    const standard=preset.source!=='user'&&/^(?:VoiceEq\s*·\s*)?Preset\s*(?:DM)?\d+$/i.test(preset.name)
    if(standard){
      const signature=JSON.stringify(bands.map(k=>preset.headphones[k]))
      if(factory.has(signature))continue
      factory.add(signature)
    }
    const gains:Params={}
    for(const k of included)gains[k]=preset.headphones[k]
    const missing=bands.flatMap((k,i)=>gains[k]==null?[i+1]:[])
    curves.push({key:presetKey(preset),preset,gains,included,missing})
  }
  return curves
}

// Reference labels from the factory VoiceEq profiles, not measurements of the DSP filters.
const frequencies=[31,62,125,250,500,1000,2000,4000] as const

function bandGuides(){
  const tips=[
    t('Cut to reduce low rumble from wind or vibrations.','Убавьте, чтобы приглушить низкий гул от ветра или вибраций.'),
    t('Cut if deep bass overwhelms your voice.','Убавьте, если бас заглушает голос.'),
    t('Boost for warmth. Cut if your voice sounds too bassy.','Прибавьте для теплоты. Убавьте, если в голосе слишком много баса.'),
    t('Boost for a fuller voice. Cut if it sounds muddy.','Прибавьте для полноты голоса. Убавьте, если слова звучат глухо.'),
    t('Cut if your voice sounds like it is inside a box.','Убавьте, если голос звучит как из коробки.'),
    t('Boost to bring your voice forward. Cut to soften a nasal tone.','Прибавьте, чтобы выделить голос. Убавьте, чтобы смягчить гнусавость.'),
    t('Boost for clearer speech. Cut if your voice sounds harsh.','Прибавьте для разборчивости речи. Убавьте, если голос звучит резко.'),
    t('Boost for clearer consonants. Cut if they sound too sharp.','Прибавьте для чёткости согласных. Убавьте, если они звучат слишком резко.')
  ]
  return frequencies.map((hz,i)=>{
    const unit=hz<1000?t('Hz','Гц'):t('kHz','кГц')
    const number=hz<1000?hz:hz/1000
    return {number,unit,name:number+' '+unit,tip:tips[i]}
  })
}

interface BandEditorProps {
  values:Values
  allowed:(k:Band)=>boolean
  change:(k:Band,n:number)=>void
}

function BandEditor({values,allowed,change}:BandEditorProps){
  const id=useId()
  const graph=useRef<HTMLDivElement>(null)
  const drag=useRef<{pointer:number,index:number,y:number,initial:number,height:number,last:number}|null>(null)
  const [active,select]=useState(0)
  const guides=bandGuides()
  const unit=t('dB','дБ')
  const gains=bands.map(k=>values[k])
  const writable=(i:number)=>gains[i]!=null&&allowed(bands[i])
  const reading=(i:number)=>gains[i]==null?t('Unknown','Неизвестно'):db(gains[i])+' '+unit
  function start(e:PointerEvent<HTMLElement>,i:number){
    const initial=gains[i]
    const height=graph.current?.getBoundingClientRect().height
    if(!e.isPrimary||e.button!==0||drag.current||!height||initial==null||!writable(i))return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={pointer:e.pointerId,index:i,y:e.clientY,initial,height,last:initial}
    select(i)
  }
  function move(e:PointerEvent<HTMLElement>){
    const d=drag.current
    if(!d||d.pointer!==e.pointerId||!writable(d.index))return
    // Use the initial grab offset and geometry throughout one live-write gesture.
    const delta=(d.y-e.clientY)*24/d.height
    const next=dragGain(d.initial,delta)
    if(d.last===next)return
    d.last=next
    change(bands[d.index],next)
  }
  function stop(e:PointerEvent<HTMLElement>){
    if(drag.current?.pointer===e.pointerId)drag.current=null
  }
  const selected=gains[active]
  return <>
    <div className="mic-graph" aria-hidden="true">
      <div className="mic-graph-scale"><span>+12</span><span>0</span><span>−12</span></div>
      <div className="mic-graph-plot" ref={graph}>
        <svg viewBox="0 0 16 24" preserveAspectRatio="none">
          <path d="M0 12H16" className="mic-graph-zero"/>
          {gains.map((v,i)=>{
            const next=gains[i+1]
            return v!=null&&next!=null?<line key={i} x1={2*i+1} y1={12-v} x2={2*i+3} y2={12-next}/>:null
          })}
        </svg>
        {gains.map((v,i)=><div className="mic-graph-band" key={i} data-active={i===active}>
          {v!=null&&<i style={{top:(12-v)/24*100+'%'}} data-locked={!writable(i)}
            title={guides[i].name+' · '+reading(i)} onPointerDown={e=>start(e,i)} onPointerMove={move}
            onPointerCancel={stop} onPointerUp={stop} onLostPointerCapture={stop}/>}
        </div>)}
      </div>
    </div>
    <div className="mic-bands">
      <span className="mic-unit" aria-hidden="true">{unit}</span>
      {bands.map((k,i)=>{
        const value=gains[i]
        const guide=guides[i]
        const level=((value??0)+12)/24*100
        const title=t('Band {0}','Полоса {0}',i+1)
        return <div key={k} className="mic-band" data-active={i===active}>
          <div className="fader-track" style={{'--level':level+'%','--bar':Math.abs(level-50)+'%'} as CSSProperties}>
            <div className="rail"><i/></div><div className="knob"><b/></div>
            <input type="range" min={-12} max={12} step={gainStep} value={value??0} disabled={!writable(i)}
              aria-orientation="vertical" aria-label={guide.name} aria-valuetext={reading(i)} aria-describedby={id+'-'+i}
              title={guide.name+' · '+guide.tip} onFocus={()=>select(i)} onPointerDown={()=>select(i)}
              onChange={e=>{select(i);change(k,e.currentTarget.valueAsNumber)}}/>
          </div>
          <button className="mic-frequency" type="button" aria-label={guide.name} aria-pressed={i===active}
            aria-describedby={id+'-'+i} title={guide.tip} onClick={()=>select(i)}>
            {guide.number}<small>{guide.unit}</small>
          </button>
          <span className="mic-reading" aria-hidden="true">{value==null?'—':db(value)}</span>
          <span id={id+'-'+i} hidden>{title} · {guide.tip}</span>
        </div>
      })}
    </div>
    <div className="mic-guide">
      <p><strong>{guides[active].name}</strong> {guides[active].tip}</p>
      <FineGain name={guides[active].name} value={selected} disabled={!writable(active)} change={n=>change(bands[active],n)}/>
    </div>
  </>
}

interface Props {
  values:Values
  presets:Preset[]
  allowed:(k:keyof Params)=>boolean
  set:(k:keyof Params,n:number)=>void
  patch:(p:Params)=>void
}

export function MicEq({values,presets,allowed,set,patch}:Props){
  const id=useId()
  const curves=useMemo(()=>micCurves(presets),[presets])
  const [chosen,choose]=useState<string>()
  const picked=curves.find(c=>c.key===chosen&&match(c.gains,values))
  // A partial match cannot identify a preset. Only show it after an explicit selection.
  const current=picked&&!picked.missing.length?picked:curves.find(c=>!c.missing.length&&match(c.gains,values))??picked
  const partial=current?.missing.length?current:undefined
  const writable=(c:Curve)=>c.included.every(allowed)
  return <section className="card group mic-eq">
    <header>
      <h3><SlidersHorizontal/>{label.micEq}</h3>
      <Switch name={label.micEq} value={values.micEq} disabled={!allowed('micEq')} onChange={n=>set('micEq',n)}/>
    </header>
    <div className="mic-eq-body">
      <section className="mic-curves" aria-labelledby={id+'-curve'}>
        <h4 id={id+'-curve'}>{t('Preset curve','Готовая кривая')}</h4>
        <p id={id+'-intro'}>{t('A curve is a set of band levels. Pick one to adjust several bands at once.','Кривая — набор уровней полос. Выберите пресет, чтобы изменить сразу несколько полос.')}</p>
        {curves.length?<div className="select">
          <select aria-label={t('Microphone preset','Пресет микрофона')}
            aria-describedby={id+'-intro'+(partial?' '+id+'-partial':'')}
            disabled={!curves.some(writable)} value={current?.key??''}
            onChange={e=>{
              const curve=curves.find(c=>c.key===e.target.value)
              if(!curve||!writable(curve))return
              choose(curve.key)
              patch(curve.gains)
            }}>
            <option disabled value="">{bands.every(k=>values[k]!=null)?t('Custom curve','Своя кривая'):t('Choose a preset','Выберите пресет')}</option>
            {curves.map(c=><option key={c.key} value={c.key} disabled={!writable(c)}>
              {presetName(c.preset)}{c.missing.length?' · '+c.included.length+'/8':''}
            </option>)}
          </select><ChevronDown/>
        </div>:<p>{t('Go to Presets and import PresetConfig.json from the G6 folder.','Импортируйте PresetConfig.json из папки G6 в разделе «Пресеты».')}</p>}
        {partial&&<p className="mic-partial" id={id+'-partial'}><Info/><span>
          <strong>{partial.included.length}/8</strong>
          {partial.missing.length===1
            ? t('{0} leaves band {1} unchanged.','«{0}» не меняет полосу {1}.',presetName(partial.preset),partial.missing[0])
            : t('{0} leaves bands {1} unchanged.','«{0}» не меняет полосы {1}.',presetName(partial.preset),partial.missing.join(', '))}
        </span></p>}
        {values.micEq===0&&<p className="mic-bypass">{t('Turn on Microphone EQ to hear your changes.','Чтобы услышать изменения, включите эквалайзер микрофона.')}</p>}
      </section>
      <section className="mic-manual" aria-labelledby={id+'-manual'}>
        <h4 id={id+'-manual'}>{t('Individual bands','Ручная настройка полос')}</h4>
        <p>{t('Drag a point or move a slider to adjust one band. At 0 dB the gain is neutral.','Перетащите точку или сдвиньте ползунок, чтобы изменить одну полосу. При 0 дБ уровень не меняется.')}</p>
        <BandEditor values={values} allowed={allowed} change={(k,n)=>{choose(undefined);set(k,n)}}/>
        <p className="mic-reference">{t('Select a frequency for a voice tip. Frequencies from factory presets are shown as a guide.','Нажмите на частоту, чтобы увидеть подсказку для голоса. Частоты из заводских пресетов указаны для ориентира.')}</p>
      </section>
    </div>
  </section>
}
