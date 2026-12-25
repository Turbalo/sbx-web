import {afterEach, describe, expect, it, vi} from 'vitest'
import {browserChannels, savedChannels} from './channels'

describe('Command channel masks',()=>{
  const settings={
    SelectedHeadphoneChannelMask:'1599', SelectedDirectHeadphoneChannelMask:'3',
    SelectedSpeakerChannelMask:'63', SelectedDirectSpeakerChannelMask:'1551',
  }
  it('keeps both outputs and their Direct Mode settings separate',()=>{
    expect(savedChannels(settings,{output:4,direct:0})).toBe(8)
    expect(savedChannels(settings,{output:4,direct:1})).toBe(2)
    expect(savedChannels(settings,{output:2,direct:0})).toBe(6)
    expect(savedChannels(settings,{output:2,direct:1})).toBe(6)
  })
  it('does not infer missing modes or interpret unfamiliar masks',()=>{
    expect(savedChannels(settings,{output:4})).toBeUndefined()
    expect(savedChannels(settings,{direct:1})).toBeUndefined()
    expect(savedChannels({},{output:4,direct:0})).toBeUndefined()
    expect(savedChannels({SelectedSpeakerChannelMask:'6'},{output:2,direct:0})).toBeUndefined()
  })
})

describe('Browser playback limit',()=>{
  afterEach(()=>vi.unstubAllGlobals())
  it.each([2,6,8,0])('reads %i channels and releases the audio context',async maxChannelCount=>{
    const close=vi.fn()
    vi.stubGlobal('AudioContext',class {
      destination={maxChannelCount}
      close=close
    })
    expect(await browserChannels()).toBe(maxChannelCount||null)
    expect(close).toHaveBeenCalledOnce()
  })
  it('leaves the result unknown when Web Audio is unavailable',async()=>{
    vi.stubGlobal('AudioContext',undefined)
    expect(await browserChannels()).toBeNull()
  })
})
