import type {Key, Params, Preset, Values} from './contracts'
import {acousticEngine, displayNames, microphoneEq, playbackEq} from './g6-factory'
import {locale, localized, t} from './i18n'

export const hz=[31,62,125,250,500,1000,2000,4000,8000,16000] as const
export const eqKeys=hz.map(n=>`eq${n}` as const)
export const bands=[...eqKeys,'preamp'] as const
// The step applies to manual edits only. Never quantize imported or read-back gains.
export const gainStep=0.1
export function dragGain(initial:number,delta:number) {
  if(Math.abs(delta)<gainStep/2)return initial
  const scale=1/gainStep
  const n=Math.min(12,Math.max(-12,initial+delta))
  return Math.sign(n)*Math.round(Math.abs(n)*scale)/scale || 0
}
export const effects=['surround','crystalizer','bass','smartVolume','dialog'] as const
export const sbxKeys=['sbx','scout',...effects,...effects.map(k=>`${k}Level` as const),'smartVolumeMode'] as const
export const label=localized<Record<Key,string>>({
  micBand1:'Microphone · 1', micBand2:'Microphone · 2', micBand3:'Microphone · 3', micBand4:'Microphone · 4',
  micBand5:'Microphone · 5', micBand6:'Microphone · 6', micBand7:'Microphone · 7', micBand8:'Microphone · 8',
  voiceParam1:'Voice · 1', voiceParam2:'Voice · 2', voiceParam3:'Voice · 3', voiceParam4:'Voice · 4',
  voiceParam5:'Voice · 5', voiceParam6:'Voice · 6', voiceParam7:'Voice · 7', voiceParam8:'Voice · 8',
  firmware:'Firmware',output:'Output',direct:'Direct Mode',spdifDirect:'S/PDIF Direct',sbx:'SBX',scout:'Scout Mode',
  surround:'Surround',surroundLevel:'Surround level',crystalizer:'Crystalizer',crystalizerLevel:'Crystalizer level',
  bass:'Bass',bassLevel:'Bass level',smartVolume:'Smart Volume',smartVolumeLevel:'Smart Volume level',
  smartVolumeMode:'Smart Volume mode',dialog:'Dialog+',dialogLevel:'Dialog+ level',eq:'Equalizer',preamp:'Preamp',
  eq31:'31 Hz',eq62:'62 Hz',eq125:'125 Hz',eq250:'250 Hz',eq500:'500 Hz',eq1000:'1 kHz',eq2000:'2 kHz',
  eq4000:'4 kHz',eq8000:'8 kHz',eq16000:'16 kHz',micBoost:'Microphone boost',noiseReduction:'Noise reduction',
  noiseReductionLevel:'Noise reduction level',micEq:'Microphone EQ',micSmartVolume:'Microphone Smart Volume',
  echoCancellation:'Echo cancellation',decoder:'Decoder mode',filter:'DAC filter',lighting:'Logo lighting',ring:'Volume ring lighting',
  color:'Logo color',virtualization:'Headphone virtualization on Line Out',voiceMorph:'Voice Morph',
},{
  micBand1:'Микрофон · 1', micBand2:'Микрофон · 2', micBand3:'Микрофон · 3', micBand4:'Микрофон · 4',
  micBand5:'Микрофон · 5', micBand6:'Микрофон · 6', micBand7:'Микрофон · 7', micBand8:'Микрофон · 8',
  voiceParam1:'Голос · 1', voiceParam2:'Голос · 2', voiceParam3:'Голос · 3', voiceParam4:'Голос · 4',
  voiceParam5:'Голос · 5', voiceParam6:'Голос · 6', voiceParam7:'Голос · 7', voiceParam8:'Голос · 8',
  firmware:'Прошивка',output:'Выход',direct:'Direct Mode',spdifDirect:'S/PDIF Direct',sbx:'SBX',scout:'Scout Mode',
  surround:'Surround',surroundLevel:'Уровень Surround',crystalizer:'Crystalizer',crystalizerLevel:'Уровень Crystalizer',
  bass:'Bass',bassLevel:'Уровень Bass',smartVolume:'Smart Volume',smartVolumeLevel:'Уровень Smart Volume',
  smartVolumeMode:'Режим Smart Volume',dialog:'Dialog+',dialogLevel:'Уровень Dialog+',eq:'Эквалайзер',preamp:'Предусиление',
  eq31:'31 Гц',eq62:'62 Гц',eq125:'125 Гц',eq250:'250 Гц',eq500:'500 Гц',eq1000:'1 кГц',eq2000:'2 кГц',
  eq4000:'4 кГц',eq8000:'8 кГц',eq16000:'16 кГц',micBoost:'Усиление микрофона',noiseReduction:'Шумоподавление',
  noiseReductionLevel:'Уровень шумоподавления',micEq:'Эквалайзер микрофона',micSmartVolume:'Smart Volume микрофона',
  echoCancellation:'Эхоподавление',decoder:'Режим декодера',filter:'Фильтр ЦАП',lighting:'Подсветка логотипа',ring:'Подсветка кольца',
  color:'Цвет логотипа',virtualization:'Виртуализация на Line Out',voiceMorph:'Изменение голоса',
})
const formats = new Map<string,Intl.NumberFormat>()
export function fmt(n:number) {
  const key=locale()
  let formatter=formats.get(key)
  if(!formatter){
    formatter=new Intl.NumberFormat(key,{useGrouping:false,maximumFractionDigits:2})
    formats.set(key,formatter)
  }
  return formatter.format(Math.abs(n)<0.005?0:n)
}
export function db(n:number) {
  const value=fmt(n)
  return n>0 && value!=='0' ? '+'+value : value
}
export const freq=(n:number)=>n>=1000?n/1000+'k':String(n)
export const eqParams=(values:number[],preamp=0):Params=>({...Object.fromEntries(eqKeys.map((k,i)=>[k,values[i]])),preamp})
function factory(name:string, id:string, profile:Params, kind:Preset['kind']='eq'):Preset {
  return {id:'builtin-'+id,source:'factory',name,kind,headphones:profile,speakers:profile}
}
export const flat=eqParams(hz.map(()=>0))

