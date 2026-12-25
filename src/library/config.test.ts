// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { importFiles, emptyLibrary } from './index'
import { setLanguage } from '../i18n'

function readXml(xml: string) {
  const file = new File([xml],'user.config')
  if (!file.arrayBuffer) Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode(xml).buffer})
  return importFiles(emptyLibrary(), [file], 'local')
}

it('imports only the preset allowlist and leaves .NET values opaque', async () => {
  const result = await readXml(
    '<configuration><userSettings><Creative.Platform.Storage.ProductSettings.G6>' +
    '<setting name="HPSelectedProfileId" serializeAs="String"><value>A&amp;B</value></setting>' +
    '<setting name="LastAEStates" serializeAs="Binary"><value>AAEAAAD/</value></setting>' +
    '<setting name="Account" serializeAs="String"><value>unrelated</value></setting>' +
    '</Creative.Platform.Storage.ProductSettings.G6><Creative.Platform.Storage.UserSettings.UserSettings>' +
    '<setting name="LightingPresetId" serializeAs="Binary"><value>AQ==</value></setting>' +
    '<setting name="Token" serializeAs="String"><value>private</value></setting>' +
    '</Creative.Platform.Storage.UserSettings.UserSettings></userSettings></configuration>')
  expect(result.settings).toEqual({HPSelectedProfileId:'A&B',LastAEStates:'AAEAAAD/','global.LightingPresetId':'AQ=='})
  expect(result.files).toEqual([])
})

it('rejects unrecognised XML and DTDs', async () => {
  await expect(readXml('<other/>')).rejects.toThrow('Invalid XML')
  await expect(readXml('<!DOCTYPE x><configuration/>')).rejects.toThrow('DTD declarations')
  try {
    setLanguage('ru')
    await expect(readXml('<other/>')).rejects.toThrow('Повреждён XML')
    await expect(readXml('<!DOCTYPE x><configuration/>')).rejects.toThrow('DTD в user.config')
  } finally {
    setLanguage('en')
  }
})
