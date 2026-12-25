import type {Preset, PresetKind} from '../contracts'
import {t} from '../i18n'
import {
  check, checkedPath, checkedUser, decode, index, inferPath, maxFile, object, parse, unpack,
  type Entry, type Origin, type Settings,
} from './profiles'

type UserRevision = {preset: Preset; sha256: string}
type History = {files: Entry[]; users: UserRevision[]}

export type Library = {
  format: 'sbx-library'
  version: 1
  preview: boolean
  files: Entry[]
  settings: Settings
  users: Preset[]
  history?: History
}

export function emptyLibrary(): Library {
  return {format:'sbx-library', version:1, preview:false, files:[], settings:{}, users:[]}
}

const allowed = new Set([
  'SelectedProfile','HPSelectedProfileId','SPSelectedProfileId',
  'SelectedEQPreset','HPSelectedPresetId','SPSelectedPresetId',
  'LastAEStates','DefaultProfile','SelectedHpEq','SelectedSpeakerType',
  'IsUnSynSPHPProfile','IsUnSynSPHPEQPreset','SelectedSpeakerChannelMask',
  'SelectedHeadphoneChannelMask','SelectedDirectSpeakerChannelMask',
  'SelectedDirectHeadphoneChannelMask','HpLastSelectedAudioFormat',
  'SpLastSelectedAudioFormat','IsHotKeyEnabled','HotKeys',
  'LastEchoCancellationEnabled','LastSmartVolumeEnabled','LastNoiseReductionEnabled',
  'LastMicEqEnabled','LastVoiceFocusEnabled',
  ...[0,1,2,3].map(i => 'EQSlot' + i + 'SelectedPresetId'),
  'global.LightingPresetId','global.LightingSubPresetId','global.LightingEnabled',
  'global.CustomPresets','global.SelectedEQPreset',
])

function xmlSettings(text: string) {
  check(!/<!DOCTYPE|<!ENTITY/i.test(text), t('DTD declarations are not allowed in user.config','DTD в user.config не разрешён'))
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  check(xml.documentElement.nodeName === 'configuration' && !xml.querySelector('parsererror'), t('Invalid XML','Повреждён XML'))
  const result: Settings = {}
  for (const group of xml.querySelectorAll('configuration > userSettings > *')) {
    const global = group.nodeName === 'Creative.Platform.Storage.UserSettings.UserSettings'
    if (!global && group.nodeName !== 'Creative.Platform.Storage.ProductSettings.G6') continue
    for (const el of group.children) {
      if (el.nodeName !== 'setting') continue
      const key = (global ? 'global.' : '') + el.getAttribute('name')
      if (!allowed.has(key)) continue
      const value = el.querySelector('value')
      check(value && !value.children.length && !Object.hasOwn(result, key), t('Invalid field in user.config','Некорректное поле user.config'))
      check(['String', 'Binary'].includes(el.getAttribute('serializeAs') ?? ''))
      // Binary values belong to .NET. Never instantiate or execute their contents.
      result[key] = value.textContent ?? ''
    }
  }
  check(Object.keys(result).length, t('No G6 settings found in user.config','Настройки G6 не найдены в user.config'))
  return result
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
}

function pack(bytes: Uint8Array) {
  let value = ''
  for (let i = 0; i < bytes.length; i += 16384) value += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(value)
}

function identity(entry: Entry) {
  return entry.origin + ':' + entry.path.toLowerCase()
}

// Keep the original path and preset ID intact. Version IDs exist only in the projected UI.
function fileRevisionId(file: Entry, id = file.origin + ':' + file.path) {
  return 'history:' + file.sha256 + ':' + id
}

function userRevisionId(row: UserRevision) {
  return 'history:user:' + row.sha256
}

async function userRevision(preset: Preset): Promise<UserRevision> {
  const entries = (data: Preset['headphones']) => Object.entries(data).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
  const text = JSON.stringify([preset.id,preset.name,preset.kind,entries(preset.headphones),entries(preset.speakers)])
  return {preset, sha256: await digest(new TextEncoder().encode(text))}
}

