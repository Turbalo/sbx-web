import 'fake-indexeddb/auto'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, join} from 'node:path'
import {describe, expect, it} from 'vitest'
import {
  addPreset, deletePreset, emptyLibrary, exportLibrary, importFiles, listPresets,
  loadLibrary, openLibrary, restoreVersion, saveLibrary, selectedId,
} from './index'
import type {Preset} from '../contracts'
import {availablePresets, builtins, creativePresets, hz, isCreative, label, presetName, valueName} from '../presets'
import {language, setLanguage} from '../i18n'
import {origin} from '../LibraryView'
import {validate} from '../device/model'
import {voices} from '../codec/voices'
import schema from '../../docs/sbx-library.schema.json'

const file = (obj: unknown, name = 'profile.json') =>
  new File([typeof obj === 'string' ? obj : JSON.stringify(obj)], name)
const eq = (level = 0) => ({Id:'Flat', Product:'G6', Settings:['Speaker','Headphone'].map((Type,i) =>
  ({Type, Unit:'dB', PreAmp:-2, Bands:hz.map(Frequency => ({Frequency, Value:i ? level : -2.2}))}))})
const sbx = {Id:'Music', Name:'Музыка', Settings:[{Type:0, Surround:{Enable:true, Level:0.39}, Scout:{Enable:false}},
  {Type:1, Crystalizer:{Enable:false, Level:0.26999999}}]}
const user: Preset = {id:'my-id',name:'Мои настройки',kind:'eq',source:'user',headphones:{eq125:1},speakers:{eq125:-1}}

