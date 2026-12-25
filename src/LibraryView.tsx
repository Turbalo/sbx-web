import {useRef, useState, type ChangeEvent} from 'react'
import {Download, Upload, Search, FolderInput, ArrowUpRight, Trash2, Check, FileArchive, BookOpen, Layers, FolderOpen, CircleAlert, ArrowRight, GitCompareArrows, History} from 'lucide-react'
import type {Params, Preset, PresetKind} from './contracts'
import {Dialog, IconButton} from './components'
import {listPresets, importFiles, deletePreset, exportLibrary, selectedId, restoreVersion, type Library} from './library'
import {label,valueName} from './presets'
export const sourceName={user:'Мои',factory:'Заводские',local:'Из Command'}
const kindName={eq:'Эквалайзер',sbx:'SBX',lighting:'Подсветка',other:'Прочие'}
export const origin=(p:Preset)=>p.id.startsWith('builtin-')?'SBX Web':sourceName[p.source]
type Pair={factory:Preset,local:Preset}
function compare(pair:Pair,side:'headphones'|'speakers') {
  const a=pair.factory[side], b=pair.local[side]
  const keys=Object.keys({...a,...b}) as (keyof Params)[]
  return keys.filter(k=>a[k]!==b[k]).map(k=>({key:k,from:valueName(k,a[k]),to:valueName(k,b[k])}))
}
function Comparison({pair,close,choose,live}:{pair:Pair,close:()=>void,choose:(p:Preset)=>void,live:boolean}){
  return <Dialog title="Сравнение версий" close={close}>
    <p><strong>{pair.local.name}</strong> · Заводские значения → рабочая копия Command</p>
    <div className="pick-list">{(['headphones','speakers'] as const).map(side=>{
      const rows=compare(pair,side)
      return <section key={side}>
        <h3>{side==='headphones'?'Наушники':'Колонки'}</h3>
        {rows.length?rows.map(({key,from,to})=><div key={key} className="diff">
          <span>{label[key]}</span><span>{from}</span><ArrowRight/><strong>{to}</strong>
        </div>):<p className="fine">Доступные параметры совпадают</p>}
      </section>
    })}</div>
    <p className="fine">Показаны распознанные настройки. Используется текущий выход. {live?'Выбранная версия применится сразу.':'Выбранная версия откроется для проверки.'}</p>
    <div className="inline versions"><button className="btn" onClick={()=>choose(pair.factory)}>Заводская</button>
    <button className="btn primary" onClick={()=>choose(pair.local)}>Из Command</button></div>
  </Dialog>
}
export function LibraryView({lib,update,notify,choose,items,output,live}:{lib:Library,update:(value:Library)=>Promise<void>,notify:(s:string)=>void,choose:(p:Preset)=>void,items:Preset[],output:2|4,live:boolean}) {
  const [search,q]=useState(''),[kind,filter]=useState<PresetKind|'all'>('all')
  const [originFilter,source]=useState<'local'|'factory'>('local')
  const [pending,preview]=useState<Library>()
  const [busy,setBusy]=useState(false)
  const [modal,setModal]=useState<'upload'|'export'|'delete'|'restore'|null>(null)
  const [revision,setRevision]=useState<Preset>()
  const [deleting,setDeleting]=useState<Preset>()
  const [pair,setPair]=useState<Pair>()
  const [error,report]=useState('')
  const files=useRef<HTMLInputElement>(null), folder=useRef<HTMLInputElement>(null)
  const chosen=items.filter(p=>(kind==='all'||p.kind===kind)&&(p.name+' '+origin(p)).toLowerCase().includes(search.trim().toLowerCase()))
  function close(){if(!busy){setModal(null);preview(undefined);report('')}}
  async function run(action:()=>Promise<void>){
    setBusy(true); report('')
    try{await action()}catch(e){report(e instanceof Error?e.message:'Ошибка обработки файла')}
    finally{setBusy(false)}
  }
  function read(e:ChangeEvent<HTMLInputElement>){
    const selection=Array.from(e.target.files??[]);e.target.value=''
    if(selection.length)void run(async()=>{preview(await importFiles(lib,selection,originFilter))})
  }
  async function download(){
    const url=URL.createObjectURL(await exportLibrary(lib))
    const a=document.createElement('a')
    a.href=url;a.download='SBX-Web-G6-'+new Date().toISOString().slice(0,10)+'.json'
    a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);setModal(null)
  }
  const sourceIds=[selectedId(lib,'eq',output),selectedId(lib,'sbx',output)]
  const versions=new Map(items.map(p=>[p.id.toLowerCase(),p]))
  return <>
    <div className="lib-actions">
      <button className="btn" onClick={()=>setModal('upload')}><Upload/>Импорт</button>
      <button className="btn" disabled={!lib.files.length&&!lib.users.length} onClick={()=>setModal('export')}><Download/>Экспорт</button>
      <label className="search"><Search/><input aria-label="Найти пресет" placeholder="Найти пресет" value={search} onChange={e=>q(e.target.value)}/></label>
    </div>
    {lib.preview&&<p className="note"><FileArchive/>Открыта локальная копия настроек Command без исходных файлов. Для переноса оригиналов импортируйте G6-backup.json.</p>}
    <div className="chips">
      {(['all','eq','sbx','lighting','other'] as const).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>filter(k)}>{k==='all'?'Все':kindName[k]}<b>{k==='all'?items.length:items.filter(p=>p.kind===k).length}</b></button>)}
    </div>
    <section className="card records">
      {chosen.length===0?<p className="empty">Совпадений нет</p>:chosen.map(p=>{
        const linked=sourceIds.includes(p.id)
        const other=p.id.startsWith(p.source+':')&&p.source!=='user'&&p.kind!=='other' ?
          versions.get(p.id.replace(/^[^:]+/,p.source==='local'?'factory':'local').toLowerCase()):undefined
        const pair=other&&other.kind===p.kind?(p.source==='factory'?{factory:p,local:other}:{factory:other,local:p}):undefined
        const canOpen=!!Object.keys(output===4?p.headphones:p.speakers).length
        return <div className="record" key={p.id}>
          <div className="record-icon">{p.source==='user'?<BookOpen/>:<Layers/>}</div>
          <div className="record-name"><strong>{p.name}</strong><small>{kindName[p.kind]} · {origin(p)} {linked?' · Выбран в Command':''}</small></div>
          {pair&&<IconButton title="Сравнить версии" onClick={()=>setPair(pair)}><GitCompareArrows/></IconButton>}
          {p.id.startsWith('history:')&&<IconButton title="Восстановить версию" onClick={()=>{setRevision(p);setModal('restore')}}><History/></IconButton>}
          {p.source==='user'&&<IconButton title="Удалить" onClick={()=>{setDeleting(p);setModal('delete')}}><Trash2/></IconButton>}
          {canOpen?<button className="small-btn" onClick={()=>choose(p)}>{live?'Применить':'Открыть'} <ArrowUpRight/></button>:<small>Хранится в архиве</small>}
        </div>})}
    </section>
    {pair&&<Comparison pair={pair} live={live} close={()=>setPair(undefined)} choose={choose}/>}
    {modal&&<Dialog close={close} title={modal==='upload'?'Импорт пресетов':modal==='delete'?'Удалить пресет?':modal==='restore'?'Восстановить версию?':'Экспорт библиотеки'}>
      {modal==='restore'&&revision&&<><p>«{revision.name}» станет основной версией в библиотеке браузера. Текущая версия останется в истории. Карта и файлы Creative не изменятся.</p>
        {revision.kind==='other'&&revision.source!=='user'&&<p>Будет восстановлен весь файл PresetConfig с его пресетами.</p>}
        <button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(await restoreVersion(lib,revision.id));setModal(null);notify('Версия восстановлена')})}>Восстановить</button></>}
      {modal==='upload'&&(pending?<><p>После импорта в библиотеке будет {listPresets(pending).length} пресетов из файлов и собственных записей. Карта останется без изменений.</p>
        <button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(pending);setModal(null);preview(undefined);notify('Библиотека сохранена')})}><Check/>Сохранить библиотеку</button></>:<>
        <p>Выберите архив SBX Web или исходные файлы Creative. Они обрабатываются в этом браузере.</p>
        <label className="form-field">Источник файлов Creative
          <select value={originFilter} onChange={e=>source(e.target.value as 'local'|'factory')}><option value="local">Рабочие настройки</option><option value="factory">Заводская библиотека</option></select>
        </label>
        <div className="inline"><button className="btn primary" disabled={busy} onClick={()=>files.current?.click()}><FolderOpen/>Выбрать файлы</button>
          <button className="btn" disabled={busy} onClick={()=>folder.current?.click()}><FolderInput/>Папка G6</button></div>
        <input hidden type="file" ref={files} multiple accept=".json,.config,.cfg" onChange={read}/>
        <input hidden type="file" ref={folder} multiple {...{webkitdirectory:''}} onChange={read}/>
        <p className="fine">Загрузите заводские и рабочие папки отдельно. Для восстановления выбора профилей можно добавить user.config. Сохранение доступно после проверки данных.</p>
      </>)}
      {modal==='export'&&<><p>Скачать один JSON с сохранёнными профилями, их привязками и импортированными данными. Встроенные примеры SBX Web и неприменённые правки не включаются.</p>
        <p className="fine">Исходные файлы могут содержать локальные пути. Храните архив у себя.</p><button className="btn primary" disabled={busy} onClick={()=>run(download)}><Download/>Скачать JSON</button></>}
      {modal==='delete'&&deleting&&<><p>«{deleting.name}» будет удалён из библиотеки этого браузера.</p><button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(await deletePreset(lib,deleting.id));setModal(null)})}>Удалить</button></>}
      {error&&<p className="warning"><CircleAlert/>{error}</p>}
    </Dialog>}
  </>
}
