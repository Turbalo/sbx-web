import {useState} from 'react'
import {ScanLine, AudioLines} from 'lucide-react'
import {browserChannels, savedChannels} from './channels'
import type {Values} from './contracts'
import type {Library} from './library'
import {t} from './i18n'
import './channelLayout.css'

const layouts=[2,6,8] as const
const label=(n:number)=>n===2?t('Stereo','Стерео'):n===6?'Virtual 5.1':'Virtual 7.1'

function Diagram({count}:{count:number}) {
  return <svg viewBox="0 0 76 62" aria-hidden="true" fill="none">
    <ellipse cx="38" cy="31" rx="29" ry="23" stroke="#54565d" strokeDasharray="2 3"/>
    <path d="M30 34v-3a8 8 0 0 1 16 0v3M30 33v5m16-5v5" stroke="#d0d1d5" strokeWidth="3" strokeLinecap="round"/>
    <g fill="currentColor">
      <circle cx="14" cy="14" r="4"/><circle cx="62" cy="14" r="4"/>
      {count>=6&&<>
        <circle cx="38" cy="8" r="4"/><rect x="47" y="6" width="7" height="7" rx="1.5"/>
        <circle cx="17" cy="49" r="4"/><circle cx="59" cy="49" r="4"/>
      </>}
      {count===8&&<><circle cx="9" cy="31" r="4"/><circle cx="67" cy="31" r="4"/></>}
    </g>
  </svg>
}

export function ChannelLayout({settings,values}:{settings:Library['settings'],values:Values}) {
  const saved=savedChannels(settings,values)
  const [limit,setLimit]=useState<number|null>()
  const [busy,setBusy]=useState(false)
  async function check() {
    setBusy(true)
    setLimit(await browserChannels())
    setBusy(false)
  }
  return <section className="card group channel-layout">
    <h3><AudioLines/>{t('Channel layout','Конфигурация каналов')}</h3>
    <p>{t('Choose a layout in Sound Blaster Command or your system sound settings. WebHID cannot confirm the active layout.',
      'Выберите режим в Sound Blaster Command или настройках звука ОС. WebHID не показывает, какой режим активен.')}</p>
    <ul>{layouts.map(n=><li key={n}>
      <Diagram count={n}/>
      <div><strong>{label(n)}</strong>
        <small>{n}{t(' channels',n===2?' канала':' каналов')}</small>
      </div>
    </li>)}</ul>
    {saved&&<p className="saved-layout">
      {t('Saved in Command','Сохранено в Command')} · {values.output===4?t('Headphones','Наушники'):t('Speakers','Колонки')}
      {values.direct===1?' · Direct':''} · <strong>{label(saved)}</strong>
    </p>}
    <div className="row">
      <div className="row-title">
        <strong role="status">{limit===undefined?t('Browser output','Выход браузера'):
          limit===null?t('Channel limit unavailable','Не удалось узнать число каналов'):
          t('Browser channel limit','Максимум каналов в браузере')+' · '+limit}</strong>
        <p>{t('Checks the current browser output silently. It may use a different device than the G6.',
          'Проверка проходит без звука. Браузер может выводить звук на другое устройство, например по HDMI.')}</p>
      </div>
      <button className="btn" disabled={busy} onClick={check}><ScanLine/>{t('Check channels','Проверить каналы')}</button>
    </div>
    <details className="readings">
      <summary>{t('How to set up virtual surround','Как настроить виртуальный объёмный звук')}</summary>
      <p><strong>Windows</strong> · {t(
        'In Sound Blaster Command, open Playback and click the gear next to Headphones or Speakers. Select Virtual 5.1 or Virtual 7.1.',
        'В Sound Blaster Command откройте «Воспроизведение», нажмите шестерёнку у наушников или колонок и выберите Virtual 5.1 или Virtual 7.1.')}</p>
      <p><strong>Linux · GNOME</strong> · {t(
        'Open Settings → Sound → Output. Select the G6, choose a multichannel profile if available and use Test. A stereo-only output needs a separate virtual surround processor such as a PipeWire filter.',
        'Откройте «Настройки → Звук → Вывод». Выберите G6 и многоканальный профиль, если он доступен. Нажмите «Проверить». Если доступно только стерео, для виртуализации нужен отдельный обработчик, например фильтр PipeWire.')}</p>
      <p>{t('SBX Surround changes the soundstage. The Line Out switch controls headphone virtualization. Neither selects the channel count.',
        'SBX Surround регулирует ширину звуковой сцены. Переключатель Line Out управляет виртуализацией наушников. Число каналов задаётся отдельно.')}</p>
    </details>
  </section>
}
