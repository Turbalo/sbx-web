import type { Device, Params, Snapshot, Values } from './contracts'
import { t } from './i18n'
import { label } from './presets'
import { sbxEffects, sbxSwitch } from './device/model'

type K=keyof Params
type Ui={show:(p:Params)=>void;confirmed:(undo:Params)=>void;failed:(error:unknown)=>void}
const keys=(p:Params)=>Object.keys(p) as K[]
const continuous=(k:K)=>/^(eq\d+|preamp|micBand\d|color|.+Level)$/.test(k)
const same=(k:K,a:number|undefined,b:number|undefined)=>a!=null&&b!=null&&
  (k.startsWith('voiceParam')?Math.fround(a)===Math.fround(b):Math.abs(a-b)<0.0001)
const modes=['direct','spdifDirect','output','scout'] as const

// The G6 can switch off all effects when SBX is turned off, and add Surround
// when SBX is turned back on. Preserve explicit zeroes as part of the undo.
export function restoreValues(undo:Params, initial:Values, actual:Values):Params{
  if(!keys(undo).some(sbxSwitch)||initial.sbx===actual.sbx)return undo
  const flags:Params={}
  for(const key of [...sbxEffects,'sbx'] as const){
    if(initial[key]!=null&&actual[key]!=null)flags[key]=initial[key]
  }
  return {...flags,...undo}
}

// Only user gestures enter this queue. Incoming reports, opening a library and
// changing the selected device must never be interpreted as edits.
export class LiveWriter {
  private timer?:ReturnType<typeof setTimeout>
  private generation=0
  private pending?:Params
  private inFlight=false
  private slider?:K
  private group?:number
  private undo:Params={}
  private start?:Snapshot
  private expected?:Values

  constructor(private device:Device,private snapshot:()=>Snapshot,private ui:Ui){}
  get busy(){return this.inFlight||!!this.pending}
  accepts(k:K){return !this.busy||k===this.slider}

  cancel(){
    ++this.generation
    clearTimeout(this.timer)
    this.timer=undefined
    this.pending=undefined
    this.slider=undefined
    this.inFlight=false
    this.group=undefined
    this.start=undefined
    this.expected=undefined
    this.undo={}
    this.ui.show({})
  }

  edit(p:Params,gesture:number){
    const s=this.snapshot(), fields=keys(p)
    const single=fields.length===1&&continuous(fields[0])?fields[0]:undefined
    if(!fields.length||s.status!=='ready'||(s.busy&&!this.inFlight)||
       (this.busy&&(!single||single!==this.slider)))return false
    if(fields.some(k=>!s.writable.includes(k)||s.values[k]==null))return false
    if(!this.busy){
      if(fields.every(k=>same(k,p[k],s.values[k])))return true
      this.start=s
      this.expected=s.values
      this.slider=single
      if(this.group!==gesture){
        this.group=gesture
        this.undo=Object.fromEntries(fields.map(k=>[k,s.values[k]]))
      }
    }
    this.pending={...p}
    this.ui.show({...p})
    this.schedule()
    return true
  }

  private schedule(){
    if(this.inFlight||this.timer!==undefined)return
    const epoch=this.generation
    this.timer=setTimeout(()=>{
      this.timer=undefined
      if(epoch===this.generation)void this.flush(epoch)
    },this.slider?60:0)
  }

  private async flush(epoch:number){
    const p=this.pending, start=this.start, expected=this.expected, s=this.snapshot()
    if(!p||!start||!expected)return
    this.pending=undefined
    this.inFlight=true
    try{
      const fields=keys(p)
      if(s.demo!==start.demo||s.status!=='ready'||s.busy||
         modes.some(k=>s.values[k]!==start.values[k])||
         fields.some(k=>!s.writable.includes(k)||s.values[k]!==expected[k])){
        throw Error(t('The settings changed before the write. Check the current values.', 'Состояние изменилось до записи. Проверьте текущие настройки.'))
      }
      if(!fields.every(k=>same(k,s.values[k],p[k])))await this.device.apply(p)
      if(epoch!==this.generation)return
      const now=this.snapshot()
      if(now.status!=='ready'||now.demo!==start.demo)throw Error(t('Lost connection to the device.', 'Связь с устройством потеряна.'))
      const missing=fields.filter(k=>!same(k,now.values[k],p[k]))
      if(missing.length)throw Error(t('The device returned different values for ', 'Не совпало при чтении — ')+missing.map(k=>label[k]).join(', '))
      this.expected=now.values
      this.inFlight=false
      if(this.pending){
        this.schedule()
      }else{
        this.ui.show({})
        this.ui.confirmed(restoreValues({...this.undo},start.values,now.values))
      }
    }catch(e){
      if(epoch!==this.generation)return
      this.cancel()
      this.ui.failed(e)
    }
  }
}
