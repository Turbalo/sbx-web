// End-to-end tests of the compiled bundle. No operating system HID device is opened.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preview } from 'vite'

const browser = await chromium.launch({ channel: process.env.SBX_BROWSER || 'chrome', headless: true, args:['--mute-audio'] })
const failures = []
const policy = (await readFile('dist/_headers','utf8')).match(/^\/\*\r?\n[ \t]+Content-Security-Policy: (.+)$/m)?.[1]
// Downloads are forbidden by default, even during navigation and USB resets.
// Each explicit export click authorizes only one matching file on its own tab.
const expectedFile = new WeakMap()
let exportsChecked=0, unsolicited=0
function watchDownloads(page) {
  page.on('download', file=>{
    const expected=expectedFile.get(page)
    if (!expected?.test(file.suggestedFilename())) {
      unsolicited++
      failures.push('Unexpected browser download')
      return
    }
    expectedFile.delete(page)
    exportsChecked++
  })
}
async function explicitExport(page,name,pattern) {
  const trigger=button(page,name)
  await trigger.waitFor()
  assert.equal(unsolicited,0,'Download started before the export click')
  expectedFile.set(page,pattern)
  try {
    const [file]=await Promise.all([page.waitForEvent('download'),trigger.click()])
    assert.match(file.suggestedFilename(),pattern)
    assert.equal(expectedFile.has(page),false)
    return await readFile(await file.path())
  }finally{expectedFile.delete(page)}
}
const button = (page, name) => page.getByRole('button', {name, exact:true})
const setLanguage = (page,code) => page.locator('.languages select').selectOption(code)
const nav = (page, name) => page.locator('nav button').filter({hasText:name}).click()
const apply = page => button(page,'Применить').click()
const control = (page, name) => page.getByRole('switch',{name,exact:true})
const firstBand = page => page.getByRole('slider',{name:'31 Гц', exact:true})
const idle = page => page.locator('footer [role=switch]:enabled').waitFor()
const trace = page => page.evaluate(()=>window.sbxTrace)
const checked = async (page,name,expected) =>
  assert.equal(await control(page,name).getAttribute('aria-checked'),String(expected),name)
let server, url
async function openPage(records = null, language = 'ru') {
  const page = await browser.newPage({viewport:{width:1366,height:768},serviceWorkers:'block'})
  watchDownloads(page)
  page.context().on('page',watchDownloads)
  page.setDefaultTimeout(7500)
  page.on('pageerror', e=>failures.push(e.message))
  await page.exposeFunction('reportCspFailure', directive=>failures.push('CSP blocked '+directive))
  await page.addInitScript(()=>{
    document.addEventListener('securitypolicyviolation', event=>window.reportCspFailure(event.effectiveDirective))
  })
  await page.route('**/*', route=>{
    const request = new URL(route.request().url())
    if (request.origin === url) return route.continue()
    failures.push('Unexpected network destination')
    return route.abort()
  })
  // Always mask native HID before any application code, including on reload.
  // Demo and archive tests get an empty bus, with no chooser and no devices.
  await page.addInitScript(fakeUsb, records)
  // Existing workflows also exercise the Russian localization. Leave a fresh
  // profile untouched for the English default and persistence checks.
  if(language==='ru')await page.addInitScript(()=>localStorage.setItem('sbx-web:language:v1','ru'))
  const response=await page.goto(url)
  assert.equal(response.headers()['content-security-policy'],policy)
  await page.getByRole('slider',{name:language==='ru'?'31 Гц':'31 Hz',exact:true}).waitFor()
  await page.locator('.tools .btn:enabled').waitFor()
  return page
}
async function upload(page, file) {
  await button(page,'Импорт').click()
  await page.locator('dialog input[type=file]').first().setInputFiles(file)
  await button(page,'Сохранить библиотеку').click()
  await page.locator('dialog').waitFor({state:'hidden'})
}
async function download(page) {
  await button(page,'Экспорт').click()
  return explicitExport(page,'Скачать JSON',/^SBX-Web-G6-\d{4}-\d{2}-\d{2}\.json$/)
}

// Routine checks read the panel directly. Only the explicit export test saves a file.
async function readPanel(page) {
  const list=page.locator('details.readings')
  if(!await list.evaluate(el=>el.open))await list.locator('summary').click()
  const values=await list.locator('.row .mono').allTextContents()
  assert.equal(values.length,58)
  assert.ok(values.every(value=>value&&value!=='—'))
  return values
}

