import type { Values } from './contracts'
import type { Library } from './library'

// Sound Blaster Command saves a Windows speaker mask per output and mode.
// These are historical settings. They never become HID parameters.
export function savedChannels(settings: Library['settings'], {output,direct}: Values) {
  if ((output!==4 && output!==2) || (direct!==0 && direct!==1)) return
  const key='Selected'+(direct?'Direct':'')+(output===4?'Headphone':'Speaker')+'ChannelMask'
  switch (settings[key]?.trim()) {
    case '3': return 2
    case '63': case '1551': return 6
    case '1599': return 8
  }
}

// A point-in-time limit of this tab's destination. No input, tone or device selection.
export async function browserChannels(): Promise<number | null> {
  try {
    const context=new AudioContext()
    try {
      const limit=context.destination.maxChannelCount
      return Number.isInteger(limit) && limit>0 ? limit : null
    } finally {
      await context.close()
    }
  } catch {
    return null
  }
}
