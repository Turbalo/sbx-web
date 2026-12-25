import { useState,useEffect,useRef,useMemo,type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines, SlidersVertical, Radar, Headphones, Mic, Radio, SunMedium, LibraryBig, Settings2,
  Menu, X, Unplug, Cable, Check, RotateCcw, ChevronDown, ChevronLeft, ChevronRight, Save, RefreshCw, Globe,
  CircleAlert, Info, Waves, Undo2, Search, HardDrive, Plug, ArrowRight, LoaderCircle, Zap, Hand,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './app.css'
import './controls.css'
import './live.css'
import type { Device, Params, Snapshot, Preset, Values } from './contracts'
import {loadCodec} from './codec'
import { voiceKeys } from './codec/voices'
import {createDevice} from './device'
import {emptyLibrary, openLibrary, addPreset, listPresets, importFiles, selectedId,type Library} from './library'
import {language,languages,locale,t,setLanguage,updateDocumentLanguage,type Language} from './i18n'
import {presetName,presetKey,availablePresets,flat,match,pick,label,valueName} from './presets'
import {Dialog,IconButton,Switch} from './components'
import {Panels,OutSelect,names,type Page} from './Panels'
import {Equalizer} from './Equalizer'
import {LibraryView, origin} from './LibraryView'
import {preferences, savePreferences, paused, pauseConnection, type Preferences} from './preferences'
import {LiveWriter,restoreValues} from './live'

const nav:[Page,ReactNode][]=[
  ['eq',<SlidersVertical/>],['sbx',<AudioLines/>],['scout',<Radar/>],['play',<Headphones/>],
  ['mic',<Mic/>],['decoder',<Radio/>],['light',<SunMedium/>],['library',<LibraryBig/>],['device',<Settings2/>]
]
type K=keyof Params
const entries=(p:Params)=>Object.entries(p) as [K,number][]
const initial:Snapshot={status:'disconnected',demo:false,busy:false,values:{},writable:[]}
const modes:K[]=['direct','spdifDirect','output','scout']
const statusText=()=>({connecting:t('Connecting','Подключение'),disconnected:t('Disconnected','Нет связи'),reading:t('Reading G6','Чтение G6'),ready:t('Connected','Подключено'),reconnecting:t('Reconnecting','Переподключение'),error:t('Disconnected','Нет связи')})
const errorText=(error:unknown)=>error instanceof Error?error.message:t('Could not complete the action','Не удалось выполнить действие')
const differs=(k:K,a:number|undefined,b:number)=>a==null|| (k.startsWith('voiceParam')?Math.fround(a)!==Math.fround(b):Math.abs(a-b)>.00009)
const presetScope=(p:Preset,output:number)=>output===2?p.speakers:p.headphones
function Logo({onChange}:{onChange:(next:Language)=>void}){return <div className="logo"><svg viewBox="0 0 36 36" aria-hidden="true" fill="none"><path stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" d="M4 15v6m7-12v18m7-24v30m7-23v16m7-12v8"/></svg>SBX <span>Web</span>
  <label className="languages" title={t('Language','Язык')}>
    <Globe aria-hidden="true"/>{language().slice(0,2).toUpperCase()}<ChevronDown aria-hidden="true"/>
    <select aria-label={t('Language','Язык')} value={language()} onChange={event=>onChange(event.target.value as Language)}>
      {Object.entries(languages).map(([code,name])=><option key={code} lang={code} value={code}>{name}</option>)}
    </select>
  </label>
</div>}
async function restore(library:Library){
  if(import.meta.env.DEV && !library.files.length && location.hostname==='127.0.0.1'){
    try{
      const response=await fetch('/__local-presets',{headers:{'X-SBX-Preview':'1'}})
      if(response.ok){
        const f=new File([await response.blob()],'preview.json')
        return await importFiles(library,[f],'local')
      }
    }catch{console.warn(t('Local preview unavailable','Локальный предпросмотр недоступен'))}
  }
  return library
}

function App({device}:{device:Device}){
  const [lang,changeLanguage]=useState(language)
  function switchLanguage(next:Language){
    if(next===lang)return
    const saved=setLanguage(next)
    changeLanguage(next)
    notify(saved?'':t('Language changed for this tab only','Язык изменён только для этой вкладки'))
  }
  const [page,show]=useState<Page>('eq'), [drawer,menu]=useState(false)
  const [micTab,tab]=useState(0)
  const [state,receive]=useState<Snapshot>(initial)
  const [options,setOptions]=useState(preferences)
  const settings=useRef(options), suspended=useRef(paused())
  const probing=useRef(false)
  function pause(value:boolean){suspended.current=value;pauseConnection(value)}
  const [draft,setDraft]=useState<Params>({})
  const [lib,library]=useState(emptyLibrary), [libraryReady,loaded]=useState(false)
  const [modal,dialog]=useState<'diff'|'pick'|'save'|'changes'|'abandon'|null>(null)
  const [saveName,name]=useState(''),[needle,search]=useState(''),[last,setLast]=useState('')
  const source=useRef<Partial<Record<'sbx'|'eq',Preset>>>({})
  const [notice,notify]=useState(''),[error,fail]=useState(''),[saving,setSaving]=useState(false)
  const [restorePoint,rollback]=useState<Params|null>(null)
  const [pendingMode,mode]=useState<Params>({})
  const [writing,preview]=useState<Params>({})
  const [confirmed,markConfirmed]=useState(false)
  const [interrupted,markInterrupted]=useState(false)
  const [events,log]=useState<string[]>([])
  function record(text:string){
    const event=new Date().toLocaleTimeString(locale(),{hour12:false})+' · '+text
    log(list=>[event,...list.slice(0,19)])
  }
  function operation(p:Params){
    const names=entries(p).map(([k,n])=>label[k]+' '+valueName(k,n))
    return names.length>2?t('Settings in group · ','Группа параметров · ')+names.length:names.join(', ')
  }
  const session=useRef(state)
  const stable=useRef<Values>({})
  const gesture=useRef(0), lastGesture=useRef(-1)
  const writer=useMemo(()=>new LiveWriter(device,()=>session.current,{
    show:preview,
    confirmed:original=>{
      rollback(original);markConfirmed(true)
      const s=session.current
      if(!s.demo)record(t('Read from G6 · ','Прочитано с G6 · ')+operation(Object.fromEntries(entries(original).map(([k])=>[k,s.values[k]]))))
    },
    failed:e=>{rollback(null);markConfirmed(false);fail(errorText(e));record(errorText(e))},
  }),[device])
  const storage=useRef<Awaited<ReturnType<typeof openLibrary>>|null>(null)
  const guard=useRef<Values|null>(null)
  const history=useRef<Params[]>([])
  const screen=useRef<HTMLElement>(null)
  const real=state.status==='ready'&&!state.demo
  const linked=!state.demo&&['ready','reading','reconnecting'].includes(state.status)
  const sending=Object.keys(writing).length>0
  const ready=state.status==='ready'&&!state.busy
  const active=state.status==='reading'||state.status==='reconnecting'?stable.current:state.values
  const output=active.output===2?2:4
  const v={...active,...draft,...writing}
  const changes=entries(draft).filter(([k,n])=>differs(k,active[k],n))
  const count=changes.length
  const kind=page==='sbx'?'sbx':'eq'
  const onProfile=page==='eq'||page==='sbx'
  const items=useMemo(()=>availablePresets(listPresets(lib)), [lib,lang])
  const profiles=items.filter(p=>p.kind===kind)
  const selected=useMemo(()=>selectedId(lib,kind,output),[lib,kind,output])
  const matches=profiles.filter(p=>match(presetScope(p,output),v))
  const current=matches.find(p=>presetKey(p)===last)??matches.find(p=>p.id===selected&&p.source!=='user')??(matches.length===1?matches[0]:undefined)
  const armed=entries(draft).some(([k])=>modes.includes(k))
  const disconnect=()=>{if(count||writer.busy)fail(t('Wait for the write to finish or discard your changes.','Дождитесь записи или отмените правки.'));else{pause(true);void device.disconnect()}}
  function clear(keepSelection=false){setDraft({});history.current=[];lastGesture.current=-1;guard.current=null;if(!keepSelection){setLast('');source.current={}}}
  function configure(key:keyof Preferences,value:boolean){
    if(writer.busy||state.busy)return
    if(key==='live'&&count){fail(t('Apply or discard your changes before switching write modes.','Примените или отмените текущие правки перед сменой режима записи.'));return}
    const next={...settings.current,[key]:value}
    settings.current=next;setOptions(next)
    if(key==='reconnectDirect')device.setAutoReconnect(value)
    if(key==='autoConnect'&&value)pause(false)
    if(!savePreferences(next))notify(t('Settings will only be kept until this tab closes','Настройки сохранятся только до закрытия вкладки'))
    else if(key==='live')notify(value?t('Changes are applied immediately','Изменения применяются сразу'):t('Click Apply to send your changes','Применяйте изменения кнопкой «Применить»'))
  }
  function navigate(to:Page){show(to);menu(false);dialog(null);screen.current?.scrollTo({top:0});window.scrollTo({top:0})}
  useEffect(()=>{
    const unsub=device.subscribe(next=>{
      const prev=session.current
      session.current=next
      if(!next.demo&&next.status==='error'&&prev.status!=='error')record(next.error||t('G6 disconnected','Нет связи с G6'))
      if(!next.demo&&next.status==='ready'&&prev.status==='reading')record(t('Fields read · ','Прочитано полей · ')+Object.keys(next.values).length)
      if(next.status==='reconnecting'&&prev.status!=='reconnecting')record(t('Checking Direct Mode','Проверка Direct'))
      if(next.status==='ready'&&!next.busy)stable.current=next.values
      if(next.status==='error'||next.status==='disconnected'||next.status==='connecting'){
        stable.current={};writer.cancel();markConfirmed(false)
        clear();rollback(null);dialog(null)
      }else if(!next.busy && !prev.busy && next.status==='ready' && prev.status==='ready' &&
        modes.some(k=>prev.values[k]!==next.values[k])){
        if(guard.current)fail(t('The G6 mode or output changed. Pending edits were discarded.','Режим или выход G6 изменился. Несохранённые команды отменены.'))
        writer.cancel();clear();dialog(null);rollback(null);markConfirmed(false)
      }
      receive(next)
    })
    device.setAutoReconnect(settings.current.reconnectDirect)
    let away=false
    let timer:ReturnType<typeof setTimeout>
    async function probe(start=false){
      const s=session.current
      if(away||probing.current||s.busy||(s.status==='ready'&&!s.demo)||guard.current||writer.busy)return
      probing.current=true
      try{
        if(settings.current.autoConnect&&!suspended.current&&await device.connectGranted()){
          fail('')
          return
        }
        if(start&&!away&&session.current===s)await device.connect(true)
      }catch(e){
        if(!away)fail(errorText(e))
      }finally{probing.current=false}
    }
    const attached=(event:HIDConnectionEvent)=>{
      if(event.device.vendorId!==0x041e||event.device.productId!==0x3256||!event.device.collections.some(c=>c.usagePage===0xff00))return
      record(t('HID · G6 detected','HID · G6 появилась в системе'))
      const s=session.current
      if(s.busy||s.status==='reconnecting'||(!s.demo&&s.status==='ready'))return
      clearTimeout(timer)
      timer=setTimeout(()=>void probe(),420)
    }
    const detached=(event:HIDConnectionEvent)=>{
      if(event.device.vendorId===0x041e&&event.device.productId===0x3256&&
         event.device.collections.some(c=>c.usagePage===0xff00)&&!session.current.demo&&!suspended.current){
        record(t('HID · G6 disconnected','HID · G6 исчезла из системы'));markInterrupted(true)
      }
    }
    const audioChange=()=>{if(!session.current.demo)record(t('The browser reported a change in available media devices','Браузер сообщил об изменении списка медиоустройств'))}
    const resume=(e:PageTransitionEvent)=>{if(e.persisted){away=false;void probe(true)}}
    navigator.mediaDevices?.addEventListener('devicechange',audioChange)
    navigator.hid?.addEventListener('connect',attached)
    navigator.hid?.addEventListener('disconnect',detached)
    void probe(true)
    void openLibrary().then(async db=>{
      const initial=await restore(db.library)
      storage.current=db;library(initial);loaded(true)
    }).catch(e=>fail(t('Preset library unavailable. ','Библиотека недоступна. ')+errorText(e)))
    const hide=()=>{away=true;clearTimeout(timer);writer.cancel();void device.disconnect()}
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',resume)
    return ()=>{unsub();clearTimeout(timer);writer.cancel();void device.disconnect();navigator.hid?.removeEventListener('connect',attached);navigator.hid?.removeEventListener('disconnect',detached);navigator.mediaDevices?.removeEventListener('devicechange',audioChange);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',resume)}
  },[device,writer])
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>notify(''),3500);return ()=>clearTimeout(timer)},[notice])
  useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==='Escape')menu(false)};window.addEventListener('keydown',fn);return ()=>window.removeEventListener('keydown',fn)},[])
  async function update(next:Library){
    if(!storage.current)throw Error(t('The library has not loaded. Saving was stopped to protect your data.','Библиотека не загружена. Сохранение остановлено, чтобы не потерять данные.'))
    await storage.current.save(next);library(next)
  }
  async function connect(demo:boolean){
    if(writer.busy)return
    if(count){fail(t('Apply or discard your changes first.','Сначала примените или отмените текущие правки.'));return}
    fail('');clear();rollback(null)
    try{await device.connect(demo);pause(demo)}
    catch(e){
      if(!demo)await device.connect(true).catch(()=>{})
      fail(errorText(e)+(demo?'':t(' · Still in demo mode.',' · Остались в деморежиме.')))
    }
  }
  async function refresh(){
    if(writer.busy)return
    if(count){fail(t('Apply or discard pending changes before reading the device.','Перед чтением примените или отмените текущие правки.'));return}
    fail('')
    try{await device.refresh();clear();notify(t('Device settings refreshed','Состояние обновлено'))}catch(e){fail(errorText(e))}
  }
  function allowed(k:K){
    if(!state.writable.includes(k))return false
    if(options.live)return (ready||writer.busy&&state.status==='ready')&&writer.accepts(k)
    return ready&&(!armed||k in draft)
  }
  function patch(p:Params,replace=false){
    if(!ready&&!(options.live&&writer.busy))return
    const changed=entries(p).filter(([k,n])=>differs(k,v[k],n))
    if(changed.some(([k])=>!state.writable.includes(k))){fail(t('Some profile settings are unavailable. Check Direct Mode, Scout Mode and the active output.','В текущем режиме часть профиля недоступна. Проверьте Direct, Scout и активный выход.'));return}
    if(options.live){
      if(!changed.length)return true
      const full=voiceKeys.some(k=>k in p)||p.sbx!=null
      const values=full?p:Object.fromEntries(changed)
      if(!writer.edit(values,gesture.current)){
        fail(t('Setting unavailable. Wait for the write to finish and check the G6 mode.','Параметр временно недоступен. Дождитесь завершения записи и проверьте режим G6.'))
        return
      }
      if(!state.demo&&changed.some(([k])=>modes.includes(k)||k==='sbx'||k==='eq'))record(t('Request · ','Запрос · ')+operation(values))
      fail('');markConfirmed(false)
      return true
    }
    if(changed.some(([k])=>modes.includes(k))&&count&&!armed){mode(p);dialog('abandon');return}
    if(armed&&changed.some(([k])=>!(k in draft))){fail(t('Apply or cancel the mode change first.','Сначала примените или отмените переключение режима.'));return}
    const next={...(replace?{}:draft),...p}
    const nextDraft=Object.fromEntries(entries(next).filter(([k,n])=>differs(k,active[k],n))) as Params
    if(next.sbx!=null && Object.keys(nextDraft).length)for(const k of ['sbx','surround','crystalizer','bass','smartVolume','dialog','eq'] as const)if(next[k]!=null)nextDraft[k]=next[k]
    if(voiceKeys.some(k=>k in nextDraft)) for(const k of voiceKeys)if(next[k]!=null)nextDraft[k]=next[k]
    if(!Object.keys(nextDraft).length){clear();fail('');return true}
    if(!guard.current)guard.current=active
    if(!changed.length&&!replace)return
    if(lastGesture.current!==gesture.current){history.current.push(draft);lastGesture.current=gesture.current}
    if(history.current.length>100)history.current.shift()
    setDraft(nextDraft);fail('')
    return true
  }
  function micPreset(p:Params){
    const micBands=entries(p).filter(([k])=>k.startsWith('micBand'))
    if(micBands.length>0&&micBands.length<8)notify(t('This preset only includes some microphone bands. Other bands were left unchanged.','В пресете распознаны не все полосы микрофона. Остальные значения сохранены.'))
    patch(p)
  }
  const change=(k:K,n:number)=>patch({[k]:n})
  function choose(p:Preset){
    const params={...presetScope(p,output)}
    const to:Page=p.kind==='lighting'?'light':p.kind==='other'?'mic':p.kind
    if(to==='mic')tab(1)
    navigate(to)
    if(!ready){fail(t('Connect a G6 or enter demo mode first.','Сначала подключите G6 или включите деморежим.'));return}
    if(armed){fail(t('Apply or cancel the mode change first.','Сначала примените или отмените переключение режима.'));return}
    if(!Object.keys(params).length){fail(t('This preset has no settings for the selected output.','В этой записи нет настроек для выбранного выхода.'));return}
    // A preset never changes the physical output, Direct or Scout behind the user's back.
    const ignored=entries(params).filter(([k])=>modes.includes(k)&&params[k]!==active[k]).map(([k])=>label[k])
    for(const key of modes)delete params[key]
    const allowedKeys=Object.keys(pick(params,p.kind))
    if(p.kind==='eq'||p.kind==='sbx')for(const [key] of entries(params))if(!allowedKeys.includes(key))delete params[key]
    if(p.kind==='other')for(const [key] of entries(params))if(!/^micBand[1-8]$|^voiceParam[1-8]$/.test(key))delete params[key]
    if(p.kind==='lighting')for(const [key] of entries(params))if(!['color','ring','lighting'].includes(key))delete params[key]
    if(!Object.keys(params).length){fail(t('This preset can only be archived.','Доступно только хранение этой записи.'));return}
    const staged={...draft}
    for(const [k] of entries(params)) delete staged[k]
    if(p.kind==='other'){micPreset(params);return}
    if(!patch({...staged,...params},true))return
    setLast(presetKey(p))
    if(p.kind==='eq'||p.kind==='sbx')source.current[p.kind]=p
    if(ignored.length)notify(t('Switch separately · ','Отдельно переключите ')+ignored.join(', '))
  }
  function cycle(delta:number){
    const idx=current?profiles.indexOf(current):-1
    choose(profiles[idx<0?(delta>0?0:profiles.length-1):(idx+delta+profiles.length)%profiles.length])
  }
  async function save(){
    const params=pick(v,kind)
    const previous=source.current[kind]??current??profiles.find(p=>p.id===selected&&match(presetScope(p,output),active))
    const p:Preset={name:saveName.trim(),kind,id:crypto.randomUUID(),source:'user',
      headphones:output===4?params:previous?.headphones??params,speakers:output===2?params:previous?.speakers??params}
    setSaving(true)
    try{await update(await addPreset(lib,p));setLast(presetKey(p));dialog(null);notify(t('Preset saved in this browser','Пресет сохранён в этом браузере'))}
    catch(e){fail(errorText(e));dialog(null)}
    finally{setSaving(false)}
  }
  async function apply(){
    if(!ready||!count)return
    dialog(null);fail('')
    const base=guard.current
    if(!base||entries(draft).some(([k])=>base[k]!==active[k])||modes.some(k=>base[k]!==active[k])){
      fail(t('The G6 changed while you were editing. Discard changes and refresh.','Карта изменилась во время редактирования. Отмените правки и обновите данные.'));return
    }
    const original:Params={}
    for(const [k] of entries(draft))if(active[k]!=null)original[k]=active[k]
    rollback(null)
    try{
      if(!state.demo)record(t('Request · ','Запрос · ')+operation(draft))
      await device.apply(draft)
      const now=session.current.values
      const missed=entries(draft).filter(([k,n])=>differs(k,now[k],n))
      if(missed.length)throw Error(t('Readback mismatch · ','Повторное чтение отличается: ')+missed.map(([k])=>label[k]).join(', '))
      rollback(restoreValues(original,base,now))
      clear(true);notify(state.demo?t('Changes applied in demo mode','Изменения применены в деморежиме'):t('G6 confirmed the changes','Карта подтвердила изменения'))
    }catch(e){
      const now=session.current
      const changed=changes.filter(([k,n])=>!differs(k,now.values[k],n)).map(([k])=>label[k])
      const message=changed.length?t(' Confirmed on readback — ',' Совпали при чтении — ')+changed.join(', ')+'.':''
      rollback(null);clear()
      fail(errorText(e)+message+t(' Refresh the device before trying again.',' Обновите состояние перед повтором.'))
    }
  }
  function askApply(){
    if(state.demo)void apply()
    else dialog('diff')
  }
  const common={values:v,allowed,set:change}
  const warning=state.status==='reconnecting'?t('The G6 is switching modes. Checking the connection and reading settings.','G6 переключает режим. Проверяем соединение и считываем параметры.'):
    active.direct===1&&['eq','sbx','scout','mic'].includes(page)?t('Processing is disabled in Direct Mode. To edit, turn off Direct Mode','В Direct Mode обработка отключена. Для редактирования выключите Direct')+(options.live?'.':t(' and apply the change.',' и примените изменение.')):
    active.scout===1&&onProfile?t('Scout Mode temporarily disables SBX and the equalizer.','Scout Mode временно отключает SBX и эквалайзер.'):null
  const visibleError=error||state.error
  const chosenList=profiles.filter(p=>(presetName(p)+' '+origin(p)).toLowerCase().includes(needle.trim().toLowerCase()))
  return <div className="shell" onPointerDownCapture={()=>gesture.current++} onKeyDownCapture={e=>{if(!e.repeat)gesture.current++}}>
    <aside className={drawer?'sidebar open':'sidebar'}>
      <Logo onChange={switchLanguage}/>
      <div className="device-art">
        <img src={import.meta.env.BASE_URL+'g6.svg'} alt={t('Sound BlasterX G6 external sound card','Внешняя звуковая карта Sound BlasterX G6')}/>
        <b>Sound BlasterX G6</b>
        <button className={'status '+(real?'live':linked?'syncing':'')} onClick={()=>navigate('device')}><i/>{state.demo?t('Demo mode','Деморежим'):state.status==='reconnecting'&&!interrupted?t('Checking Direct Mode','Проверка Direct'):statusText()[state.status]}</button>
      </div>
      <nav>
        {nav.map(([id,icon],i)=><div key={id}>
          {(i===0||i===6)&&<span className="nav-label">{i?t('Manage','Управление'):t('Audio','Звук')}</span>}
          <button onClick={()=>navigate(id)} aria-current={page===id?'page':undefined}>
            {icon}{names[id]}{id==='library'&&<small>{items.length}</small>}
          </button>
        </div>)}
      </nav>
      <div className="side-foot">
        <a href="https://github.com/Turbalo/sbx-web" target="_blank" rel="noopener noreferrer" aria-label={t('SBX Web on GitHub','SBX Web на GitHub')}>GitHub ↗</a>
        <span className="mono">v0.2.0</span>
      </div>
    </aside>
    {drawer&&<button className="scrim" aria-label={t('Close menu','Закрыть меню')} onClick={()=>menu(false)}/>}
    <main ref={screen}>
      <header className="topbar">
        <IconButton className="hamburger" title={t('Menu','Меню')} onClick={()=>menu(true)}><Menu/></IconButton>
        <OutSelect value={v.output} disabled={!allowed('output')} onChange={n=>change('output',n)}/>
        <div className="direct">Direct<span> Mode</span><Switch name="Direct Mode" disabled={!allowed('direct')} value={v.direct} onChange={n=>change('direct',n)}/></div>
        <div className="connection">
          <IconButton disabled={!ready||!!count||sending} title={t('Read settings','Прочитать настройки')} onClick={refresh}><RefreshCw className={state.busy?'spin':''}/></IconButton>
          {linked?<button className="btn connected" disabled={state.busy||sending} onClick={disconnect}><Unplug/>{real?t('Disconnect','Отключить'):t('G6 connection','Связь с G6')}</button>:
            <button className="btn primary" disabled={state.busy||sending} onClick={()=>connect(false)}><Plug/>{t('Connect','Подключить')}<span> G6</span></button>}
        </div>
      </header>
      <div className="content">
        <div className="title-row">
          <div className="page-title"><h1>{names[page]}</h1>{onProfile&&<Switch name={names[page]} value={v[kind]} disabled={!allowed(kind)} onChange={n=>change(kind,n)}/>}</div>
          {onProfile&&<div className="tools">
            {page==='eq'&&<button className="text-btn" title={t('Reset equalizer','Сбросить эквалайзер')} disabled={!allowed('preamp')} onClick={()=>patch(flat)}><RotateCcw/><span>{t('Reset','Сбросить')}</span></button>}
            <button className="btn" aria-label={t('Save preset','Сохранить пресет')} onClick={()=>{name('');dialog('save')}} disabled={!ready||!libraryReady}><Save/><span>{t('Save preset','Сохранить пресет')}</span><span className="short-save">{t('Save','Сохранить')}</span></button>
          </div>}
        </div>
        {visibleError&&<div className="banner error" role="alert"><CircleAlert/><span>{visibleError}</span>
          {state.status==='error'&&<button className="link-btn" onClick={()=>connect(true)}>{t('Demo','Демо')}</button>}
          {error&&<IconButton title={t('Dismiss','Скрыть')} onClick={()=>fail('')}><X/></IconButton>}</div>}
        {interrupted&&<div className="banner"><Info/><span>{t('The G6 disconnected. Check your system audio output. Playback may have switched to HDMI.','Связь с G6 прерывалась. Проверьте устройство вывода в системе, звук мог перейти на HDMI.')}</span><IconButton title={t('Got it','Понятно')} onClick={()=>markInterrupted(false)}><X/></IconButton></div>}
        {warning&&<div className="banner"><Info/><span>{warning}</span>{active.scout===1&&active.direct===0&&<button className="link-btn" onClick={()=>navigate('scout')}>Scout Mode</button>}</div>}
        {!state.demo&&!real&&state.status==='disconnected'&&<div className="banner"><Cable/>{t('Connect your device or try demo mode.','Подключите карту или включите демонстрацию.')}<button className="link-btn" onClick={()=>connect(true)}>{t('Demo mode','Деморежим')}</button></div>}
        {onProfile&&<div className={'preset-bar '+(page==='eq'?'eq-bar':'')}>
          <button className="picker" disabled={!ready||sending} aria-label={t('Choose preset','Выбрать пресет')} onClick={()=>{search('');dialog('pick')}}>
            <Waves/><span>{current?presetName(current):matches.length>1?t('{0} matching presets','Совпадений · {0}',matches.length):(count?t('Custom','Свои настройки'):t('G6 settings','Настройки G6'))}</span><ChevronDown/>
          </button>
          <div className="prev-next"><IconButton title={t('Previous preset','Предыдущий пресет')} disabled={!ready||!!warning} onClick={()=>cycle(-1)}><ChevronLeft/></IconButton>
          <IconButton title={t('Next preset','Следующий пресет')} disabled={!ready||!!warning} onClick={()=>cycle(1)}><ChevronRight/></IconButton></div>
          {page==='eq'&&<div className="chart-label mono">{t('±12 dB','±12 дБ')}</div>}
        </div>}
        {page==='eq'?<Equalizer {...common} muted={!v.eq||!!warning}/>:
          page==='library'?<LibraryView live={options.live} lib={lib} update={update} notify={notify} choose={choose} items={items} output={output}/>:
          <Panels {...common} events={events} state={state} page={page} settings={lib.settings} options={options} configure={configure} locked={sending||state.busy||!!count} micTab={micTab} tab={tab} presets={items} patch={micPreset} connect={connect} disconnect={disconnect} refresh={refresh}/>}
        {!warning&&page==='eq'&&v.eq===0&&<div className="sync-note"><Info/>{t('The equalizer is off. Use the switch next to the heading to hear your changes.','Эквалайзер выключен. Чтобы услышать изменения, включите его рядом с заголовком.')}</div>}
        {(page!=='library'||count>0)&&<footer className={'apply'+(count?' pending':'')+(options.live?' automatic':'')}>
          <div className="apply-info">
            {state.demo&&<span className="demo-pill">{t('Demo','Демо')}</span>}
            {count?<button className="details" onClick={()=>dialog('changes')}><span className="dot"/>{t('Changes · ','Изменений: ')}{count}<ChevronRight/></button>:
              state.busy||sending?<><LoaderCircle className="spin"/>{state.status==='reconnecting'?t('Checking Direct Mode…','Проверка Direct…'):sending?t('Applying…','Применение…'):t('Reading…','Чтение…')}</>:state.demo?t('No device writes','Без записи на карту'):real?<><Check/>{confirmed?t('Confirmed by G6','Подтверждено G6'):t('Read from G6','Данные с G6')}</>:<><HardDrive/>{t('Disconnected','Нет подключения')}</>}
            {!!restorePoint&&!count&&ready&&!sending&&<button className="link-btn" onClick={()=>patch(restorePoint)}>{t('Restore previous','Вернуть прежние')}</button>}
          </div>
          <div className="apply-actions">{count>0?<><IconButton title={t('Undo last edit','Отменить последнюю правку')} disabled={!ready} onClick={()=>{const back=history.current.pop();if(back&&Object.keys(back).length)setDraft(back);else clear()}}><Undo2/></IconButton><button className="text-btn" disabled={!ready} onClick={()=>clear()}>{t('Discard','Отменить')}</button></>:
            <label className="live-select" title={t('Live mode applies slider and preset changes immediately','В режиме «Сразу» ползунки и пресеты применяются при выборе')}>
              {options.live?<Zap/>:<Hand/>}{t('Write','Запись')}
              <Switch name={t('Apply instantly','Применять сразу')} disabled={state.busy||sending} value={Number(options.live)} onChange={n=>configure('live',!!n)}/>{options.live?t('Live','Сразу'):t('Manual','Вручную')}
            </label>}
          {!options.live&&<button className="btn primary" disabled={!count||!ready} onClick={askApply}><Check/>{t('Apply','Применить')}</button>}</div>
        </footer>}
      </div>
    </main>
    {notice&&<div className="toast" role="status"><Check/>{notice}</div>}
    {modal==='pick'&&<Dialog title={page==='eq'?t('Equalizer presets','Пресеты эквалайзера'):t('SBX profiles','Профили SBX')} close={()=>dialog(null)}>
      <label className="search"><Search/><input value={needle} autoFocus placeholder={t('Preset name','Название пресета')} onChange={e=>search(e.target.value)}/></label>
      <div className="pick-list">{chosenList.map(p=><button key={presetKey(p)} disabled={!!warning} onClick={()=>choose(p)} aria-pressed={current===p}>
        <span>{presetName(p)}</span>{p.source!=='user'&&selected===p.id&&<b>Command</b>}<small>{origin(p)}</small>{p===current&&<Check/>}</button>)}
        {!chosenList.length&&<p>{t('No matching preset','Пресет не найден')}</p>}</div>
      {warning&&<p>{warning}</p>}
      <button className="link-btn" onClick={()=>navigate('library')}>{t('Manage presets ','Управление пресетами ')}<ArrowRight/></button>
    </Dialog>}
    {modal==='save'&&<Dialog title={t('Save preset','Сохранить пресет')} close={()=>dialog(null)}><form onSubmit={e=>{e.preventDefault();if(saveName.trim())void save()}}>
      <label className="form-field">{t('Name','Название')}<input autoFocus placeholder={t('My preset','Мой пресет')} maxLength={90} value={saveName} onChange={e=>name(e.target.value)}/></label>
      <p>{t('Save a new copy in this browser. Device settings will stay the same.','Добавится новая копия в библиотеку этого браузера. Настройки карты не изменятся.')}</p>
      <button className="btn primary" disabled={!saveName.trim()||saving}><Save/>{t('Save','Сохранить')}</button></form></Dialog>}
    {modal==='abandon'&&<Dialog title={t('Switch modes separately?','Переключить режим отдельно?')} close={()=>dialog(null)}>
      <p>{t('Switching modes or outputs will discard your other edits. To keep them, close this window and apply your changes first.','Для смены режима или выхода нужно отменить остальные правки. Чтобы сохранить их, закройте это окно и примените изменения.')}</p>
      <button className="btn" onClick={()=>{clear();setDraft(pendingMode);guard.current=active;dialog(null)}}>{t('Discard edits and continue','Отменить правки и продолжить')}</button></Dialog>}
    {(modal==='diff'||modal==='changes')&&<Dialog title={modal==='diff'?t('Apply to Sound BlasterX G6?','Применить к Sound BlasterX G6?'):t('Changes','Изменения')} close={()=>dialog(null)}>
      <div className="pick-list">{changes.map(([k,n])=><div key={k} className="diff"><span>{label[k]}</span><span>{valueName(k,active[k])}</span><ArrowRight/><strong>{valueName(k,n)}</strong></div>)}</div>
      {modal==='diff'&&<><p>{t('Lower the volume and pause playback before writing. Direct Mode may briefly disconnect the device.','Перед записью уменьшите громкость и приостановите воспроизведение. Смена Direct может ненадолго отключить устройство.')}</p>
        <button className="btn primary" disabled={!ready||!count} onClick={apply}><Check/>{t('Write to G6','Записать на G6')}</button></>}
    </Dialog>}
  </div>
}
updateDocumentLanguage()
const root=createRoot(document.getElementById('root')!)
loadCodec().then(codec=>root.render(<App device={createDevice(codec)}/>)).catch(e=>root.render(
  <div className="empty" role="alert"><h2>{t('Could not load the G6 module','Не удалось загрузить модуль G6')}</h2><p>{errorText(e)}</p>{t('Open the app over HTTPS or use a local server.','Откройте приложение по HTTPS или через локальный сервер.')}</div>))
