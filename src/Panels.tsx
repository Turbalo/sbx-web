import {type ReactNode} from 'react'
import { AudioLines, Cable, Check, ChevronRight, Download, Headphones, Info, Mic, MonitorSpeaker, MousePointerClick, Palette, Radio, Volume2, SlidersHorizontal, Power, Speaker } from 'lucide-react'
import { Slider, Switch, Select } from './components'
import { MicEq } from './MicEq'
import { ChannelLayout } from './ChannelLayout'
import type { Library } from './library'
import { EffectGlyph, hasEffectGlyph, type EffectGlyphName } from './EffectGlyph'
import {label,effects,match} from './presets'
import {voices} from './codec/voices'
import type {Params, Values, Preset, Snapshot} from './contracts'
import {keys} from './contracts'
import type {Preferences} from './preferences'
import {valueName} from './presets'
import {localized,t} from './i18n'

export type Page='eq'|'sbx'|'scout'|'play'|'mic'|'decoder'|'light'|'library'|'device'
export const names:Record<Page,string>=localized(
  {eq:'Equalizer',sbx:'SBX',scout:'Scout Mode',play:'Playback',mic:'Microphone',decoder:'Decoder',light:'Lighting',library:'Presets',device:'Device'},
  {eq:'Эквалайзер',sbx:'SBX',scout:'Scout Mode',play:'Воспроизведение',mic:'Микрофон',decoder:'Декодер',light:'Подсветка',library:'Пресеты',device:'Устройство'}
)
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
// The original English voice name remains the stable selector value and lookup key.
const voiceNamesRu:Record<string,string>={
  Neutral:'Нейтральный голос',Male:'Мужской голос',Female:'Женский голос',
  Kid:'Детский голос',Elderly:'Пожилой голос','Deep Voice':'Низкий голос',
  'From Up North':'Гость с Севера',Unstable:'Дрожащий голос',Emo:'Эмо',
  Elf:'Эльф',Dwarf:'Гном',Demon:'Демон',Infiltrator:'Лазутчик',Brute:'Громила',
  Orc:'Орк',Marine:'Морпех',Chipmunk:'Бурундук',Robot:'Робот'
}
const descriptions=localized({
  surround:'Soundstage width',crystalizer:'Detail and attack',bass:'Low-end depth',
  smartVolume:'Volume leveling',dialog:'Speech clarity'
},{
  surround:'Ширина звуковой сцены',crystalizer:'Детали и атака звука',bass:'Глубина низких частот',
  smartVolume:'Выравнивание громкости',dialog:'Разборчивость речи'
})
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
  return <Group title={t('Settings read','Прочитанные параметры')} icon={<SlidersHorizontal/>}>
    <Row title={String(keys.length-missing.length)+t(' of ',' из ')+keys.length+(state.demo?t(' · Demo',' · Деморежим'):' · G6')}
      help={t('The snapshot includes only the values read. It excludes pending changes, personal data and your preset library.','Снимок содержит только прочитанные значения. Черновик, личные данные и библиотека пресетов в него не входят.')}>
      <button className="btn" onClick={download} disabled={!ready}><Download/>{t('JSON snapshot','Снимок JSON')}</button>
    </Row>
    <details className="readings"><summary>{t('Show settings','Показать параметры')}</summary>
      {keys.map(k=><Row title={label[k]} key={k}><span className="mono">{k==='firmware'?state.values.firmware??'—':valueName(k,state.values[k])}</span></Row>)}
    </details>
  </Group>
}
export function OutSelect({value,disabled,onChange}:{value?:number,disabled:boolean,onChange:(n:number)=>void}){
  return <div className="seg output" aria-label={t('Physical output','Физический выход')}>
    {([4,2] as const).map(v=>{
      const title=v===4?t('Headphones','Наушники'):t('Speakers','Колонки')
      return <button key={v} disabled={disabled} aria-pressed={value===v} onClick={()=>onChange(v)}
        aria-label={title}>{v===4?<Headphones/>:<Speaker/>}<span>{title}</span></button>
    })}
  </div>
}
interface Props {
  events:string[]
  settings:Library['settings']
  options:Preferences; configure:(key:keyof Preferences,value:boolean)=>void;locked:boolean
  values:Values; state:Snapshot; page:Page; presets:Preset[]
  micTab:number; tab:(next:number)=>void
  allowed:(k:K)=>boolean;set:(k:K,n:number)=>void
  patch:(p:Params)=>void
  connect:(demo:boolean)=>void; disconnect:()=>void
  refresh:()=>void
}
export function Panels({values:v,state,page,presets,settings,micTab,tab,allowed,set,patch,connect,disconnect,refresh,options,configure,locked,events}:Props){
  const option=(key:keyof Preferences,title:string,help:string)=><Row title={title} help={help}>
    <Switch name={title} disabled={locked} value={Number(options[key])} onChange={n=>configure(key,!!n)}/>
  </Row>
  const toggle=(k:K)=><Switch name={label[k]} value={v[k]} disabled={!allowed(k)} onChange={n=>set(k,n)}/>
  const line=(k:K,help?:string)=><Row title={label[k]} glyph={k==='micSmartVolume'?'smartVolume':hasEffectGlyph(k)?k:undefined}
    help={v[k]==null?t('No value received from G6','Значение не получено от G6'):help}>{toggle(k)}</Row>
  const select=(k:K,options:[number,string][])=><Select name={label[k]} options={options} value={v[k]} disabled={!allowed(k)}
    disabledValue={k==='filter'?3:undefined} onChange={n=>set(k,n)}/>
  const slider=(k:K,extra=false)=><Slider name={label[k]} disabled={!allowed(k)||extra} value={v[k]} onChange={n=>set(k,n)}/>
  const color=hue(v.color??0)
  const voicePresets=()=>{
    const current=voices.find(p=>match(p.params,v))
    return <div className="select"><select aria-label={t('Voice preset','Пресет голоса')} value={current?.name??''}
      disabled={!allowed('voiceParam1')} onChange={e=>{const p=voices.find(p=>p.name===e.target.value);if(p)patch(p.params)}}>
      <option disabled value="">{t('Choose a preset','Выберите пресет')}</option>
      {voices.map(p=><option key={p.name} value={p.name}>{t(p.name,voiceNamesRu[p.name]??p.name)}</option>)}</select><ChevronRight style={{transform:'rotate(90deg)'}}/></div>
  }
  if(page==='sbx')return <section className="effects">
    {effects.map(k=>{
      const level=`${k}Level` as const
      return <div key={k} className={'card effect '+(v[k]?'on':'')}>
        <Row title={label[k]} glyph={k} help={descriptions[k]}>{toggle(k)}</Row>
        {slider(level,!v[k])}
        {k==='smartVolume'&&select('smartVolumeMode',[[0,t('Normal','Обычный')],[1,t('Loud','Громкий')],[2,t('Night','Ночной')]])}
      </div>
    })}
  </section>
  if(page==='scout')return <Group title={t('Audio cues','Звуковые ориентиры')} icon={<Radio/>}>
    {line('scout',t('Emphasizes quiet details in games, such as footsteps. SBX effects and the equalizer are unavailable while Scout Mode is on.','Подчёркивает тихие детали в игре, например шаги. В этом режиме эффекты SBX и эквалайзер временно недоступны.'))}
    <Row title={t('Scout button on the G6','Кнопка Scout на корпусе')}
      help={t('Press briefly to toggle Scout Mode. If the indicator stays the same, click “Read settings”.','Короткое нажатие переключает Scout Mode. Если индикатор не обновился, нажмите «Прочитать настройки».')}><MousePointerClick/></Row>
    <Row title={t('Global keyboard shortcut','Глобальное сочетание клавиш')}
      help={t('A system add-on is required to use shortcuts outside this tab.','Для управления за пределами вкладки понадобится дополнение для ОС.')}><span className="tag">{t('OS add-on','Модуль ОС')}</span></Row>
  </Group>
  if(page==='play')return <>
    <Group title={t('Analog output','Аналоговый выход')} icon={<Headphones/>}>
      <Row title={t('Output device','Устройство вывода')} help={t('Stop playback and turn down the volume before switching outputs.','Перед сменой выхода остановите воспроизведение и уменьшите громкость.')}>
        <OutSelect value={v.output} disabled={!allowed('output')} onChange={n=>set('output',n)}/></Row>
      {line('direct',t('Bypasses sound effects. The G6 may reconnect over USB when you switch modes.','Прямой тракт без звуковых эффектов. При переключении G6 может заново подключиться к USB.'))}
      {state.values.direct===1&&<Row title={t('System clock source','Источник тактирования ОС')}
        help={t('Direct Mode is on. The system clock source has not been verified.','Direct включён. Системный источник тактирования не проверен.')}><span className="tag">{t('OS add-on','Модуль ОС')}</span></Row>}
      <Row title={label.filter} help={t('Available in Direct Mode','Доступен в Direct Mode')}>{select('filter',[
        [1,t('Fast · minimum phase','Быстрый · мин. фаза')],[2,t('Slow · minimum phase','Медленный · мин. фаза')],
        [3,t('NOS (read-only)','NOS (только чтение)')],
        [4,t('Fast · linear phase','Быстрый · лин. фаза')],[5,t('Slow · linear phase','Медленный · лин. фаза')]
      ])}</Row>
      {line('virtualization',t('Headphone virtualization for line out','Виртуализация наушников для линейного выхода'))}
    </Group>
    <ChannelLayout key={[state.status,state.demo,state.values.output,state.values.direct].join('-')} settings={settings} values={state.values}/>
    <Group title={t('Optical output','Оптический выход')} icon={<Cable/>}>{line('spdifDirect',t('For line out in speaker mode. Change this setting separately from other settings.','Для линейного выхода в режиме колонок. Изменяйте отдельно от остальных параметров.'))}</Group>
    <p className="note"><Info/>{t('Set the sample rate, system volume and audio routing in your OS.','Частота, громкость системы и маршрутизация настраиваются в ОС.')}</p>
  </>
  if(page==='mic')return <>
    <div className="seg"><button aria-pressed={!micTab} onClick={()=>tab(0)}>{t('Processing','Обработка')}</button><button aria-pressed={!!micTab} onClick={()=>tab(1)}>{t('Voice & EQ','Голос и EQ')}</button></div>
    {!micTab?<Group title={t('Recording','Запись')} icon={<Mic/>}>
      <Row title={label.micBoost} glyph="micBoost" help={t('Boosts the input signal','Прибавляет усиление к входному сигналу')}>{select('micBoost',[0,10,20,30].map(n=>[n,'+'+n+t(' dB',' дБ')]))}</Row>
      {line('noiseReduction',t('Reduces background noise','Подавление фоновых шумов'))}
      <Row title={t('Intensity','Интенсивность')} glyph="noiseReductionLevel">{slider('noiseReductionLevel',!v.noiseReduction)}</Row>
      {line('micSmartVolume',t('Automatically adjusts voice volume','Автоматическая регулировка громкости голоса'))}
      {line('echoCancellation',t('Reduces echo when using speakers','Снижает эхо при использовании колонок'))}
    </Group>:<>
      <MicEq values={v} presets={presets} allowed={allowed} set={set} patch={patch}/>
      <Group title="Voice Morph" icon={<AudioLines/>}>{line('voiceMorph')}<Row title={t('Voice','Голос')}>{voicePresets()}</Row></Group>
    </>}
    <p className="note"><Info/>{t('Manage the recording source, monitoring and system mixer in your OS sound settings.','Источник записи, мониторинг и системный микшер управляются в настройках звука ОС.')}</p>
  </>
  if(page==='decoder'){
    const decoders:[number,string][]=[[1,t('Full','Полный')],[2,t('Normal','Обычный')],[3,t('Night','Ночной')]]
    const details=[
      t('Preserves the full dynamic range of the original audio.','Весь динамический диапазон оригинала.'),
      t('Keeps a moderate difference between loud and quiet sounds.','Умеренная разница между громкими и тихими звуками.'),
      t('Narrows the volume range for nighttime listening.','Сниженная разница уровней для ночного прослушивания.')
    ]
    return <Group title="Dolby Digital" icon={<MonitorSpeaker/>}>
      <Row title={t('Dynamic range','Динамический диапазон')} help={t('Adjust the G6 decoder for Dolby Digital audio on the optical input.','Настройка декодера G6 для сигнала Dolby Digital на оптическом входе.')}>{select('decoder',decoders)}</Row>
      {decoders.map(([n,title],i)=><Row title={title} key={n} help={details[i]}>
        <button className="small-btn" disabled={!allowed('decoder')} onClick={()=>set('decoder',n)}>{v.decoder===n?<><Check/>{t('Selected','Выбрано')}</>:t('Select','Выбрать')}</button>
      </Row>)}
    </Group>
  }
  if(page==='light')return <Group title={t('G6 lighting','Подсветка G6')} icon={<Palette/>}>
    {line('lighting',t('X logo on the top panel','Логотип X на верхней панели'))}
    {line('ring',t('Ring around the volume knob','Кольцо регулятора громкости'))}
    <Row title={t('Static color','Постоянный цвет')} help={t('Choosing a color switches the logo to static lighting. Animations from Command stay in your library.','Установка цвета переключит логотип в статичный режим. Анимации из Command сохраняются в библиотеке.')}>
      <label className="color-picker"><input type="color" aria-label={t('Color','Цвет')} disabled={!allowed('color')} value={color} onChange={e=>set('color',parseInt(e.target.value.slice(1),16))}/>{v.color==null?'—':color.toUpperCase()}</label>
    </Row>
    <div className="palette">{[0xff4318,0xff8400,0xffd500,0x60e781,0x23e5e5,0x319bff,0x7c5fff,0xee4f9c,0xffffff].map(n=><button key={n} aria-label={hue(n)} disabled={!allowed('color')} aria-pressed={n===v.color} onClick={()=>set('color',n)} style={{background:hue(n)}}/>)}</div>
  </Group>
  return <>
    <Group title={t('Panel settings','Управление панелью')} icon={<SlidersHorizontal/>}>
      {option('live',t('Apply instantly','Мгновенная запись'),t('Apply changes as you move sliders, switch modes or choose a preset. Turn this off to review changes before applying them manually.','При перемещении ползунков, переключении режимов и выборе пресета настройки сразу применяются. Выключите для ручной записи с предварительным просмотром.'))}
      {option('autoConnect',t('Auto-connect','Автоподключение'),t('Look for an authorized G6 when the page opens or the device connects over USB. Select the G6 in your browser the first time you connect.','Находить ранее разрешённую G6 при открытии страницы и подключении USB. При первом подключении выберите карту в браузере.'))}
      {option('reconnectDirect',t('Reconnect after Direct Mode','Переподключение после Direct'),t('If the G6 disconnects when you toggle Direct Mode, wait for it to reconnect and read its settings again. Your system may switch to another output, such as HDMI.','Если G6 исчезнет при смене Direct, дождаться её возвращения и повторно прочитать параметры. Система может выбрать другой выход, например HDMI.'))}
    </Group>
    <Group title="Sound BlasterX G6" icon={<Volume2/>}>
      <Row title={t('Connection','Подключение')} help={state.demo?t('Demo mode. No commands are sent to the device.','Демонстрация. Команды не передаются на карту.'):state.status==='ready'?t('Connected via WebHID','Связь через WebHID'):t('No active connection','Нет активного подключения')}>
        {state.status==='ready'&&!state.demo?<button className="btn" onClick={disconnect} disabled={state.busy}><Power/>{t('Disconnect','Отключить')}</button>:
          <button className="btn primary" onClick={()=>connect(false)} disabled={state.busy}><Cable/>{t('Connect G6','Подключить G6')}</button>}</Row>
      <Row title={label.firmware}><span className="mono">{state.demo?'—':v.firmware??t('No response','Нет ответа')}</span></Row>
      <Row title={t('Control interface','Управляющий интерфейс')}><span className="mono">041E:3256 · FF00:0001</span></Row>
      <Row title={t('Public website','Сайт приложения')}>
        <a className="link-btn" href="https://sbx-web.pages.dev/" target="_blank" rel="noopener noreferrer">https://sbx-web.pages.dev/ ↗</a>
      </Row>
      <Row title={t('G6 settings','Настройки G6')} help={t('Opening the panel or reading settings leaves the sound unchanged.','Открытие панели и повторное чтение не меняют звук.')}><button className="btn" onClick={refresh} disabled={state.status!=='ready'||state.busy}>{t('Refresh','Перечитать')}</button></Row>
      {!state.demo&&<Row title={t('Demo mode','Демонстрация')} help={t('Disconnect the G6 from this panel and try settings without writing to the device.','Отключает карту от панели. Можно пробовать настройки без записи на устройство.')}><button className="btn" disabled={state.busy} onClick={()=>connect(true)}>{t('Enable','Включить')}</button></Row>}
    </Group>
    {state.status==='ready'&&<Diagnostics state={state}/>}
    {events.length>0&&<Group title={t('Connection log','Журнал соединения')} icon={<Cable/>}>
      <p className="sync-note">{t('Recent events in this tab. Your operating system controls audio routing.','Последние события этой вкладки. Маршрут звука выбирает операционная система.')}</p>
      <ol className="event-list">{events.map((event,i)=><li key={i}>{event}</li>)}</ol>
    </Group>}
    <Group title={t('How to connect','Как подключить')} icon={<Info/>}>
      <ol className="tips">
        <li>{t('Connect the G6 over USB. Open this page via HTTPS or localhost in a desktop browser that supports WebHID.','Подключите G6 по USB и откройте эту страницу через HTTPS или localhost в настольном браузере с WebHID.')}</li>
        <li>{t('Click “Connect G6” and select Sound BlasterX G6. If another app is using the device, close its control panel.','Нажмите «Подключить G6» и выберите Sound BlasterX G6. При конфликте закройте другие панели управления картой.')}</li>
        <li>{t('On Ubuntu, check hidraw access for interface 04. Test using Chrome installed from the .deb package. Never run the browser as root.','В Ubuntu проверьте доступ к hidraw для интерфейса 04. Для проверки используйте Chrome из .deb. Не запускайте браузер с правами root.')}</li>
      </ol>
    </Group>
  </>
}
