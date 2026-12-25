import {useEffect,useRef,useState,type ReactNode} from 'react'
import {Pause,Play,Square,Volume2,VolumeX} from 'lucide-react'
import {IconButton} from './components'
import {t} from './i18n'

export function SoundTest({children,drawer}:{children:ReactNode,drawer:boolean}){
  const ref=useRef<HTMLVideoElement>(null)
  const [open,show]=useState(false)
  const [failed,fail]=useState(false)
  const [paused,setPaused]=useState(true)
  const [muted,setMuted]=useState(false)
  function stop(){
    ref.current?.pause()
    show(false)
  }
  useEffect(()=>{
    if(!drawer && matchMedia('(max-width:860px)').matches)stop()
  },[drawer])
  useEffect(()=>{
    if(!open)return
    const video=ref.current!
    let active=true
    function hidden(){if(document.hidden)stop()}
    function escape(e:KeyboardEvent){if(e.key==='Escape')stop()}
    function resize(){if(!video.getClientRects().length)stop()}
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('keydown',escape)
    window.addEventListener('resize',resize)
    video.volume=0.5
    import('./sample.b64?raw').then(({default:payload})=>{
      if(!active)return
      video.src='data:video/webm;base64,'+payload.trim()
      if(!document.hidden)void video.play().catch(()=>setPaused(true))
    },()=>{if(active)fail(true)})
    return ()=>{
      active=false
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('keydown',escape)
      window.removeEventListener('resize',resize)
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  },[open])
  return <div className="device-art">
    {open?<video className="sound-clip" ref={ref} playsInline disablePictureInPicture disableRemotePlayback
      aria-label={t('Test Sound','Проверить звук')} onEnded={stop} onError={()=>fail(true)}
      onPause={()=>setPaused(true)} onPlay={()=>setPaused(false)} muted={muted}/>:
      <img src={import.meta.env.BASE_URL+'g6.svg'} alt={t('Sound BlasterX G6 external sound card','Внешняя звуковая карта Sound BlasterX G6')}/>}
    {children}
    {open?<>
      {failed&&<p role="alert">{t('Could not load the video.','Не удалось загрузить видео.')}</p>}
      <div className="sound-controls">
        <IconButton title={paused?t('Play','Воспроизвести'):t('Pause','Пауза')} disabled={failed}
          onClick={()=>{const v=ref.current;if(v?.paused)void v.play().catch(()=>setPaused(true));else v?.pause()}}>
          {paused?<Play/>:<Pause/>}
        </IconButton>
        <IconButton title={muted?t('Unmute','Включить звук'):t('Mute','Выключить звук')} onClick={()=>setMuted(!muted)}>
          {muted?<VolumeX/>:<Volume2/>}
        </IconButton>
        <IconButton className="stop-sound" title={t('Stop','Остановить')} onClick={stop}><Square fill="currentColor"/></IconButton>
      </div>
    </>:<button type="button" className="btn test-sound" onClick={()=>{setMuted(false);setPaused(true);fail(false);show(true)}}>
      <Volume2 aria-hidden="true"/>{t('Test Sound','Проверить звук')}
    </button>}
  </div>
}