function effectParams(row:number[]):Params {
  const params:Params={sbx:1,scout:0,smartVolumeMode:0}
  effects.forEach((key,i)=>{
    params[key]=row[i*2]
    params[`${key}Level`]=row[i*2+1]
  })
  return params
}
function outputPreset(kind:'eq'|'sbx',id:string,hp:number[],sp=hp):Preset {
  const project=kind==='eq'?eqParams:effectParams
  return {id:'builtin-creative-'+kind+'-'+id,name:displayNames[id][0],kind,source:'factory',
    headphones:project(hp),speakers:project(sp)}
}
export const creativePresets:Preset[]=[
  ...playbackEq.map(([id,hp,sp])=>outputPreset('eq',id,hp,sp)),
  ...acousticEngine.map(([id,hp,sp])=>outputPreset('sbx',id,hp,sp)),
  ...microphoneEq.map(([id,values])=>{
    const bands:Params={}
    values.forEach((gain,i)=>{if(gain!==null)bands[('micBand'+(i+1)) as keyof Params]=gain})
    return factory(id.replace('Preset','Preset '),'creative-mic-'+id,bands,'other')
  }),
]
export const isCreative=(p:Preset)=>p.source==='factory' && p.id.startsWith('builtin-creative-')
export const isMicCurve=(p:Preset)=>p.kind==='other' && p.headphones.micBand1!=null
export const presetKey=(p:Preset)=>p.source+':'+p.id