async function languages(){
  const page=await openPage(null,'en')
  const lang=()=>page.locator('html').getAttribute('lang')
  const english=async()=>{
    const labels=await page.evaluate(()=>[
      document.title,document.body.innerText.replace('Русский',''),
      ...Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]'))
        .filter(el=>el.lang!=='ru').flatMap(el=>['title','aria-label','placeholder'].map(attr=>el.getAttribute(attr)||''))
    ])
    assert.deepEqual(labels.filter(s=>/[а-яё]/i.test(s)).map(s=>s.split('\n').find(line=>/[а-яё]/i.test(line))),[])
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
  }
  assert.equal(await lang(),'en')
  assert.equal(await page.locator('.languages select').inputValue(),'en')
  assert.match(await button(page,'Choose preset').innerText(),/Dynamic/)
  await button(page,'Save preset').click()
  await page.getByPlaceholder('My preset').fill('Language test')
  await button(page,'Save').click()
  await page.locator('dialog').waitFor({state:'hidden'})
  for(const section of ['Equalizer','SBX','Scout Mode','Playback','Microphone','Decoder','Lighting','Presets','Device']){
    await nav(page,section)
    await english()
    if(section==='Microphone'){
      await button(page,'Voice & EQ').click()
      await english()
    }
    if(section==='Presets'){
      for(const action of ['Import','Export']){
        await button(page,action).click()
        await page.locator('dialog').waitFor()
        await english()
        await button(page,'Close').click()
      }
    }
  }
  await nav(page,'Equalizer')
  for(const action of ['Choose preset','Save preset']){
    await button(page,action).click()
    await english()
    await button(page,'Close').click()
  }
  await page.locator('footer [role=switch]').click()
  const band=page.getByRole('slider',{name:'31 Hz',exact:true})
  await band.press('ArrowUp')
  const draft=await band.inputValue()
  assert.equal(draft,'4.1')
  for (const code of ['de','es','fr','pt-BR','zh-CN']){
    await setLanguage(page,code)
    assert.equal(await lang(),code)
    assert.equal(await band.inputValue(),draft)
    const messages=JSON.parse(await readFile('src/locales/'+code+'.json','utf8'))
    assert.equal(await page.locator('h1').innerText(),messages.Equalizer)
    assert.equal(await page.locator('.picker span').innerText(),messages.Custom)
    assert.equal(await band.getAttribute('aria-valuetext'),code==='zh-CN'?'+4.1 dB':'+4,1 dB')
    await nav(page,'SBX')
    assert.equal(await page.locator('.effect').count(),5)
    await page.locator('nav button').first().click()
  }
  await setLanguage(page,'ru')
  assert.equal(await lang(),'ru')
  assert.equal(await firstBand(page).inputValue(),draft)
  await button(page,'Отменить').click()
  await page.reload()
  await firstBand(page).waitFor()
  assert.equal(await lang(),'ru')
  await page.setViewportSize({width:390,height:844})
  await button(page,'Меню').click()
  await setLanguage(page,'en')
  // The drawer covers the centre of the full-screen backdrop on phones.
  await button(page,'Close menu').click({position:{x:365,y:120}})
  await page.reload()
  await band.waitFor()
  assert.equal(await lang(),'en')
  await english()
  assert.equal((await trace(page)).sets,0)
  await page.close()
  console.log('OK  Seven UI languages, English default, persistence, localized decimals and unsaved edits')
}

async function soundTest(){
  const page=await openPage(null,'en')
  const before=await trace(page)
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/sample-'))),false)
  for(const action of ['stop','escape','drawer']){
    if(action==='drawer'){
      await page.setViewportSize({width:320,height:620})
      await button(page,'Menu').click()
    }
    await button(page,'Test Sound').click()
    const video=page.locator('.device-art video')
    assert.equal(await page.locator('dialog').count(),0)
    await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.05)
    assert.equal(await video.evaluate(v=>v.volume),.5)
    assert.ok(await video.evaluate(v=>v.duration>19 && v.currentSrc.startsWith('data:video/webm;base64,')))
    await button(page,'Pause').click()
    assert.ok(await video.evaluate(v=>v.paused))
    await button(page,'Mute').click()
    assert.ok(await video.evaluate(v=>v.muted))
    await button(page,'Play').click()
    await video.evaluate(v=>{window.testPlayer=v})
    if(action==='stop')await button(page,'Stop').click()
    if(action==='escape')await page.keyboard.press('Escape')
    if(action==='drawer')await page.mouse.click(298,300)
    await video.waitFor({state:'detached'})
    await page.waitForFunction(()=>window.testPlayer.paused&&!window.testPlayer.hasAttribute('src'))
    assert.equal(await page.locator('.device-art img').count(),1)
    assert.equal(page.context().pages().length,1)
  }
  assert.deepEqual(await trace(page),before)
  await page.close()
  console.log('OK  Inline sound test, lazy load, 50% volume, Stop, Escape and mobile dismissal')
}

