import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {expect, it} from 'vitest'
import {Equalizer} from './Equalizer'
import {db, dragGain, flat, hz, valueName} from './presets'
import {setLanguage} from './i18n'
import {emptyLibrary, exportLibrary, importFiles, listPresets} from './library'
import {createExtensionApi, createSimulator} from './device'

it('sets the 0.1 dB step on all ten playback faders and preamp and shows localized gains', () => {
  const render = () => renderToStaticMarkup(createElement(Equalizer, {
    values: {...flat, eq31: 4.1, preamp: -2.3}, allowed: () => true, set: () => {}, muted: false,
  }))
  const html = render()
  expect(html.match(/step="0\.1"/g)).toHaveLength(11)
  expect(html).toContain('aria-valuetext="+4.1 dB"')
  expect(html).toContain('aria-valuetext="-2.3 dB"')
  expect(db(0.000001)).toBe('0')
  expect(db(-0.000001)).toBe('0')
  expect(db(Math.fround(4.1))).toBe('+4.1')
  try {
    setLanguage('ru')
    expect(render()).toContain('aria-valuetext="+4,1 дБ"')
    expect(valueName('micBand7', -0.1)).toBe('-0,1 дБ')
    expect(valueName('preamp', 1.25)).toBe('+1,25 дБ')
  } finally {
    setLanguage('en')
  }
})

it('keeps gain formatting in sync with the selected locale', () => {
  try {
    for (const language of ['en','ru','de','fr','es','zh-CN','pt-BR'] as const) {
      setLanguage(language)
      const decimal=language==='en'||language==='zh-CN'?'.':','
      expect(db(Math.fround(4.1))).toBe('+4'+decimal+'1')
      expect(db(-0.1)).toBe('-0'+decimal+'1')
      expect(db(0)).toBe('0')
    }
  } finally {
    setLanguage('en')
  }
})

it('snaps graph gestures to tenths, preserves a resting point and clamps both ends', () => {
  expect(dragGain(1.25, 0.01)).toBe(1.25)
  expect(dragGain(4, 0.09)).toBe(4.1)
  expect(dragGain(-4, -0.09)).toBe(-4.1)
  expect(dragGain(0.2, -0.21)).toBe(0)
  expect(dragGain(11.9, 0.5)).toBe(12)
  expect(dragGain(-11.9, -0.5)).toBe(-12)
  for(let n=-120;n<=120;n++) expect(dragGain(0, n/10)).toBe(n/10)
})

it('preserves tenths and finer imported gains through archive and simulated playback', async () => {
  const Bands=hz.map((Frequency,i)=>({Frequency,Value:i===0 ? 5.70000029 : -0.1}))
  const eq={Id:'curve',Product:'G6',Settings:[{Type:'Headphone',PreAmp:-3.1,Bands}]}
  const mic={VoiceEq:{Presets:[{Id:'mic',Settings:{Common:{Bands:Bands.slice(0,8)}}}]}}
  const lib=await importFiles(emptyLibrary(),[
    new File([JSON.stringify(eq)],'curve.json'),
    new File([JSON.stringify(mic)],'PresetConfig.json'),
  ],'local')
  const archive=new File([await exportLibrary(lib)],'archive.json')
  const presets=listPresets(await importFiles(emptyLibrary(),[archive],'local'))
  const api=createExtensionApi(await createSimulator())
  for(const preset of presets)await api.apply(preset.headphones)
  expect(api.snapshot().values).toMatchObject({
    eq31:5.70000029,eq62:-0.1,preamp:-3.1,micBand1:5.70000029,micBand8:-0.1,
  })
})
