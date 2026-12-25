import {type ReactNode} from 'react'
import { AudioLines, Cable, Check, ChevronRight, Download, Headphones, Info, Mic, MonitorSpeaker, MousePointerClick, Palette, Radio, Volume2, SlidersHorizontal, Power, Speaker } from 'lucide-react'
import { Slider, Switch, Select } from './components'
import { EffectGlyph, hasEffectGlyph, type EffectGlyphName } from './EffectGlyph'
import {label,effects,match} from './presets'
import {voices} from './codec/voices'
import type {Params, Values, Preset, Snapshot} from './contracts'
import {keys} from './contracts'
import type {Preferences} from './preferences'
import {valueName} from './presets'

export type Page='eq'|'sbx'|'scout'|'play'|'mic'|'decoder'|'light'|'library'|'device'
export const names:Record<Page,string>={eq:'Эквалайзер',sbx:'SBX',scout:'Scout Mode',play:'Воспроизведение',mic:'Микрофон',decoder:'Декодер',light:'Подсветка',library:'Пресеты',device:'Устройство'}
type K=keyof Params
export function Group({title,icon,children}:{title:string,icon?:ReactNode,children:ReactNode}){
  return <section className="card group"><h3>{icon}{title}</h3>{children}</section>
}
export function Row({title,help,glyph,children}:{title:string,help?:string,glyph?:EffectGlyphName,children:ReactNode}){
  const copy=<><strong>{title}</strong>{help&&<p>{help}</p>}</>
  return <div className="row">
    {glyph?<div className="row-title with-glyph"><EffectGlyph name={glyph}/><div>{copy}</div></div>
      :<div className="row-title">{copy}</div>}
    {children}
  </div>
}
export const icons={headphones:<Headphones/>,speakers:<Speaker/>}
const descriptions={
  surround:'Ширина звуковой сцены',crystalizer:'Детали и атака звука',bass:'Глубина низких частот',
  smartVolume:'Выравнивание громкости',dialog:'Разборчивость речи'
}
const filters:[number,string][]=[[1,'Быстрый · мин. фаза'],[2,'Медленный · мин. фаза'],[3,'NOS (только чтение)'],[4,'Быстрый · лин. фаза'],[5,'Медленный · лин. фаза']]
const decoders:[number,string][]=[[1,'Полный'],[2,'Обычный'],[3,'Ночной']]
const hue=(n:number)=>'#'+n.toString(16).padStart(6,'0')
function Diagnostics({state}:{state:Snapshot}){
  const missing=keys.filter(k=>state.values[k]===undefined)
  const ready=state.status==='ready'&&!state.busy
  function download(){
    const data={format:'sbx-g6-snapshot',version:1,demo:state.demo,values:state.values,missing}
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
    const a=document.createElement('a')
    a.href=url
    a.download='SBX-'+(state.demo?'demo':'G6')+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  return <Group title="Прочитанные параметры" icon={<SlidersHorizontal/>}>
    <Row title={String(keys.length-missing.length)+' из '+keys.length+(state.demo?' · Деморежим':' · G6')}
      help="Снимок содержит только прочитанные значения. Черновик, личные данные и библиотека пресетов в него не входят.">
      <button className="btn" onClick={download} disabled={!ready}><Download/>Снимок JSON</button>
    </Row>
    <details className="readings"><summary>Показать параметры</summary>
      {keys.map(k=><Row title={label[k]} key={k}><span className="mono">{k==='firmware'?state.values.firmware??'—':valueName(k,state.values[k])}</span></Row>)}
    </details>
  </Group>
}
export function OutSelect({value,disabled,onChange}:{value?:number,disabled:boolean,onChange:(n:number)=>void}){
  return <div className="seg output" aria-label="Физический выход">
    {([4,2] as const).map(v=><button key={v} disabled={disabled} aria-pressed={value===v} onClick={()=>onChange(v)}
      aria-label={v===4?'Наушники':'Колонки'}>{v===4?<Headphones/>:<Speaker/>}<span>{v===4?'Наушники':'Колонки'}</span></button>)}
  </div>
}
interface Props {
  events:string[]
  options:Preferences; configure:(key:keyof Preferences,value:boolean)=>void;locked:boolean
  values:Values; state:Snapshot; page:Page; presets:Preset[]
  micTab:number; tab:(next:number)=>void
  allowed:(k:K)=>boolean;set:(k:K,n:number)=>void
  patch:(p:Params)=>void
  connect:(demo:boolean)=>void; disconnect:()=>void
  refresh:()=>void
}
export function Panels({values:v,state,page,presets,micTab,tab,allowed,set,patch,connect,disconnect,refresh,options,configure,locked,events}:Props){
  const option=(key:keyof Preferences,title:string,help:string)=><Row title={title} help={help}>
    <Switch name={title} disabled={locked} value={Number(options[key])} onChange={n=>configure(key,!!n)}/>
  </Row>
  const toggle=(k:K)=><Switch name={label[k]} value={v[k]} disabled={!allowed(k)} onChange={n=>set(k,n)}/>
  const line=(k:K,help?:string)=><Row title={label[k]} glyph={k==='micSmartVolume'?'smartVolume':hasEffectGlyph(k)?k:undefined}
    help={v[k]==null?'Значение не получено от G6':help}>{toggle(k)}</Row>
  const select=(k:K,options:[number,string][])=><Select name={label[k]} options={options} value={v[k]} disabled={!allowed(k)} onChange={n=>set(k,n)}/>
  const slider=(k:K,extra=false)=><Slider name={label[k]} disabled={!allowed(k)||extra} value={v[k]} onChange={n=>set(k,n)}/>
  const color=hue(v.color??0)
  const micPresets=(mode:'micBand'|'voiceParam')=>{
    const first=(mode+'1') as K
    const all = mode==='voiceParam'
      ? voices.map(p=>({id:p.name,name:p.name,headphones:p.params}))
      : presets.filter(p=>p.kind==='other'&&p.headphones[first]!=null)
    const current=all.find(p=>match(p.headphones,v))
    if(!all.length)return <p className="note">Импортируйте PresetConfig.json из папки G6 в разделе «Пресеты».</p>
    return <div className="select"><select aria-label={mode==='micBand'?'Пресет микрофона':'Пресет голоса'} value={current?.id??''}
      disabled={!allowed(first)} onChange={e=>{const p=all.find(p=>p.id===e.target.value);if(p)patch(p.headphones)}}>
      <option disabled value="">Выберите пресет</option>
      {all.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><ChevronRight style={{transform:'rotate(90deg)'}}/></div>
  }
  if(page==='sbx')return <section className="effects">
    {effects.map(k=>{
      const level=`${k}Level` as const
      return <div key={k} className={'card effect '+(v[k]?'on':'')}>
        <Row title={label[k]} glyph={k} help={descriptions[k]}>{toggle(k)}</Row>
        {slider(level,!v[k])}
        {k==='smartVolume'&&select('smartVolumeMode',[[0,'Обычный'],[1,'Громкий'],[2,'Ночной']])}
      </div>
    })}
  </section>
  if(page==='scout')return <Group title="Звуковые ориентиры" icon={<Radio/>}>
    {line('scout','Подчёркивает тихие детали в игре, например шаги. В этом режиме эффекты SBX и эквалайзер временно недоступны.')}
      <Row title="Кнопка Scout на корпусе" help="Короткое нажатие переключает Scout Mode. Если индикатор не обновился, нажмите «Прочитать настройки»."><MousePointerClick/></Row>
    <Row title="Глобальное сочетание клавиш" help="Для управления за пределами вкладки понадобится дополнение для ОС."><span className="tag">Модуль ОС</span></Row>
  </Group>
  if(page==='play')return <>
    <Group title="Аналоговый выход" icon={<Headphones/>}>
      <Row title="Устройство вывода" help="Перед сменой выхода остановите воспроизведение и уменьшите громкость.">
        <OutSelect value={v.output} disabled={!allowed('output')} onChange={n=>set('output',n)}/></Row>
      {line('direct','Прямой тракт без звуковых эффектов. При переключении G6 может заново подключиться к USB.')}
      {state.values.direct===1&&<Row title="Источник тактирования ОС" help="Direct включён. Системный источник тактирования не проверен."><span className="tag">Модуль ОС</span></Row>}
      <Row title="Фильтр ЦАП" help="Доступен в Direct Mode">{select('filter',filters)}</Row>
      {line('virtualization','Виртуализация наушников для линейного выхода')}
    </Group>
    <Group title="Оптический выход" icon={<Cable/>}>{line('spdifDirect','Для линейного выхода в режиме колонок. Изменяйте отдельно от остальных параметров.')}</Group>
    <p className="note"><Info/>Частота, громкость системы и маршрутизация настраиваются в ОС. Для виртуального 7.1 ещё нужна проверка многоканального сигнала.</p>
  </>
  if(page==='mic')return <>
    <div className="seg"><button aria-pressed={!micTab} onClick={()=>tab(0)}>Обработка</button><button aria-pressed={!!micTab} onClick={()=>tab(1)}>Голос и EQ</button></div>
    {!micTab?<Group title="Запись" icon={<Mic/>}>
      <Row title="Усиление микрофона" glyph="micBoost" help="Прибавляет усиление к входному сигналу">{select('micBoost',[0,10,20,30].map(n=>[n,'+'+n+' дБ']))}</Row>
      {line('noiseReduction','Подавление фоновых шумов')}
      <Row title="Интенсивность" glyph="noiseReductionLevel">{slider('noiseReductionLevel',!v.noiseReduction)}</Row>
      {line('micSmartVolume','Автоматическая регулировка громкости голоса')}
      {line('echoCancellation','Снижает эхо при использовании колонок')}
    </Group>:<>
      <Group title="Эквалайзер микрофона" icon={<SlidersHorizontal/>}>
        {line('micEq')}<Row title="Кривая">{micPresets('micBand')}</Row>
        {Array.from({length:8},(_,i)=>{
          const k=('micBand'+(i+1)) as K
          return <Row title={'Полоса '+(i+1)} key={k}><Slider name={'Полоса '+(i+1)} value={v[k]} min={-12} max={12} step={0.5} unit="дБ" disabled={!allowed(k)} onChange={n=>set(k,n)}/></Row>})}
      </Group>
      <Group title="Voice Morph" icon={<AudioLines/>}>{line('voiceMorph')}<Row title="Голос">{micPresets('voiceParam')}</Row></Group>
    </>}
    <p className="note"><Info/>Источник записи, мониторинг и системный микшер управляются в настройках звука ОС.</p>
  </>
  if(page==='decoder')return <Group title="Dolby Digital" icon={<MonitorSpeaker/>}>
    <Row title="Динамический диапазон" help="Настройка декодера G6 для сигнала Dolby Digital на оптическом входе.">{select('decoder',decoders)}</Row>
    {decoders.map(([n,t],i)=><Row title={t} key={n} help={['Весь динамический диапазон оригинала.','Умеренная разница между громкими и тихими звуками.','Сниженная разница уровней для ночного прослушивания.'][i]}><button className="small-btn" disabled={!allowed('decoder')} onClick={()=>set('decoder',n)}>{v.decoder===n?<><Check/>Выбрано</>:'Выбрать'}</button></Row>)}
  </Group>
  if(page==='light')return <Group title="Подсветка G6" icon={<Palette/>}>
    {line('lighting','Логотип X на верхней панели')}
    {line('ring','Кольцо регулятора громкости')}
    <Row title="Постоянный цвет" help="Установка цвета переключит логотип в статичный режим. Анимации из Command сохраняются в библиотеке.">
      <label className="color-picker"><input type="color" aria-label="Цвет" disabled={!allowed('color')} value={color} onChange={e=>set('color',parseInt(e.target.value.slice(1),16))}/>{v.color==null?'—':color.toUpperCase()}</label>
    </Row>
    <div className="palette">{[0xff4318,0xff8400,0xffd500,0x60e781,0x23e5e5,0x319bff,0x7c5fff,0xee4f9c,0xffffff].map(n=><button key={n} aria-label={hue(n)} disabled={!allowed('color')} aria-pressed={n===v.color} onClick={()=>set('color',n)} style={{background:hue(n)}}/>)}</div>
  </Group>
  return <>
    <Group title="Управление панелью" icon={<SlidersHorizontal/>}>
      {option('live','Мгновенная запись','При перемещении ползунков, переключении режимов и выборе пресета настройки сразу применяются. Выключите для ручной записи с предварительным просмотром.')}
      {option('autoConnect','Автоподключение','Находить ранее разрешённую G6 при открытии страницы и подключении USB. При первом подключении выберите карту в браузере.')}
      {option('reconnectDirect','Переподключение после Direct','Если G6 исчезнет при смене Direct, дождаться её возвращения и повторно прочитать параметры. Система может выбрать другой выход, например HDMI.')}
    </Group>
    <Group title="Sound BlasterX G6" icon={<Volume2/>}>
      <Row title="Подключение" help={state.demo?'Демонстрация. Команды не передаются на карту.':state.status==='ready'?'Связь через WebHID':'Нет активного подключения'}>
        {state.status==='ready'&&!state.demo?<button className="btn" onClick={disconnect} disabled={state.busy}><Power/>Отключить</button>:
          <button className="btn primary" onClick={()=>connect(false)} disabled={state.busy}><Cable/>Подключить G6</button>}</Row>
      <Row title="Прошивка"><span className="mono">{state.demo?'—':v.firmware??'Нет ответа'}</span></Row>
      <Row title="Управляющий интерфейс"><span className="mono">041E:3256 · FF00:0001</span></Row>
      <Row title="Настройки G6" help="Открытие панели и повторное чтение не меняют звук."><button className="btn" onClick={refresh} disabled={state.status!=='ready'||state.busy}>Перечитать</button></Row>
      {!state.demo&&<Row title="Демонстрация" help="Отключает карту от панели. Можно пробовать настройки без записи на устройство."><button className="btn" disabled={state.busy} onClick={()=>connect(true)}>Включить</button></Row>}
    </Group>
    {state.status==='ready'&&<Diagnostics state={state}/>}
    {events.length>0&&<Group title="Журнал соединения" icon={<Cable/>}>
      <p className="sync-note">Последние события этой вкладки. Маршрут звука выбирает операционная система.</p>
      <ol className="event-list">{events.map((event,i)=><li key={i}>{event}</li>)}</ol>
    </Group>}
    <Group title="Как подключить" icon={<Info/>}>
      <ol className="tips">
        <li>Подключите G6 по USB и откройте эту страницу через HTTPS или localhost в настольном браузере с WebHID.</li>
        <li>Нажмите «Подключить G6» и выберите Sound BlasterX G6. При конфликте закройте другие панели управления картой.</li>
        <li>В Ubuntu проверьте доступ к hidraw для интерфейса 04. Для проверки используйте Chrome из .deb. Не запускайте браузер с правами root.</li>
      </ol>
    </Group>
  </>
}