async function factoryPresets(){
  const page=await openPage(null,'en')
  const pickFactory=async (name,count)=>{
    await button(page,'Choose preset').click()
    const factory=page.locator('.pick-list button').filter({hasText:'Creative G6'})
    assert.equal(await factory.count(),count)
    await factory.filter({hasText:name}).click()
    await idle(page)
    assert.equal(await page.locator('[role=alert]').count(),0)
  }
  await pickFactory('Fortnite',34)
  assert.equal(await page.getByRole('slider',{name:'31 Hz',exact:true}).inputValue(),'2')
  await nav(page,'SBX')
  await pickFactory('Movie',22)
  assert.match(await button(page,'Choose preset').innerText(),/Movie/)
  await nav(page,'Microphone')
  await button(page,'Voice & EQ').click()
  const mic=page.getByRole('combobox',{name:'Microphone preset'})
  assert.equal(await mic.locator('option:not([value=""])').count(),11)
  const fifth=page.getByRole('slider',{name:'500 Hz',exact:true})
  await mic.selectOption('factory:builtin-creative-mic-Preset1')
  await idle(page)
  assert.equal(await page.locator('.mic-partial').count(),0)
  assert.equal(await fifth.inputValue(),'3')
  await mic.selectOption('factory:builtin-creative-mic-Preset4')
  await idle(page)
  assert.equal(await fifth.inputValue(),'3')
  assert.match(await page.locator('.mic-partial').innerText(),/band 5 unchanged/)
  assert.equal(await page.getByRole('slider',{name:'62 Hz',exact:true}).inputValue(),'-5')
  assert.equal(await page.locator('.mic-graph-band i').count(),8)
  await fifth.press('ArrowUp')
  await idle(page)
  assert.equal(await fifth.inputValue(),'3.1')
  assert.equal(await mic.inputValue(),'')
  assert.equal(await page.locator('.mic-bands input[step="0.1"]').count(),8)
  await button(page,'500 Hz').click()
  assert.match(await page.locator('.mic-guide p').innerText(),/box/)
  await button(page,'Increase 500 Hz by 0.1 dB').click()
  await idle(page)
  assert.equal(await fifth.inputValue(),'3.2')
  const dot=page.locator('.mic-graph-band i').nth(4)
  await dot.scrollIntoViewIfNeeded()
  const box=await dot.boundingBox()
  const height=await page.locator('.mic-graph-plot').evaluate(el=>el.getBoundingClientRect().height)
  const x=box.x+box.width/2, y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x,y+height/8,{steps:5})
  await page.mouse.up()
  await idle(page)
  assert.ok(Math.abs(Number(await fifth.inputValue())-.2)<.16)
  await button(page,'Restore previous').click()
  await idle(page)
  assert.equal(await fifth.inputValue(),'3.2')
  await nav(page,'Presets')
  assert.equal(await page.locator('.record').count(),75)
  await page.locator('.chips button').filter({hasText:'Mic EQ'}).click()
  assert.equal(await page.locator('.record').count(),11)
  assert.equal((await trace(page)).requests,0)
  await page.close()
  console.log('OK  Creative G6 playback, SBX and mic curves, band 5 preservation, manual override')
}

