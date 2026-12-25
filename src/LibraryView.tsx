import {useRef, useState, type ChangeEvent} from 'react'
import {Download, Upload, Search, FolderInput, ArrowUpRight, Trash2, Check, FileArchive, BookOpen, Layers, FolderOpen, CircleAlert, ArrowRight, GitCompareArrows, History} from 'lucide-react'
import type {Params, Preset, PresetKind} from './contracts'
import {Dialog, IconButton} from './components'
import {listPresets, importFiles, deletePreset, exportLibrary, selectedId, restoreVersion, type Library} from './library'
import {builtins,creativeReference,isMicCurve,label,presetKey,presetName,valueName} from './presets'
import {localized,t} from './i18n'
export const sourceName=localized(
  {user:'My presets',factory:'Factory',local:'From Command'},
  {user:'Мои',factory:'Заводские',local:'Из Command'},
)
const kindName=localized(
  {eq:'Equalizer',sbx:'SBX',lighting:'Lighting',other:'Other'},
  {eq:'Эквалайзер',sbx:'SBX',lighting:'Подсветка',other:'Прочие'},
)
export const origin=(p:Preset)=>creativeReference(p)?'Creative G6':builtins.includes(p)?'SBX Web':sourceName[p.source]
type Filter=PresetKind|'all'|'mic'
const category=(p:Preset)=>isMicCurve(p)?'mic':p.kind
const categoryName=(key:Filter)=>key==='all'?t('All','Все'):key==='mic'?t('Mic EQ','EQ микрофона'):kindName[key]
type Pair={factory:Preset,local:Preset}
function compare(pair:Pair,side:'headphones'|'speakers') {
  const a=pair.factory[side], b=pair.local[side]
  const keys=Object.keys({...a,...b}) as (keyof Params)[]
  return keys.filter(k=>a[k]!==b[k]).map(k=>({key:k,from:valueName(k,a[k]),to:valueName(k,b[k])}))
}
function Comparison({pair,close,choose,live}:{pair:Pair,close:()=>void,choose:(p:Preset)=>void,live:boolean}){
  return <Dialog title={t('Compare versions','Сравнение версий')} close={close}>
    <p><strong>{presetName(pair.local)}</strong> · {t('Factory settings → Command settings','Заводские значения → рабочая копия Command')}</p>
    <div className="pick-list">{(['headphones','speakers'] as const).map(side=>{
      const rows=compare(pair,side)
      return <section key={side}>
        <h3>{side==='headphones'?t('Headphones','Наушники'):t('Speakers','Колонки')}</h3>
        {rows.length?rows.map(({key,from,to})=><div key={key} className="diff">
          <span>{label[key]}</span><span>{from}</span><ArrowRight/><strong>{to}</strong>
        </div>):<p className="fine">{t('All available settings match','Доступные параметры совпадают')}</p>}
      </section>
    })}</div>
    <p className="fine">{t('Only recognized settings are shown. The active output will be used.','Показаны распознанные настройки. Используется текущий выход.')} {live?t('Your choice will apply immediately.','Выбранная версия применится сразу.'):t('Your choice will open for review.','Выбранная версия откроется для проверки.')}</p>
    <div className="inline versions"><button className="btn" onClick={()=>choose(pair.factory)}>{t('Factory','Заводская')}</button>
    <button className="btn primary" onClick={()=>choose(pair.local)}>{sourceName.local}</button></div>
  </Dialog>
}
export function LibraryView({lib,update,notify,choose,items,output,live}:{lib:Library,update:(value:Library)=>Promise<void>,notify:(s:string)=>void,choose:(p:Preset)=>void,items:Preset[],output:2|4,live:boolean}) {
  const [search,q]=useState(''),[kind,filter]=useState<Filter>('all')
  const [originFilter,source]=useState<'local'|'factory'>('local')
  const [pending,preview]=useState<Library>()
  const [busy,setBusy]=useState(false)
  const [modal,setModal]=useState<'upload'|'export'|'delete'|'restore'|null>(null)
  const [revision,setRevision]=useState<Preset>()
  const [deleting,setDeleting]=useState<Preset>()
  const [pair,setPair]=useState<Pair>()
  const [error,report]=useState('')
  const files=useRef<HTMLInputElement>(null), folder=useRef<HTMLInputElement>(null)
  const chosen=items.filter(p=>(kind==='all'||category(p)===kind)&&(presetName(p)+' '+origin(p)).toLowerCase().includes(search.trim().toLowerCase()))
  function close(){if(!busy){setModal(null);preview(undefined);report('')}}
  async function run(action:()=>Promise<void>){
    setBusy(true); report('')
    try{await action()}catch(e){report(e instanceof Error?e.message:t('Could not process the file','Ошибка обработки файла'))}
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
  const versions=new Map(items.filter(p=>p.source!=='user').map(p=>[p.id.toLowerCase(),p]))
  const modalTitle={
    upload:t('Import presets','Импорт пресетов'),
    delete:t('Delete preset?','Удалить пресет?'),
    restore:t('Restore version?','Восстановить версию?'),
    export:t('Export library','Экспорт библиотеки'),
  }
  const total = pending ? listPresets(pending).length : 0
  return <>
    <div className="lib-actions">
      <button className="btn" onClick={()=>setModal('upload')}><Upload/>{t('Import','Импорт')}</button>
      <button className="btn" disabled={!lib.files.length&&!lib.users.length} onClick={()=>setModal('export')}><Download/>{t('Export','Экспорт')}</button>
      <label className="search"><Search/><input aria-label={t('Find a preset','Найти пресет')} placeholder={t('Find a preset','Найти пресет')} value={search} onChange={e=>q(e.target.value)}/></label>
    </div>
    {lib.preview&&<p className="note"><FileArchive/>{t('This local preview of Command settings excludes the original files. Import G6-backup.json to include them.','Открыта локальная копия настроек Command без исходных файлов. Для переноса оригиналов импортируйте G6-backup.json.')}</p>}
    <div className="chips">
      {(['all','eq','sbx','mic','lighting','other'] as const).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>filter(k)}>{categoryName(k)}<b>{k==='all'?items.length:items.filter(p=>category(p)===k).length}</b></button>)}
    </div>
    <section className="card records">
      {chosen.length===0?<p className="empty">{t('No matches','Совпадений нет')}</p>:chosen.map(p=>{
        const linked=p.source!=='user'&&sourceIds.includes(p.id)
        const other=p.id.startsWith(p.source+':')&&p.source!=='user'&&p.kind!=='other' ?
          versions.get(p.id.replace(/^[^:]+/,p.source==='local'?'factory':'local').toLowerCase()):undefined
        const pair=other&&other.kind===p.kind?(p.source==='factory'?{factory:p,local:other}:{factory:other,local:p}):undefined
        const canOpen=!!Object.keys(output===4?p.headphones:p.speakers).length
        return <div className="record" key={presetKey(p)}>
          <div className="record-icon">{p.source==='user'?<BookOpen/>:<Layers/>}</div>
          <div className="record-name"><strong>{presetName(p)}</strong><small>{categoryName(category(p))} · {origin(p)}{isMicCurve(p)&&p.headphones.micBand5==null?t(' · 7/8 bands',' · 7/8 полос'):''} {linked?t(' · Selected in Command',' · Выбран в Command'):''}</small></div>
          {pair&&<IconButton title={t('Compare versions','Сравнить версии')} onClick={()=>setPair(pair)}><GitCompareArrows/></IconButton>}
          {p.id.startsWith('history:')&&<IconButton title={t('Restore version','Восстановить версию')} onClick={()=>{setRevision(p);setModal('restore')}}><History/></IconButton>}
          {p.source==='user'&&<IconButton title={t('Delete','Удалить')} onClick={()=>{setDeleting(p);setModal('delete')}}><Trash2/></IconButton>}
          {canOpen?<button className="small-btn" onClick={()=>choose(p)}>{live?t('Apply','Применить'):t('Open','Открыть')} <ArrowUpRight/></button>:<small>{t('Archived only','Хранится в архиве')}</small>}
        </div>})}
    </section>
    {pair&&<Comparison pair={pair} live={live} close={()=>setPair(undefined)} choose={choose}/>}
    {modal&&<Dialog close={close} title={modalTitle[modal]}>
      {modal==='restore'&&revision&&<><p>{t(
        `“${presetName(revision)}” will become the current version in this browser. The existing version will stay in history. Your card and Creative files will stay unchanged.`,
        `«${presetName(revision)}» станет основной версией в библиотеке браузера. Текущая версия останется в истории. Карта и файлы Creative не изменятся.`,
      )}</p>
        {revision.kind==='other'&&revision.source!=='user'&&<p>{t('This restores the entire PresetConfig file and all its presets.','Будет восстановлен весь файл PresetConfig с его пресетами.')}</p>}
        <button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(await restoreVersion(lib,revision.id));setModal(null);notify(t('Version restored','Версия восстановлена'))})}>{t('Restore','Восстановить')}</button></>}
      {modal==='upload'&&(pending?<><p>{t(
        `After import, your library will contain ${total} ${total===1?'preset':'presets'}, including your own. The card will stay unchanged.`,
        `После импорта в библиотеке будет ${total} пресетов из файлов и собственных записей. Карта останется без изменений.`,
      )}</p>
        <button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(pending);setModal(null);preview(undefined);notify(t('Library saved','Библиотека сохранена'))})}><Check/>{t('Save library','Сохранить библиотеку')}</button></>:<>
        <p>{t('Choose an SBX Web archive or original Creative files. All processing takes place in this browser.','Выберите архив SBX Web или исходные файлы Creative. Они обрабатываются в этом браузере.')}</p>
        <label className="form-field">{t('Creative file source','Источник файлов Creative')}
          <select value={originFilter} onChange={e=>source(e.target.value as 'local'|'factory')}><option value="local">{t('Current settings','Рабочие настройки')}</option><option value="factory">{t('Factory library','Заводская библиотека')}</option></select>
        </label>
        <div className="inline"><button className="btn primary" disabled={busy} onClick={()=>files.current?.click()}><FolderOpen/>{t('Choose files','Выбрать файлы')}</button>
          <button className="btn" disabled={busy} onClick={()=>folder.current?.click()}><FolderInput/>{t('G6 folder','Папка G6')}</button></div>
        <input hidden type="file" ref={files} multiple accept=".json,.config,.cfg" onChange={read}/>
        <input hidden type="file" ref={folder} multiple {...{webkitdirectory:''}} onChange={read}/>
        <p className="fine">{t('Import the factory and current settings folders separately. Add user.config to restore profile selections. You can save after validation.','Загрузите заводские и рабочие папки отдельно. Для восстановления выбора профилей можно добавить user.config. Сохранение доступно после проверки данных.')}</p>
      </>)}
      {modal==='export'&&<><p>{t('Download a single JSON file with saved profiles, profile assignments and imported data. Built-in presets and pending edits are excluded.','Скачать один JSON с сохранёнными профилями, их привязками и импортированными данными. Встроенные пресеты и неприменённые правки не включаются.')}</p>
        <p className="fine">{t('Original files may contain local paths. Keep your archive private.','Исходные файлы могут содержать локальные пути. Храните архив у себя.')}</p><button className="btn primary" disabled={busy} onClick={()=>run(download)}><Download/>{t('Download JSON','Скачать JSON')}</button></>}
      {modal==='delete'&&deleting&&<><p>{t(
        `“${presetName(deleting)}” will be removed from this browser’s library.`,
        `«${presetName(deleting)}» будет удалён из библиотеки этого браузера.`,
      )}</p><button className="btn primary" disabled={busy} onClick={()=>run(async()=>{await update(await deletePreset(lib,deleting.id));setModal(null)})}>{t('Delete','Удалить')}</button></>}
      {error&&<p className="warning"><CircleAlert/>{error}</p>}
    </Dialog>}
  </>
}
