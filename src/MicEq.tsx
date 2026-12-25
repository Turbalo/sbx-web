import {useId,useMemo,useState} from 'react'
import {ChevronDown, Info, SlidersHorizontal} from 'lucide-react'
import {Slider, Switch} from './components'
import type {Params, Preset, Values} from './contracts'
import {label,match,presetKey,presetName} from './presets'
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

function CurveGraph({values}:{values:Values}){
  const gains=bands.map(k=>values[k])
  if(!gains.some(v=>v!=null))return null
  return <div className="mic-graph" aria-hidden="true">
    <span className="mic-graph-title">{t('Current levels, dB','Текущие уровни, дБ')}</span>
    <div className="mic-graph-scale"><span>+12</span><span>0</span><span>−12</span></div>
    <div className="mic-graph-plot">
      <svg viewBox="0 0 16 24" preserveAspectRatio="none">
        <path d="M0 12H16" className="mic-graph-zero"/>
        {gains.map((v,i)=>{
          const next=gains[i+1]
          return v!=null&&next!=null?<line key={i} x1={2*i+1} y1={12-v} x2={2*i+3} y2={12-next}/>:null
        })}
      </svg>
      {gains.map((v,i)=><div className="mic-graph-band" key={i}>
        {v!=null&&<i style={{top:(12-v)/24*100+'%'}}/>}
        <span>{i+1}</span>
      </div>)}
    </div>
  </div>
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
  const unit=t('dB','дБ')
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
            ? t(`${presetName(partial.preset)} leaves band ${partial.missing[0]} unchanged.`,`«${presetName(partial.preset)}» не меняет полосу ${partial.missing[0]}.`)
            : t(`${presetName(partial.preset)} leaves bands ${partial.missing.join(', ')} unchanged.`,`«${presetName(partial.preset)}» не меняет полосы ${partial.missing.join(', ')}.`)}
        </span></p>}
        <CurveGraph values={values}/>
        {values.micEq===0&&<p className="mic-bypass">{t('Turn on Microphone EQ to hear your changes.','Чтобы услышать изменения, включите эквалайзер микрофона.')}</p>}
      </section>
      <section className="mic-manual" aria-labelledby={id+'-manual'}>
        <h4 id={id+'-manual'}>{t('Individual bands','Ручная настройка полос')}</h4>
        <p>{t('Each band covers one frequency range. Move its slider to boost or cut it. At 0 dB the gain is neutral.','Полоса — один диапазон частот. Ползунок усиливает или ослабляет только его. При 0 дБ уровень не меняется.')}</p>
        <div className="mic-bands">
          {bands.map((k,i)=>{
            const title=t('Band ','Полоса ')+(i+1)
            return <div key={k} className="mic-band">
              <span>{title}</span>
              <Slider name={title} value={values[k]} min={-12} max={12} step={0.5} unit={unit} disabled={!allowed(k)}
                onChange={n=>{choose(undefined);set(k,n)}}/>
            </div>
          })}
        </div>
      </section>
    </div>
  </section>
}
