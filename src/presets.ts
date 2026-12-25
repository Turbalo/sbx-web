import type {Key, Params, Preset, Values} from './contracts'

export const hz=[31,62,125,250,500,1000,2000,4000,8000,16000] as const
export const eqKeys=hz.map(n=>`eq${n}` as const)
export const bands=[...eqKeys,'preamp'] as const
export const effects=['surround','crystalizer','bass','smartVolume','dialog'] as const
export const sbxKeys=['sbx','scout',...effects,...effects.map(k=>`${k}Level` as const),'smartVolumeMode'] as const
export const label:Record<Key,string>={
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
}
export const fmt=(n:number)=>String(Number(n.toFixed(2))).replace('.',',')
export const db=(n:number)=> (n>0?'+':'')+fmt(n)
export const freq=(n:number)=>n>=1000?n/1000+'k':String(n)
export const eqParams=(values:number[],preamp=0):Params=>({...Object.fromEntries(eqKeys.map((k,i)=>[k,values[i]])),preamp})
function factory(name:string, id:string, profile:Params, kind:Preset['kind']='eq'):Preset {
  return {id:'builtin-'+id,source:'factory',name,kind,headphones:profile,speakers:profile}
}
export const flat=eqParams(hz.map(()=>0))
export const builtins:Preset[]=[
  factory('Динамичный','dynamic',eqParams([4,5,2,-1.5,-3,-1,2,4,2.5,1.5],-3)),
  factory('Ровный','neutral',flat),
  factory('Глубокий бас','deep',eqParams([5,4,3,1,-1,-1,0,0,1,1],-5)),
  factory('Чёткая речь','speech',eqParams([-4,-3,-1,0,1,2,3,2,0,-2],-3)),
  factory('Кинотеатр','cinema',eqParams([3,4,1,-1,-2,1,3,2,2,1],-4)),
  factory('Мягкое звучание','soft',eqParams([1,2,2,1,0,0,-1,-2,-2,-3],-2)),
  factory('Пространство','space',{sbx:1,scout:0,surround:1,surroundLevel:65,crystalizer:1,crystalizerLevel:40,bass:1,bassLevel:25,smartVolume:0,dialog:0},'sbx'),
  factory('Диалоги','dialog',{sbx:1,scout:0,surround:0,crystalizer:0,bass:0,smartVolume:1,smartVolumeMode:0,smartVolumeLevel:40,dialog:1,dialogLevel:55},'sbx')
]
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
  if(key==='output')return value===4?'Наушники':'Колонки'
  if(key==='color')return '#'+value.toString(16).padStart(6,'0').toUpperCase()
  if(key.endsWith('Level'))return value+' %'
  if(key==='micBoost'||key.startsWith('micBand')||(bands as readonly string[]).includes(key))return db(value)+' дБ'
  if(key.startsWith('voiceParam'))return String(value)
  if(key==='decoder')return ['','Полный','Обычный','Ночной'][value]
  if(key==='filter')return '№ '+value
  if(key==='smartVolumeMode')return ['Обычный','Громкий','Ночной'][value]
  return value?'Вкл.':'Выкл.'
}