export const builtins:Preset[]=[
  factory('Динамичный','dynamic',eqParams([4,5,2,-1.5,-3,-1,2,4,2.5,1.5],-3)),
  factory('Ровный','neutral',flat),
  factory('Глубокий бас','deep',eqParams([5,4,3,1,-1,-1,0,0,1,1],-5)),
  factory('Чёткая речь','speech',eqParams([-4,-3,-1,0,1,2,3,2,0,-2],-3)),
  factory('Кинотеатр','cinema',eqParams([3,4,1,-1,-2,1,3,2,2,1],-4)),
  factory('Мягкое звучание','soft',eqParams([1,2,2,1,0,0,-1,-2,-2,-3],-2)),
  factory('Пространство','space',{sbx:1,scout:0,surround:1,surroundLevel:65,crystalizer:1,crystalizerLevel:40,bass:1,bassLevel:25,smartVolume:0,dialog:0},'sbx'),
  factory('Диалоги','dialog',{sbx:1,scout:0,surround:0,crystalizer:0,bass:0,smartVolume:1,smartVolumeMode:0,smartVolumeLevel:40,dialog:1,dialogLevel:55},'sbx'),
  ...creativePresets,
]

const commandNames=new Map(creativePresets.map(p=>[
  p.kind+':'+(isMicCurve(p)?'VoiceEq · ':'')+p.id.split('-').at(-1),p,
]))
// Preserve imported IDs for comparisons, Command assignments and history.
// Never collapse entries just because names or headphone curves happen to match.
export function creativeReference(p:Preset) {
  if(isCreative(p))return p
  if(p.source!=='factory'||!p.id.startsWith('factory:'))return
  const builtIn=commandNames.get(p.kind+':'+p.name)
  const same=(a:Params,b:Params)=>Object.keys(a).length===Object.keys(b).length &&
    Object.entries(a).every(([k,value])=>b[k as keyof Params]===value)
  if(builtIn&&same(p.headphones,builtIn.headphones)&&same(p.speakers,builtIn.speakers))return builtIn
}
export function availablePresets(imported:Preset[]) {
  const known=new Set(imported.map(creativeReference))
  return [...builtins.filter(p=>!known.has(p)),...imported]
}
// Display-only names. Keep stored data, imported labels and web preset names intact.
const builtinNames = new Map([
  ['builtin-dynamic','Dynamic'], ['builtin-neutral','Flat'],
  ['builtin-deep','Deep Bass'], ['builtin-speech','Clear Speech'],
  ['builtin-cinema','Cinema'], ['builtin-soft','Soft Sound'],
  ['builtin-space','Spatial'], ['builtin-dialog','Dialogue'],
])
export function presetName(p:Preset):string {
  const ref=creativeReference(p)
  if(ref){
    if(isMicCurve(ref))return ref.name.replace(/^Preset /,t('Preset ','Пресет '))
    return t(ref.name,displayNames[ref.id.split('-').at(-1)!]?.[1]??ref.name)
  }
  const english=p.source==='factory' ? builtinNames.get(p.id) : undefined
  return english ? t(english,p.name) : p.name
}
export function pick(values:Values,kind:Preset['kind']):Params{
  const selection=kind==='eq'?bands:kind==='sbx'?sbxKeys:['lighting','ring','color'] as const
  return Object.fromEntries(selection.filter(k=>values[k]!=null).map(k=>[k,values[k]]))
}
export function match(eq:Params, values:Values) {
  const entries=Object.entries(eq) as [keyof Params,number][]
  return entries.length>0 && entries.every(([k,v])=>values[k]!=null && Math.abs(values[k]!-v)<0.0001)
}
export function valueName(key:keyof Params, value:number|undefined){
  if(value==null)return '—'
  if(key==='output')return value===4?t('Headphones','Наушники'):t('Speakers','Колонки')
  if(key==='color')return '#'+value.toString(16).padStart(6,'0').toUpperCase()
  if(key.endsWith('Level'))return value+' %'
  if(key==='micBoost'||key.startsWith('micBand')||(bands as readonly string[]).includes(key))return db(value)+t(' dB',' дБ')
  if(key.startsWith('voiceParam'))return String(value)
  if(key==='decoder')return ['',t('Full','Полный'),t('Normal','Обычный'),t('Night','Ночной')][value]
  if(key==='filter')return t('#','№ ')+value
  if(key==='smartVolumeMode')return [t('Normal','Обычный'),t('Loud','Громкий'),t('Night','Ночной')][value]
  return value?t('On','Вкл.'):t('Off','Выкл.')
}