function withHistory(lib: Library, files: Entry[], users: UserRevision[]): Library {
  const copy = {...lib}
  if (files.length || users.length) copy.history = {files,users}
  else delete copy.history
  return copy
}

async function validated(value: unknown): Promise<Library> {
  const obj = object(value)
  check(obj.format === 'sbx-library' && obj.version === 1 && typeof obj.preview === 'boolean',
    t('Unsupported library version','Неизвестная версия библиотеки'))
  const history = obj.history === undefined ? {files:[],users:[]} : object(obj.history)
  check(Array.isArray(obj.files) && Array.isArray(history.files) && Array.isArray(obj.users) && Array.isArray(history.users)
    && obj.files.length + history.files.length <= 8192 && obj.users.length + history.users.length <= 8192,
    t('Too many presets','Слишком много пресетов'))
  const lib = emptyLibrary()
  lib.preview = obj.preview
  for (const [key, text] of Object.entries(object(obj.settings))) {
    check(allowed.has(key) && typeof text === 'string', t('Unknown settings field','Неизвестное поле настроек'))
    lib.settings[key] = text
  }
  check(JSON.stringify(lib.settings).length < maxFile)
  const current = new Map<string,Entry>()
  const old = new Map<string,Entry>()
  const users = new Map<string,UserRevision>()
  const oldUsers = new Map<string,UserRevision>()
  let size = 0
  async function readEntry(f: unknown): Promise<Entry> {
    const {origin, data, sha256, path} = object(f)
    check((origin === 'factory' || origin === 'local') && typeof data === 'string' && typeof sha256 === 'string')
    check(data.length > 0 && data.length <= Math.ceil(maxFile / 3) * 4, t('The file exceeds the size limit','Размер файла превышает лимит'))
    const bytes = unpack(data)
    check(bytes.length > 0 && bytes.length <= maxFile, t('The file is too large','Слишком большой файл'))
    check(await digest(bytes) === sha256, t('Preset file SHA-256 mismatch','Не совпадает SHA-256 файла пресета'))
    const file = Object.freeze({origin, path:checkedPath(path), sha256, data})
    index(file)
    return file
  }
  const revisionKey = (file: Entry) => identity(file) + ':' + file.sha256
  for (const row of history.files) {
    const file = await readEntry(row)
    old.set(revisionKey(file),file)
  }
  for (const row of obj.files) {
    const file = await readEntry(row)
    const key = identity(file)
    const previous = current.get(key)
    if (previous?.sha256 === file.sha256) continue
    if (previous) old.set(revisionKey(previous),previous)
    old.delete(revisionKey(file))
    current.set(key,file)
  }
  for (const file of old.values()) {
    check(current.has(identity(file)), t('A previous version has no current file','У предыдущей версии нет основного файла'))
  }
  check(current.size + old.size <= 4096, t('The library has too many files including previous versions','Слишком много файлов с учётом истории'))
  for (const file of [...current.values(), ...old.values()]) {
    size += unpack(file.data).length
    check(size <= 32 * 1024 * 1024, t('The library exceeds the size limit including previous versions','Слишком большая библиотека с учётом истории'))
  }
  for (const item of history.users) {
    const row = object(item)
    const verified = await userRevision(checkedUser(row.preset))
    check(verified.sha256 === row.sha256, t('Web preset revision SHA-256 mismatch','Не совпадает SHA-256 версии веб-пресета'))
    oldUsers.set(verified.sha256,verified)
  }
  for (const value of obj.users) {
    const row = await userRevision(checkedUser(value))
    const previous = users.get(row.preset.id)
    if (previous?.sha256 === row.sha256) continue
    if (previous) oldUsers.set(previous.sha256,previous)
    oldUsers.delete(row.sha256)
    users.set(row.preset.id,row)
  }
  for (const row of oldUsers.values()) {
    check(users.has(row.preset.id), t('A previous version has no current web preset','У предыдущей версии нет основного веб-пресета'))
  }
  check(users.size + oldUsers.size <= 4096, t('The library has too many web presets including previous versions','Слишком много веб-пресетов с учётом истории'))
  lib.files = [...current.values()]
  lib.users = [...users.values()].map(row => row.preset)
  return withHistory(lib, [...old.values()], [...oldUsers.values()])
}