async function demo() {
  const page=await openPage()
  const band=firstBand(page)
  await checked(page,'Применять сразу',true)
  assert.equal(await button(page,'Применить').count(),0)
  assert.equal((await trace(page)).opens,0)
  assert.equal(await band.inputValue(),'4')
  assert.equal(await page.locator('.eq-grid input[step="0.1"]').count(),11)
  const preamp=page.getByRole('slider',{name:'Предусиление',exact:true})
  await preamp.focus()
  await button(page,'Прибавить Предусиление на 0,1 дБ').click()
  await idle(page)
  assert.equal(await preamp.inputValue(),'-2.9')
  await button(page,'Убавить Предусиление на 0,1 дБ').click()
  await idle(page)
  assert.equal(await preamp.inputValue(),'-3')
  // Drag one graph point for a full gesture. The fader follows the graph and
  // undo must restore the value at pointerdown, not the previous animation frame.
  const dot=await page.locator('.plot-dot').first().boundingBox()
  const graph=await page.locator('.plot').boundingBox()
  const x=dot.x+dot.width/2, y=dot.y+dot.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x,y+graph.height/4,{steps:16})
  await page.mouse.up()
  await idle(page)
  assert.ok(Math.abs(Number(await band.inputValue())+2)<.16)
  await button(page,'Вернуть прежние').click()
  await idle(page)
  assert.equal(await band.inputValue(),'4')
  await band.press('ArrowUp')
  await idle(page)
  assert.equal(await band.inputValue(),'4.1')
  await button(page,'Сохранить пресет').click()
  await page.getByPlaceholder('Мой пресет').fill('Roundtrip EQ')
  await button(page,'Сохранить').click()
  await page.locator('dialog').waitFor({state:'hidden'})
  await button(page,'Вернуть прежние').click()
  await idle(page)
  assert.equal(await band.inputValue(),'4')
  await page.reload()
  await page.locator('.tools .btn:enabled').waitFor()
  await button(page,'Выбрать пресет').click()
  await page.locator('.pick-list button').filter({hasText:'Глубокий бас'}).click()
  await idle(page)
  assert.equal(await band.inputValue(),'5')
  assert.equal(await page.getByRole('slider',{name:'62 Гц',exact:true}).inputValue(),'4')
  await button(page,'Выбрать пресет').click()
  await page.locator('.pick-list button').filter({hasText:'Roundtrip EQ'}).click()
  await idle(page)
  assert.equal(await band.inputValue(),'4.1')
  await control(page,'Direct Mode').click()
  await idle(page)
  assert.equal(await band.isDisabled(),true)
  await control(page,'Direct Mode').click()
  await idle(page)
  assert.equal(await band.isEnabled(),true)
  await nav(page,'SBX')
  await control(page,'Bass').click()
  await idle(page)
  assert.equal(await control(page,'Bass').getAttribute('aria-checked'),'true')
  await nav(page,'Микрофон')
  await button(page,'Голос и EQ').click()
  await page.getByLabel('Пресет голоса').selectOption({index:2})
  await idle(page)
  assert.equal(await page.getByLabel('Пресет голоса').evaluate(el=>el.selectedIndex),2)
  assert.equal((await trace(page)).requests,0)
  assert.equal(await page.locator('[role=alert]').count(),0)
  await nav(page,'Пресеты')
  const buffer=await download(page)
  const fresh=await openPage()
  await nav(fresh,'Пресеты')
  await upload(fresh,{name:'demo.json',mimeType:'application/json',buffer})
  await fresh.getByText('Roundtrip EQ',{exact:true}).waitFor()
  assert.deepEqual(JSON.parse(await download(fresh)),JSON.parse(buffer))
  const newer = JSON.parse(buffer)
  newer.users[0].headphones.eq31=7
  await upload(fresh,{name:'newer.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(newer))})
  await button(fresh,'Восстановить версию').click()
  await button(fresh,'Восстановить').click()
  await fresh.locator('dialog').waitFor({state:'hidden'})
  const restored=JSON.parse(await download(fresh))
  assert.equal(restored.users[0].headphones.eq31,4.1)
  assert.equal(restored.history.users[0].preset.headphones.eq31,7)
  await fresh.close()
  console.log('OK  Live EQ graph drag, gesture undo, presets, Direct, SBX, Voice Morph, archive and version history')
  for(const width of [1366,768,390]){
    await page.setViewportSize({width,height:844})
    for(const name of ['Эквалайзер','SBX','Scout Mode','Воспроизведение','Микрофон','Декодер','Подсветка','Устройство','Пресеты']){
      if (await button(page,'Меню').isVisible()) await button(page,'Меню').click()
      await nav(page,name)
      await page.getByRole('heading',{name,exact:true,level:1}).waitFor()
      assert.equal(await page.evaluate(()=>[document.documentElement,document.querySelector('main')].every(el=>el.scrollWidth<=el.clientWidth+1)),true,'Overflow '+width+' '+name)
    }
  }
  await page.close()
  console.log('OK  9 panels at 1366, 768 and 390 px')
}

async function channelLayout(){
  const page=await openPage()
  await nav(page,'Пресеты')
  const config='<configuration><userSettings><Creative.Platform.Storage.ProductSettings.G6>'+
    '<setting name="SelectedHeadphoneChannelMask" serializeAs="String"><value>1599</value></setting>'+
    '<setting name="SelectedSpeakerChannelMask" serializeAs="String"><value>63</value></setting>'+
    '</Creative.Platform.Storage.ProductSettings.G6></userSettings></configuration>'
  await upload(page,{name:'user.config',mimeType:'application/xml',buffer:Buffer.from(config)})
  await nav(page,'Воспроизведение')
  const panel=page.locator('.channel-layout')
  const saved=panel.locator('.saved-layout')
  assert.match(await saved.innerText(),/Наушники · Virtual 7\.1/)
  const initial=await trace(page)
  await button(page,'Проверить каналы').click()
  await panel.getByText(/Максимум каналов в браузере · \d+|Не удалось узнать число каналов/).waitFor()
  await panel.locator('summary').click()
  assert.equal(await panel.getByText(/Linux · GNOME/).isVisible(),true)
  assert.deepEqual(await trace(page),initial)
  await button(page,'Колонки').first().click()
  await idle(page)
  assert.match(await saved.innerText(),/Колонки · Virtual 5\.1/)
  assert.equal(await panel.getByRole('status').innerText(),'Выход браузера')
  await control(page,'Direct Mode').first().click()
  await idle(page)
  assert.equal(await saved.count(),0)
  await page.close()
  console.log('OK  Imported channel layouts, silent browser check, output changes and missing masks')
}

async function panels(){
  const page=await openPage()
  const toggle=async (name,expected)=>{
    await control(page,name).click()
    await idle(page)
    await checked(page,name,expected)
    assert.equal(await page.locator('[role=alert]').count(),0,name)
  }
  const select=async (name,value)=>{
    const el=page.getByRole('combobox',{name,exact:true})
    await el.selectOption(String(value))
    await idle(page)
    assert.equal(await el.inputValue(),String(value))
  }
  await nav(page,'Scout Mode')
  await toggle('Scout Mode',true)
  await nav(page,'Эквалайзер')
  assert.equal(await firstBand(page).isDisabled(),true)
  await nav(page,'Scout Mode')
  await toggle('Scout Mode',false)
  await nav(page,'Воспроизведение')
  await button(page,'Колонки').first().click()
  await idle(page)
  await toggle('S/PDIF Direct',true)
  await toggle('S/PDIF Direct',false)
  await toggle('Виртуализация на Line Out',true)
  await control(page,'Direct Mode').first().click()
  await idle(page)
  await select('Фильтр ЦАП',4)
  await control(page,'Direct Mode').first().click()
  await idle(page)
  await button(page,'Наушники').first().click()
  await idle(page)
  await nav(page,'Микрофон')
  await select('Усиление микрофона',10)
  await toggle('Шумоподавление',true)
  await toggle('Smart Volume микрофона',true)
  await toggle('Эхоподавление',true)
  await button(page,'Голос и EQ').click()
  await toggle('Эквалайзер микрофона',true)
  for(const name of ['31 Гц','62 Гц','125 Гц','250 Гц','500 Гц','1 кГц','2 кГц','4 кГц']){
    const slider=page.getByRole('slider',{name,exact:true})
    await slider.press('ArrowDown')
    await idle(page)
    assert.equal(await slider.inputValue(),'-0.1')
  }
  await toggle('Изменение голоса',true)
  const voice=page.getByLabel('Пресет голоса')
  for(let index=1;index<=18;index++){
    await voice.selectOption({index})
    await idle(page)
    assert.equal(await voice.evaluate(el=>el.selectedIndex),index)
  }
  await nav(page,'Декодер')
  for(const mode of [2,3,1])await select('Режим декодера',mode)
  await nav(page,'Подсветка')
  await toggle('Подсветка кольца',false)
  await button(page,'#60e781').click()
  await idle(page)
  assert.equal(await page.getByLabel('Цвет',{exact:true}).inputValue(),'#60e781')
  await nav(page,'SBX')
  for(const name of ['Bass','Dialog+','Smart Volume'])await toggle(name,true)
  await select('Режим Smart Volume',2)
  await toggle('SBX',false)
  await button(page,'Вернуть прежние').click()
  await idle(page)
  for(const name of ['Bass','Surround','Crystalizer','Dialog+','Smart Volume','SBX'])await checked(page,name,true)
  assert.equal((await trace(page)).sets,0)
  assert.equal(await page.locator('[role=alert]').count(),0)
  await page.close()
  console.log('OK  Simulator controls: Scout, outputs, S/PDIF, DAC, mic, 8 bands, 18 voices, decoder, RGB, SBX undo')
}

// Only the test browser context sees this in-memory card.
function fakeUsb(records) {
  const trace = window.sbxTrace = {
    requests:0,scans:0,opens:0,closes:0,reads:0,sets:0,led:0,readback:false,eq:[],unknown:[],
  }
  const bus = new EventTarget()
  Object.defineProperty(navigator,'hid',{value:bus})
  bus.getDevices = async()=>{trace.scans++;return []}
  bus.requestDevice = async()=>{trace.requests++;return []}
  if (!records) return
  const permission='smoke:fake-hid-permission'
  // The panel may reload. Only this isolated test context keeps the fake grant.
  let granted=sessionStorage.getItem(permission)==='yes'
  let present=true
  const table = new Map(records)
  table.set('5a390101','5a39050100400004') // DSP active for fader tests
  table.set('5a1103019609','5a1108010096090000803f')
  // The reference capture omitted Voice Morph. Provide the neutral preset.
  const neutral=[400,1400,2000,1,1,1,0,0]
  const reports = [{reportId:0,items:[{reportSize:8,reportCount:64}]}]
  const card = Object.assign(new EventTarget(),{
    vendorId:0x041e,productId:0x3256,opened:false,
    collections:[{usagePage:0xff00,usage:1,inputReports:reports,outputReports:reports}],
    async open(){
      if(!granted||this.opened)throw Error('Fake HID open without grant or already open')
      this.opened=true
      trace.opens++
    },
    async close(){this.opened=false;trace.closes++},
    async sendReport(id,report){
      if (!this.opened || id!==0 || report.length!==64) throw Error('Invalid HID envelope')
      const key=Array.from(report.slice(0,3+report[2]),v=>v.toString(16).padStart(2,'0')).join('')
      let hex=table.get(key)
      if(/^5a3a02060[01]$/.test(key)){
        trace.sets++
        trace.led=report[4]
        trace.readback=false
        hex='5a020a3a00'
      }else if(/^5a390300050[01]$/.test(key)){
        trace.sets++
        table.set('5a390101',report[5]?'5a39050120400004':'5a39050100400004')
        window.sbxDetach()
        setTimeout(window.sbxAttach,150)
        return
      }else if(/^5a120701960b[0-9a-f]{8}$/.test(key)){
        trace.sets++
        trace.eq.push(new DataView(report.buffer,report.byteOffset).getFloat32(6,true))
        table.set('5a110301960b','5a11080100960b'+key.slice(-8))
        hex='5a020a1200'
      }else{
        trace.reads++
        if(key==='5a3a0107'){
          hex='5a3a02070'+trace.led
          if(trace.sets)trace.readback=true
        }else if(key==='5a260308ffff')hex='5a260b08ffff01'
        else if(key==='5a3a0110')hex='5a3a021001'
        else if(key==='5a3c020100')hex='5a3c0401000200'
        else if(key==='5a3a060b0100010101')hex='5a3a090b01000101ff0099dd'
        else if(key.startsWith('5a110301')&&!hex)hex='5a11080100'+key.slice(8)
        else if(!hex){trace.unknown.push(key);hex='5a020a'+key.slice(2,4)+'03'}
      }
      const data=new Uint8Array(64)
      data.set(hex.match(/../g).map(n=>parseInt(n,16)))
      if(key.startsWith('5a11030195')&&report[5]>=11&&report[5]<=18){
        new DataView(data.buffer).setFloat32(7,neutral[report[5]-11],true)
      }
      this.dispatchEvent(Object.assign(new Event('inputreport'),{device:this,reportId:0,data:new DataView(data.buffer)}))
    },
  })
  bus.requestDevice=async()=>{
    trace.requests++
    granted=true
    sessionStorage.setItem(permission,'yes')
    return [card]
  }
  bus.getDevices=async()=>{trace.scans++;return granted&&present?[card]:[]}
  window.sbxDetach=()=>{
    present=false;card.opened=false
    bus.dispatchEvent(Object.assign(new Event('disconnect'),{device:card}))
  }
  window.sbxAttach=()=>{
    present=true
    bus.dispatchEvent(Object.assign(new Event('connect'),{device:card}))
  }
}

async function hotplug(){
  const page=await openPage(JSON.parse(await readFile('protocol/fixtures/status.json','utf8')))
  await page.locator('header .connection button.primary').click()
  await page.locator('.status.live').waitFor()
  // Remove the card while the first fader target is still waiting in the queue.
  await firstBand(page).evaluate(input=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2')
    input.dispatchEvent(new Event('input',{bubbles:true}))
    window.sbxDetach()
  })
  await page.locator('.banner').filter({hasText:'HDMI'}).waitFor()
  await page.evaluate(()=>window.sbxAttach())
  await page.locator('.status.live').waitFor()
  assert.equal((await trace(page)).sets,0)
  assert.equal((await trace(page)).opens,2)
  assert.equal(await firstBand(page).inputValue(),'0')
  for(const [i,expected] of [true,false].entries()){
    await control(page,'Direct Mode').click()
    await page.locator('.status.syncing').waitFor()
    await page.locator('.status.live').waitFor({timeout:12000})
    await idle(page)
    await checked(page,'Direct Mode',expected)
    const t=await trace(page)
    assert.equal(t.sets,i+1)
    assert.equal(t.opens,i+3)
    assert.equal(t.requests,1)
    assert.deepEqual(t.unknown,[])
    assert.equal(await firstBand(page).isDisabled(),expected)
    assert.equal(await page.locator('[role="alert"]').count(),0)
  }
  await page.close()
  console.log('OK  Unplug discards a pending edit, Direct reopens USB in both directions without repeated SET')
}

