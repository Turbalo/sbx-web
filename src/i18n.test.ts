import {afterEach,expect,it} from 'vitest'
import {languages,setLanguage,t,type Language} from './i18n'
import {voices} from './codec/voices'
import {label,presetName} from './presets'
import type {Preset} from './contracts'

const files=import.meta.glob<Record<string,string>>('./locales/*.json',{eager:true,import:'default'})
const placeholders=(s:string)=>s.match(/\{\d+\}/g)?.sort()??[]
afterEach(()=>{setLanguage('en')})

it('keeps all additional languages complete with the same placeholders',()=>{
  const codes=Object.keys(languages).filter(code=>code!=='en'&&code!=='ru')
  const keys=Object.keys(files['./locales/es.json']).sort()
  expect(Object.keys(files)).toHaveLength(codes.length)
  for(const code of codes){
    const catalog=files['./locales/'+code+'.json']
    expect(Object.keys(catalog).sort()).toEqual(keys)
    for(const key of keys){
      expect(catalog[key].trim(),code+' '+key).not.toBe('')
      expect(placeholders(catalog[key]),code+' '+key).toEqual(placeholders(key))
    }
    for(const voice of voices)expect(catalog[voice.name]).toBeTruthy()
    setLanguage(code as Language)
    expect(label.micEq).toBe(catalog['Microphone EQ'])
    expect(t('Band {0}','Полоса {0}',5)).toBe(catalog['Band {0}'].replace('{0}','5'))
  }
})

it('keeps user preset names literal in all languages, including interpolated messages',()=>{
  const preset:Preset={id:'local-test',source:'user',kind:'eq',name:'Dynamic',headphones:{eq31:1.1},speakers:{}}
  for(const code of Object.keys(languages)){
    setLanguage(code as Language)
    expect(presetName(preset)).toBe(preset.name)
    const name='$& {1} <b>Studio</b>'
    const message=t('{0} leaves band {1} unchanged.','«{0}» не меняет полосу {1}.',name,5)
    expect(message).toContain(name)
    expect(message).toContain('5')
  }
})