export function listPresets(lib: Library): Preset[] {
  const presets = [...lib.files.flatMap(f => index(f).map(r => r.preset)), ...lib.users]
  const version = (p: Preset, id: string, sha: string): Preset =>
    ({...p, id, get name() { return p.name + t(' · previous version ', ' · прежняя версия ') + sha.slice(0,8) }})
  for (const file of lib.history?.files ?? []) {
    for (const {preset} of index(file)) presets.push(version(preset,fileRevisionId(file,preset.id),file.sha256))
  }
  for (const row of lib.history?.users ?? []) presets.push(version(row.preset,userRevisionId(row),row.sha256))
  return presets
}

export function selectedId(lib: Library, kind: PresetKind, output: 2 | 4) {
  if (kind !== 'eq' && kind !== 'sbx') return undefined
  const {settings} = lib
  const key = (output === 4 ? 'HP' : 'SP') + (kind === 'eq' ? 'SelectedPresetId' : 'SelectedProfileId')
  const id = settings[key] || settings[kind === 'eq' ? 'SelectedEQPreset' : 'SelectedProfile']
  if (!id) return undefined
  for (const origin of ['local','factory']) {
    for (const file of lib.files) {
      if (file.origin !== origin) continue
      const row = index(file).find(row => row.preset.kind === kind && row.creativeId === id)
      if (row) return row.preset.id
    }
  }
  return undefined
}

function merge(lib: Library, incoming: Library): Library {
  const hasData = (x: Library) => x.files.length > 0 || Object.keys(x.settings).length > 0
  check(!incoming.preview || lib.preview || !hasData(lib) || !hasData(incoming), t('A preview cannot replace the original files','Предпросмотр не может заменять оригиналы'))
  const replace = lib.preview && !incoming.preview && hasData(incoming)
  const base = replace ? emptyLibrary() : lib
  return withHistory({
    ...base, preview:hasData(incoming) ? incoming.preview : lib.preview,
    files:[...base.files,...incoming.files], users:[...lib.users,...incoming.users],
    settings:{...base.settings, ...incoming.settings},
  }, [...(base.history?.files ?? []), ...(incoming.history?.files ?? [])],
     [...(lib.history?.users ?? []), ...(incoming.history?.users ?? [])])
}

function relativePath(file: File) {
  const path = (file.webkitRelativePath || file.name).replace(/\\/g, '/')
  check(!/^(?:\/|[a-z]:)|(?:^|\/)\.\.?(?:\/|$)/i.test(path), t('Invalid path','Недопустимый путь'))
  const match = path.match(/(?:^|\/)((?:Profiles(?:\/Lighting)?|Presets\/EQ|SpeakerEqConfigs)\/[^/]+|PresetConfig\.json)$/i)
  return match?.[1]
}

// All files are parsed and checked before the caller can persist the new snapshot.
export async function importFiles(lib: Library, files: File[], origin: Origin): Promise<Library> {
  check(files.length > 0 && files.length <= 8192, t('Select preset files','Выберите файлы пресетов'))
  const incoming = emptyLibrary()
  let size = 0
  let config = false
  for (const file of files) {
    const path = relativePath(file)
    const isConfig = /^user\.config$/i.test(file.name)
    if (!isConfig && !/\.json$/i.test(file.name) && !/^SpeakerEqConfigs\/[^/]+\.cfg$/i.test(path ?? '')) continue
    if (file.webkitRelativePath && !path && !isConfig) continue
    if (/^sbcommand_driver\.json$/i.test(file.name)) continue
    check(file.size <= 64 * 1024 * 1024 && (size += file.size) <= 64 * 1024 * 1024, t('The selected files exceed 64 MiB','Набор больше 64 МиБ'))
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (isConfig) {
      check(!config && bytes.length <= maxFile, t('Select one user.config file up to 4 MiB','Нужен один user.config до 4 МиБ'))
      config = true
      incoming.settings = xmlSettings(decode(bytes))
      continue
    }
    const obj = /\.json$/i.test(file.name) ? parse(decode(bytes)) : undefined
    if (obj?.format === 'sbx-library') {
      check(files.length === 1, t('Import the portable archive separately','Импортируйте переносимый архив отдельно'))
      return validated(merge(lib, await validated(obj)))
    }
    check(bytes.length <= maxFile, t('The file exceeds 4 MiB','Файл больше 4 МиБ'))
    const name = path ? checkedPath(path) : inferPath(file.name, object(obj))
    incoming.files.push({origin, path:name, data:pack(bytes), sha256:await digest(bytes)})
  }
  check(config || incoming.files.length, t('No compatible G6 profiles found','Совместимые профили G6 не найдены'))
  return validated(merge(lib, incoming))
}