async function hid() {
  const page=await openPage(JSON.parse(await readFile('protocol/fixtures/status.json','utf8')))
  const before=await trace(page)
  assert.ok(before.scans>0)
  assert.equal(before.opens,0)
  assert.equal(before.requests,0)
  await page.locator('footer .demo-pill').waitFor()
  await page.locator('header .connection button.primary').click()
  await page.locator('.status.live').waitFor({timeout:15000})
  const connected=await trace(page)
  await setLanguage(page,'en')
  await page.getByRole('heading',{name:'Equalizer',exact:true}).waitFor()
  for(const code of ['de','es','fr','pt-BR','zh-CN','ru'])await setLanguage(page,code)
  assert.deepEqual(await trace(page),connected,'Switching language should cause no USB traffic')
  assert.equal((await trace(page)).requests,1)
  assert.equal((await trace(page)).opens,1)
  assert.equal((await trace(page)).sets,0)
  await page.reload()
  await page.locator('.status.live').waitFor()
  const auto=await trace(page)
  assert.equal(auto.requests,0)
  assert.equal(auto.opens,1)
  assert.equal(auto.sets,0)
  await nav(page,'Устройство')
  for(const name of ['Мгновенная запись','Автоподключение','Переподключение после Direct']){
    await checked(page,name,true)
  }
  await page.getByText('2.1.250903.1324',{exact:true}).filter({visible:true}).waitFor()
  const baseline=await readPanel(page)
  for(let i=0;i<3;i++){
    await button(page,'Перечитать').click()
    await page.locator('.status.live').waitFor()
    await idle(page)
    assert.deepEqual(await readPanel(page),baseline)
  }
  assert.equal(unsolicited,0,'Reading G6 must not trigger a download')
  const report=JSON.parse(await explicitExport(page,'Снимок JSON',/^SBX-G6-[0-9TZ.-]+\.json$/))
  assert.equal(report.values.firmware,'2.1.250903.1324')
  assert.equal(report.demo,false)
  assert.deepEqual(report.missing,[])
  await nav(page,'Эквалайзер')
  const band=firstBand(page)
  assert.equal(await band.inputValue(),'0')
  // Deliver a complete burst in one task so its timing is independent of machine load.
  await band.evaluate(input=>{
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
    for (const gain of [0.1,1,1.5,2,1.5,1,-0.5,-1,-1.7]) {
      set.call(input,String(gain))
      input.dispatchEvent(new Event('input',{bubbles:true}))
    }
  })
  await idle(page)
  await page.locator('footer .apply-info').filter({hasText:'Подтверждено G6'}).waitFor()
  assert.deepEqual((await trace(page)).eq,[Math.fround(-1.7)])
  assert.equal(await band.inputValue(),'-1.7')
  await nav(page,'Подсветка')
  const toggle=control(page,'Подсветка логотипа')
  await toggle.click()
  await idle(page)
  await checked(page,'Подсветка логотипа',true)
  const live=await trace(page)
  assert.equal(live.sets,2)
  assert.equal(live.led,1)
  assert.equal(live.readback,true)
  assert.equal(await page.locator('dialog').count(),0)
  await control(page,'Применять сразу').click()
  await checked(page,'Применять сразу',false)
  await toggle.click()
  await button(page,'Отменить').click()
  await checked(page,'Подсветка логотипа',true)
  assert.equal((await trace(page)).sets,2)
  await toggle.click()
  await apply(page)
  await button(page,'Записать на G6').waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await trace(page)).sets,2)
  await apply(page)
  await button(page,'Записать на G6').click()
  await button(page,'Вернуть прежние').waitFor()
  await page.getByText('Карта подтвердила изменения').waitFor()
  const manual=await trace(page)
  assert.equal(manual.sets,3)
  assert.equal(manual.led,0)
  assert.equal(manual.readback,true)
  assert.ok(manual.reads>45)
  assert.deepEqual(manual.unknown,[])
  await nav(page,'Устройство')
  await checked(page,'Мгновенная запись',false)
  await control(page,'Переподключение после Direct').click()
  await page.locator('header .connection button.connected').click()
  await page.locator('header .connection button.primary').waitFor()
  await page.evaluate(()=>window.sbxAttach())
  // The application's USB attach handler debounces events for 420 ms.
  await page.waitForTimeout(600)
  const paused=await trace(page)
  assert.equal(paused.closes,1)
  assert.equal(paused.opens,1)
  assert.equal(paused.requests,0)
  await page.reload()
  await page.locator('footer .demo-pill').waitFor()
  assert.equal((await trace(page)).opens,0)
  await nav(page,'Устройство')
  await checked(page,'Мгновенная запись',false)
  await checked(page,'Переподключение после Direct',false)
  await checked(page,'Автоподключение',true)
  await control(page,'Автоподключение').click()
  await page.reload()
  await page.locator('footer .demo-pill').waitFor()
  await nav(page,'Устройство')
  await checked(page,'Автоподключение',false)
  assert.equal((await trace(page)).scans,0)
  await control(page,'Автоподключение').click()
  await page.reload()
  await page.locator('.status.live').waitFor()
  await checked(page,'Применять сразу',false)
  const resumed=await trace(page)
  assert.equal(resumed.opens,1)
  assert.equal(resumed.requests,0)
  assert.equal(resumed.sets,0)
  assert.deepEqual(resumed.unknown,[])
  await page.close()
  console.log('OK  Fake HID chooser, silent auto-connect, EQ burst, live LED, manual cancel and confirm, pause, saved preferences')
}