describe('Local profiles', () => {
  it('switches display names and history labels without changing user data or the exported archive', async () => {
    expect(language()).toBe('en')
    const deep = builtins.find(p => p.id === 'builtin-deep')!
    const originalName = deep.name
    const local = await importFiles(emptyLibrary(), [file(sbx)], 'factory')
    const custom = { ...user, id: deep.id, name: 'Мой бас' }
    const lib = await addPreset(await addPreset(local, custom), { ...custom, name: 'Мой бас 2' })
    const [imported, saved, previous] = listPresets(lib)
    const before = await (await exportLibrary(lib)).text()
    expect(presetName(deep)).toBe('Deep Bass')
    expect(presetName(imported)).toBe('Музыка')
    expect(presetName(saved)).toBe('Мой бас 2')
    expect(origin(saved)).toBe('My presets')
    expect(previous.name).toContain('Мой бас · previous version')
    expect(label.eq31).toBe('31 Hz')
    expect(valueName('eq31', 1.5)).toBe('+1.5 dB')
    try {
      setLanguage('ru')
      expect(presetName(deep)).toBe('Глубокий бас')
      expect(presetName(saved)).toBe('Мой бас 2')
      expect(origin(saved)).toBe('Мои')
      expect(previous.name).toContain('Мой бас · прежняя версия')
      expect(label.eq31).toBe('31 Гц')
      expect(valueName('eq31', 1.5)).toBe('+1,5 дБ')
      expect(await (await exportLibrary(lib)).text()).toBe(before)
    } finally {
      setLanguage('en')
    }
    expect(previous.name).toContain('previous version')
    expect(deep.name).toBe(originalName)
  })

  it('rejects stale writes from a second tab in a single IndexedDB transaction', async () => {
    const a=await openLibrary(), b=await openLibrary()
    await a.save(await addPreset(emptyLibrary(),user))
    await expect(b.save(emptyLibrary())).rejects.toThrow(/another tab/)
    expect((await loadLibrary()).users).toEqual([user])
    await a.save(emptyLibrary())
  })
  it('keeps the participant schema aligned with v1 paths and kind-specific controls', () => {
    const path = new RegExp(schema.$defs.file.properties.path.pattern)
    for (const name of ['Presets/EQ/Flat.json','Profiles/Музыка.json','Profiles/Lighting/Solo.json',
      'SpeakerEqConfigs/model.cfg','PresetConfig.json']) expect(path.test(name)).toBe(true)
    for (const name of ['Profiles/../secret.json','Profiles/..hidden.json','Profiles/private.exe',
      'C:/Profiles/file.json']) expect(path.test(name)).toBe(false)
    for (const group of ['eq','sbx','lighting','other'] as const) {
      for (const pattern of Object.keys(schema.$defs[group].patternProperties)) expect(new RegExp(pattern)).toBeDefined()
    }
    expect(schema.properties.version.const).toBe(emptyLibrary().version)
  })

  it('keeps factory and local IDs separate, finds selected branch and preserves the raw bytes', async () => {
    const raw = '\uFEFF' + JSON.stringify({...eq(5.70000029), Unknown:{x:[3]}}) + '\r\n'
    const base = await importFiles(emptyLibrary(), [file(eq())], 'factory')
    const result = await importFiles(base, [file(raw), file(sbx, 'Music.json')], 'local')
    result.settings.HPSelectedPresetId = 'Flat'
    expect(listPresets(result)).toHaveLength(3)
    expect(listPresets(base)).toHaveLength(1)
    const current = listPresets(result).find(p => p.id === selectedId(result,'eq',4))!
    expect(current.source).toBe('local')
    expect(current.headphones.eq31).toBe(5.70000029)
    expect(current.speakers.eq31).toBe(-2.2)
    expect(listPresets(result)[2].headphones).toEqual({scout:0,surround:1,surroundLevel:39})
    expect(listPresets(result)[2].speakers).toEqual({crystalizer:0,crystalizerLevel:27})
    expect(Buffer.from(result.files[1].data,'base64').toString()).toEqual(raw)
    const blob = await exportLibrary(result)
    const copy = await importFiles(emptyLibrary(), [new File([blob],'backup.json')], 'factory')
    expect(copy).toEqual(result)
  })

  it('keeps lighting, auxiliary presets and opaque speaker files', async () => {
    const rgb = {Id:1, Name:'Solo', Settings:[{Type:0, Pattern:3,ColorGroups:[{ColorLayers:[{Color:'#FF1234ab'}]}]}]}
    const cfg = Object.defineProperty(file('bytes','one.cfg'), 'webkitRelativePath',{value:'G6/SpeakerEqConfigs/one.cfg'})
    const library = await importFiles(emptyLibrary(), [file(rgb),cfg,
      file({VoiceEq:{Presets:[{Id:'P',Settings:{Common:{Bands:[{Frequency:5000,Value:4},{Frequency:1000,Value:1}]}}}]}}, 'PresetConfig.json')], 'local')
    expect(listPresets(library).map(p=>p.kind)).toEqual(['lighting','other'])
    expect(listPresets(library)[0].speakers.color).toEqual(0x1234ab)
    expect(listPresets(library)[1].speakers).toEqual({micBand6:1})
    expect(library.files).toHaveLength(3)
    expect(library.files[1].path).toBe('SpeakerEqConfigs/one.cfg')
  })

  it('rejects damaged archives, traversal and invalid parameters atomically', async () => {
    const base = await importFiles(emptyLibrary(),[file(eq())],'local')
    const corrupt = structuredClone(base)
    corrupt.files[0].data = btoa('modified')
    await expect(importFiles(base,[file(corrupt)],'local')).rejects.toThrow('SHA-256')
    await expect(importFiles(base,[file({...base,version:2})],'local')).rejects.toThrow()
    await expect(importFiles(base,[file({...base,settings:{token:'x'}})],'local')).rejects.toThrow()
    await expect(importFiles(base,[file(eq(),'../outside.json')],'local')).rejects.toThrow()
    expect(await importFiles(base,[file(eq()),file(eq())],'local')).toEqual(base)
    await expect(importFiles(base,[file(sbx),file(eq(13),'bad.json')],'local')).rejects.toThrow()
    await expect(addPreset(base,{...user,speakers:{direct:1}})).rejects.toThrow()
    expect(base.files).toHaveLength(1)
    expect(base.users).toHaveLength(0)
  })

  it('keeps byte-distinct originals behind a stable selection, even in one import', async () => {
    const raw = '\uFEFF' + JSON.stringify(eq(3)) + '\r\n'
    const base = await importFiles(emptyLibrary(),[file(raw)],'local')
    base.settings.SelectedEQPreset = 'Flat'
    const selected = selectedId(base,'eq',4)!
    const copy = await importFiles(base,[file(eq(3)),file(eq(4)),file(eq(4))],'local')
    expect(copy.files).toHaveLength(1)
    expect(copy.history?.files.map(e=>e.path)).toEqual([base.files[0].path,base.files[0].path])
    expect(listPresets(copy)).toHaveLength(3)
    expect(new Set(listPresets(copy).map(p=>p.id)).size).toBe(3)
    expect(selectedId(copy,'eq',4)).toBe(selected)
    expect(listPresets(copy)[0].headphones.eq31).toBe(4)
    const old = listPresets(copy)[1]
    expect(old.name).toContain('previous version')
    expect(old.id).toMatch(/^history:/)
    const archive = new File([await exportLibrary(copy)],'backup.json')
    const reloaded = await importFiles(emptyLibrary(),[archive],'factory')
    expect(reloaded).toEqual(copy)
    expect(await importFiles(reloaded,[archive],'local')).toEqual(copy)
    const restored = await restoreVersion(reloaded,old.id)
    expect(restored.files).toEqual(base.files)
    expect(selectedId(restored,'eq',4)).toBe(selected)
    expect(restored.history?.files).toHaveLength(2)
    expect(Buffer.from(restored.files[0].data,'base64').toString()).toEqual(raw)
    const same = await importFiles(restored,[file(eq(4))],'local')
    expect(listPresets(same)).toHaveLength(3)
    expect(same.files).toEqual(copy.files)
  })

  it('stores colliding web presets and their exact output variants without renaming originals', async () => {
    const original = {...user,headphones:{eq31:1,eq125:2}}
    const first = await addPreset(emptyLibrary(),original)
    expect(await addPreset(first,{...user,headphones:{eq125:2,eq31:1}})).toEqual(first)
    const update = {...user,speakers:{eq31:4}}
    const incoming = {...emptyLibrary(),users:[update]}
    const merged = await importFiles(first,[file(incoming)],'factory')
    const oldId = listPresets(merged)[1].id
    expect(merged.users).toEqual([update])
    expect(merged.history?.users[0].preset).toEqual(original)
    expect(await importFiles(merged,[file(incoming)],'local')).toEqual(merged)
    await saveLibrary(merged)
    const db = await loadLibrary()
    expect(db).toEqual(merged)
    const archived = new File([await exportLibrary(db)],'backup.json')
    const fromDisk = await importFiles(emptyLibrary(),[archived],'local')
    expect(fromDisk).toEqual(merged)
    const restored = await restoreVersion(fromDisk,oldId)
    expect(restored.users).toEqual([original])
    expect(restored.history?.users[0].preset).toEqual(update)
    expect((await deletePreset(merged,oldId)).history).toBeUndefined()
    expect(await deletePreset(merged,user.id)).toEqual(first)
    await expect(addPreset(first,{...user,id:'history:reserved'})).rejects.toThrow()
  })

  it('validates historical files and web versions before restoration', async () => {
    const base = await importFiles(emptyLibrary(),[file(eq(2)),file(eq(4))],'local')
    const broken = structuredClone(base)
    broken.history!.files[0].sha256 = '0'.repeat(64)
    await expect(exportLibrary(broken)).rejects.toThrow('SHA-256')
    await expect(restoreVersion(broken, listPresets(base)[1].id)).rejects.toThrow('SHA-256')
    await expect(importFiles(base,[file({...base,files:[]})],'local')).rejects.toThrow('no current file')
    const users = await addPreset(await addPreset(base,user),{...user,name:'Версия 2'})
    users.history!.users[0].preset.name = 'Иное имя'
    await expect(importFiles(base,[file(users)],'local')).rejects.toThrow('SHA-256')
  })

  it('discards preview originals and their history when importing the real files', async () => {
    const demo = {...await importFiles(emptyLibrary(),[file(eq(1)),file(eq(2))],'local'),preview:true}
    const preview = await addPreset(await addPreset(demo,user),{...user,name:'Версия 2'})
    const real = await importFiles(preview,[file(eq(3))],'local')
    expect(real.preview).toBe(false)
    expect(real.history?.files).toHaveLength(0)
    expect(real.history?.users).toEqual(preview.history?.users)
    expect(listPresets(real)).toHaveLength(3)
    await expect(importFiles(real,[file(preview)],'local')).rejects.toThrow('preview')
  })

  it('assembles VoiceFX by index and rejects unrecognised combinations before import', async () => {
    const voice = voices[0]
    const Bands = Object.values(voice.params).map((Value, Index) => ({Index,Value})).reverse()
    const source = () => file({VoiceFx:{Presets:[{Id:'known',Settings:{Common:{Bands}}}]}},'PresetConfig.json')
    const lib = await importFiles(emptyLibrary(),[source()],'factory')
    expect(listPresets(lib)[0].headphones).toEqual(voice.params)
    Bands[0].Value = 99999
    await expect(importFiles(lib,[source()],'factory')).rejects.toThrow()
  })

  it('commits user profiles transactionally and replaces preview originals only', async () => {
    const demo = await importFiles(emptyLibrary(),[file(sbx)],'local')
    const withUser = await addPreset({...demo,preview:true},user)
    const full = await importFiles(withUser,[file(eq())],'factory')
    expect(full.preview).toBe(false)
    expect(full.files).toHaveLength(1)
    expect(full.users).toEqual([user])
    await saveLibrary(full)
    expect(await loadLibrary()).toEqual(full)
    await expect(deletePreset(full,listPresets(full)[0].id)).rejects.toThrow()
    await saveLibrary(await deletePreset(full,user.id))
    expect((await loadLibrary()).users).toHaveLength(0)
  })
})