export async function exportLibrary(lib: Library): Promise<Blob> {
  return new Blob([JSON.stringify(await validated(lib))], {type:'application/json'})
}

export async function addPreset(lib: Library, preset: Preset): Promise<Library> {
  const user = checkedUser(preset)
  return validated({...lib, users:[...lib.users, user]})
}

// Restore an entire source file, including opaque fields and sibling rows in PresetConfig.json.
// Re-run validation before promotion, keeping the displaced current revision in the same archive.
export async function restoreVersion(lib: Library, id: string): Promise<Library> {
  const safe = await validated(lib)
  const file = safe.history?.files.find(f => fileRevisionId(f) === id ||
    index(f).some(row=>fileRevisionId(f,row.preset.id)===id))
  if (file) return validated({...safe,files:[...safe.files,file]})
  const user = safe.history?.users.find(p => userRevisionId(p) === id)
  check(user, t('Previous version not found','Предыдущая версия не найдена'))
  return validated({...safe,users:[...safe.users,user.preset]})
}

export async function deletePreset(lib: Library, id: string): Promise<Library> {
  const safe = await validated(lib)
  const history = safe.history ?? {files:[],users:[]}
  if (history.users.some(row=>userRevisionId(row)===id)) {
    return withHistory(safe,history.files,history.users.filter(row=>userRevisionId(row)!==id))
  }
  check(safe.users.some(p => p.id === id), t('Only presets created in SBX Web can be deleted','Удалять можно только пресеты, созданные в веб-приложении'))
  const previous = history.users.filter(row=>row.preset.id===id).at(-1)
  const users = safe.users.filter(p => p.id !== id)
  if (previous) users.push(previous.preset)
  return withHistory({...safe,users},history.files,history.users.filter(row=>row!==previous))
}

// Read/write one transactional snapshot. Resolve only after commit (including quota checks).
function transact(write?: Library,expected?:number) {
  return new Promise<{revision:number,data:unknown}>((resolve, reject) => {
    const open = indexedDB.open('sbx-web-library', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('snapshots', write ? 'readwrite' : 'readonly')
        const store = tx.objectStore('snapshots')
        const revision = store.get('revision')
        const read = write ? undefined : store.get('current')
        let next = 0
        let conflict = false
        revision.onsuccess = () => {
          next = revision.result ?? 0
          if(!write)return
          if(expected!==undefined&&expected!==next){
            conflict=true
            tx.abort()
            return
          }
          store.put(write,'current')
          store.put(++next,'revision')
        }
        tx.oncomplete = () => resolve({revision:next,data:read?.result})
        tx.onabort = () => reject(conflict ?
          new Error(t('The library changed in another tab. Reload the page before saving.','Библиотека изменилась в другой вкладке. Обновите страницу перед сохранением.')) :
          tx.error || new Error(t('IndexedDB operation cancelled','Операция IndexedDB отменена')))
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
}

export async function loadLibrary(): Promise<Library> {
  const {data:stored} = await transact()
  return stored === undefined ? emptyLibrary() : validated(stored)
}

// Keep the revision outside exported data. A second tab cannot overwrite newer edits.
export async function openLibrary() {
  const {data,revision:initial} = await transact()
  let revision=initial
  return {
    library:data===undefined?emptyLibrary():await validated(data),
    async save(lib:Library){
      const expected=revision
      const result=await transact(await validated(lib),expected)
      revision=result.revision
    },
  }
}

export async function saveLibrary(lib: Library): Promise<void> {
  await transact(await validated(lib))
}
