import {Minus,Plus} from 'lucide-react'
import {db,dragGain,gainStep} from './presets'
import {t} from './i18n'
import {IconButton} from './components'

// Short fader tracks can have fewer pixels than there are steps. Keep every
// tenth reachable with a mouse or by touch, including at the two endpoints.
export function FineGain({name,value,disabled,change}:{
  name:string,value?:number,disabled:boolean,change:(n:number)=>void
}){
  function nudge(direction:number){
    if(!disabled&&value!=null)change(dragGain(value,direction*gainStep))
  }
  return <div className="fine-gain" role="group" aria-label={name}>
    <IconButton title={t('Decrease {0} by 0.1 dB','Убавить {0} на 0,1 дБ',name)}
      disabled={disabled||value==null||value<=-12} onClick={()=>nudge(-1)}><Minus/></IconButton>
    <span>{value==null?'—':db(value)+t(' dB',' дБ')}</span>
    <IconButton title={t('Increase {0} by 0.1 dB','Прибавить {0} на 0,1 дБ',name)}
      disabled={disabled||value==null||value>=12} onClick={()=>nudge(1)}><Plus/></IconButton>
  </div>
}
