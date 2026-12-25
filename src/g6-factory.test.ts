import {expect, it} from 'vitest'
import type {Preset} from './contracts'
import {availablePresets, builtins, creativePresets, isMicCurve, presetKey, presetName} from './presets'
import {orderSbx, Simulator, validate} from './device/model'
import {emptyLibrary, exportLibrary} from './library'

const get=(name:string)=>creativePresets.find(p=>p.id==='builtin-creative-'+name)!

it('keeps the Command catalogue separate from personal archives',async()=>{
  expect(creativePresets.filter(p=>p.kind==='eq')).toHaveLength(34)
  expect(creativePresets.filter(p=>p.kind==='sbx')).toHaveLength(22)
  expect(creativePresets.filter(isMicCurve)).toHaveLength(11)
  expect(new Set(builtins.map(p=>p.id)).size).toBe(75)
  expect(await (await exportLibrary(emptyLibrary())).text()).not.toContain('builtin-creative-')
  const original=get('eq-Fortnite')
  expect(original.headphones.eq31).toBe(2)
  expect(original.speakers.eq31).toBe(0)
  expect(get('sbx-Movie').headphones.crystalizerLevel).toBe(65)
  expect(get('sbx-Movie').speakers.crystalizerLevel).toBe(50)
  const personal:Preset={...original,source:'user',name:'My Fortnite'}
  expect(presetName(personal)).toBe('My Fortnite')
  expect(presetKey(personal)).not.toBe(presetKey(original))
  expect(availablePresets([personal])).toContain(original)
  const imported:Preset={...original,id:'factory:Presets/EQ/Fortnite.json',name:'Fortnite'}
  expect(availablePresets([imported])).not.toContain(original)
  expect(availablePresets([{...imported,speakers:{eq31:2}}])).toContain(original)
})

it('validates both outputs and applies each curve without filling missing bands',()=>{
  const partial=get('mic-Preset4')
  expect(partial.headphones.micBand5).toBeUndefined()
  for(const preset of creativePresets){
    for(const output of ['headphones','speakers'] as const){
      const params={...preset[output]}
      expect(params.direct??params.spdifDirect??params.output??params.micEq).toBeUndefined()
      if(preset.kind==='sbx'){
        expect(params.scout).toBe(0)
        delete params.scout // the UI never switches modes as part of a preset
      }
      expect(Object.keys(params)).toHaveLength(preset.kind==='eq'?11:preset.kind==='sbx'?12:preset===partial?7:8)
      const sim=new Simulator()
      sim.values.micBand5=1.5
      for(const [key,value] of orderSbx(validate(params)))sim.apply(key,value)
      expect(sim.values,preset.id).toMatchObject(params)
      if(preset===partial)expect(sim.values.micBand5).toBe(1.5)
    }
  }
})