// Explicit opt-in. Use no snapshots, no persistent profiles in the repository and no profile logging.
it.skipIf(process.env.SBX_TEST_LOCAL !== '1')('compares local G6 backup to both source trees and checks preview', async () => {
  const folder = mkdtempSync(join(tmpdir(),'sbx-library-'))
  try {
    const archive = join(folder,'backup.json')
    const preview = join(folder,'preview.json')
    execFileSync('python',['scripts/collect-presets.py','--output',archive,'--preview',preview])
    const app = process.env.LOCALAPPDATA!
    const factory = join(process.env.PROGRAMDATA!, 'Creative','SBCommand','Product','G6')
    const local = readdirSync(join(app,'Creative')).map(x=>join(app,'Creative',x,'Product','G6')).find(existsSync)!
    const [backup, display] = await Promise.all([archive,preview].map(path=>
      importFiles(emptyLibrary(),[file(readFileSync(path,'utf8'),basename(path))],'local')))
    let manual = emptyLibrary()
    for (const origin of ['factory', 'local'] as const) {
      const root = origin === 'factory' ? factory : local
      const files = readdirSync(root, {recursive:true, encoding:'utf8'})
        .filter(name=>/\.(?:cfg|json)$/i.test(name))
        .map(name=>Object.defineProperty(new File([readFileSync(join(root,name))],basename(name)),
          'webkitRelativePath', {value:'G6/'+name.replace(/\\/g,'/')}))
      manual = await importFiles(manual,files,origin)
    }
    expect(manual.files.length).toBe(backup.files.length)
    // Compare each numeric projection with the independent Command importer,
    // including the inactive output. Never include personal data in a failure.
    const factoryRows=listPresets(manual).filter(p=>p.source==='factory')
    for(const preset of creativePresets){
      const name=(preset.kind==='other'?'VoiceEq · ':'')+preset.id.split('-').at(-1)
      const official=factoryRows.find(p=>p.kind===preset.kind&&p.name===name)
      expect(official?.headphones,preset.id).toEqual(preset.headphones)
      expect(official?.speakers,preset.id).toEqual(preset.speakers)
    }
    expect(availablePresets(factoryRows).filter(isCreative)).toHaveLength(0)
    const manualHashes = new Map(manual.files.map(f=>[f.origin+':'+f.path, f.sha256]))
    for (const f of backup.files) {
      const source = readFileSync(join(f.origin==='factory'?factory:local,f.path))
      expect(createHash('sha256').update(source).digest('hex') === f.sha256).toBe(true)
      expect(source.equals(Buffer.from(f.data,'base64'))).toBe(true)
      expect(manualHashes.get(f.origin+':'+f.path) === f.sha256).toBe(true)
    }
    expect(backup.history).toBeUndefined()
    const fields = new Set<string>(schema.properties.settings.propertyNames.enum)
    expect(Object.keys(backup.settings).every(key=>fields.has(key))).toBe(true)
    const paths = new RegExp(schema.$defs.file.properties.path.pattern)
    expect(backup.files.every(row=>paths.test(row.path))).toBe(true)
    for (const lib of [backup,display]) {
      for (const preset of listPresets(lib)) {
        validate(preset.headphones)
        validate(preset.speakers)
      }
      for (const out of [2,4] as const) for (const kind of ['eq','sbx'] as const) {
        const id = selectedId(lib,kind,out)
        expect(listPresets(lib).some(p=>p.id===id && p.source==='local')).toBe(true)
      }
    }
    for (const f of display.files) {
      const text = Buffer.from(f.data,'base64').toString('utf8').toLowerCase()
      expect(/filepath|image(large|small)|creatorname|[a-z]:\\\\|@/.test(text)).toBe(false)
      expect(text.includes(process.env.USERNAME!.toLowerCase())).toBe(false)
    }
    const copy = await importFiles(display,[new File([await exportLibrary(backup)],'full.json')],'local')
    expect(JSON.stringify(copy) === JSON.stringify(backup)).toBe(true)
    expect(listPresets(display).length).toBe(listPresets(backup).length)
    const recording = join(process.env.PUBLIC!,'Documents','Creative','KsMalc','VID_041E&PID_3256_Recording.xml')
    if (existsSync(recording)) {
      // Compare the two vendor formats without inferring a frequency from an XML slot.
      const xml = execFileSync('python',['-c',
        'import sys,json,xml.etree.ElementTree as ET; root=ET.parse(sys.argv[1]); ' +
        'preset=root.find(\'./MicEQ/Preset[@Name="Preset 04"]\'); ' +
        'print(json.dumps([[int(p.get("ParamId")),float(p.get("Value"))] for p in preset]))', recording],
        {encoding:'utf8'})
      const cfg = JSON.parse(readFileSync(join(factory,'PresetConfig.json'),'utf8').replace(/^\uFEFF/,''))
      const raw = cfg.VoiceEq.Presets.find((p:{Id:string})=>p.Id==='Preset4').Settings.Common.Bands
      expect(raw[4]).toMatchObject({Frequency:5000,Value:4})
      expect(JSON.parse(xml)).toEqual(raw.map((b:{Value:number},i:number)=>[i+2,b.Value]))
      const projected = listPresets(backup).find(p=>p.name==='VoiceEq · Preset4')!
      expect(Object.hasOwn(projected.headphones,'micBand5')).toBe(false)
      expect(Object.keys(projected.headphones)).toHaveLength(7)
    }
  } finally {
    rmSync(folder, {recursive:true, force:true})
  }
}, 30000)