async function local() {
  const path=join(process.env.LOCALAPPDATA,'SBX-Web','G6-backup.json')
  const before=JSON.parse(await readFile(path,'utf8'))
  const page=await openPage()
  await nav(page,'Пресеты')
  await upload(page,path)
  const total=await page.locator('.record').count()
  await page.reload()
  await nav(page,'Пресеты')
  await page.locator('.record').nth(total-1).waitFor()
  const after=JSON.parse(await download(page))
  // Do not print the contents of private files even if the assertion fails.
  assert.equal(after.preview,false)
  assert.ok(after.files.length===before.files.length && before.files.every((f,i)=>
    ['origin','path','data','sha256'].every(k=>after.files[i][k]===f[k])))
  assert.ok(JSON.stringify(before.settings)===JSON.stringify(after.settings))
  assert.ok(total>before.files.length)
  const labels=await page.getByText(/Выбран в Command/).count()
  assert.ok(labels>0)
  await button(page,'Сравнить версии').first().click()
  await page.getByRole('heading',{name:'Наушники'}).waitFor()
  await page.getByRole('heading',{name:'Колонки'}).waitFor()
  await page.keyboard.press('Escape')
  await page.close()
  console.log('OK  local original files:',before.files.length,'settings:',Object.keys(before.settings).length,'UI records:',total,'selections:',labels)
}

try{
  assert.ok(policy,'Missing global Pages CSP')
  assert.match(policy,/script-src 'self' 'wasm-unsafe-eval';/)
  assert.match(policy,/connect-src 'self';/)
  assert.doesNotMatch(policy,/'unsafe-inline'|'unsafe-eval'/)
  server = await preview({preview:{host:'127.0.0.1',port:0,strictPort:false,open:false}})
  url = 'http://127.0.0.1:'+server.httpServer.address().port
  await languages()
  await soundTest()
  await factoryPresets()
  await demo()
  await channelLayout()
  await panels()
  await hid()
  await hotplug()
  if(process.env.SBX_TEST_LOCAL==='1')await local()
  console.log('Browser downloads: unsolicited =',unsolicited,'explicit exports =',exportsChecked)
  assert.equal(unsolicited,0)
  assert.equal(exportsChecked,process.env.SBX_TEST_LOCAL==='1'?5:4)
  assert.deepEqual(failures,[])
  console.log('OK  Pages Content-Security-Policy enforced with no violations')
}finally{
  await browser.close()
  await server?.close()
}
