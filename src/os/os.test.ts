import { describe, expect, it, vi } from 'vitest'
import {
  connectSystem, createSystemSimulator, type SystemAdapterV1, type SystemChange,
} from './index'

describe('System API v1', () => {
  it('checks version and contract before reading the adapter', () => {
    const snapshot = vi.fn()
    const bad = { version: 2, snapshot } as unknown as SystemAdapterV1
    expect(() => connectSystem(bad)).toThrow('version')
    expect(() => connectSystem({ ...bad, version: 1 })).toThrow('adapter')
    expect(snapshot).not.toHaveBeenCalled()
  })

  it('supports a separate confirmed request for each advertised writable capability', async () => {
    const seed = createSystemSimulator().snapshot()
    const sim = createSystemSimulator({ ...seed, capabilities: {
      ...seed.capabilities, clockSource: { writable: true, options: ['dsp', 'direct'] },
    } })
    const api = connectSystem(sim)
    const updates = vi.fn()
    const unsubscribe = api.subscribe(updates)
    expect(updates).toHaveBeenCalledExactlyOnceWith(sim.snapshot())
    const commands: SystemChange[] = [
      { key: 'output', value: 'internal' }, { key: 'volume', value: 0 },
      { key: 'sampleRate', value: 96000 }, { key: 'clockSource', value: 'direct' },
    ]
    for (const command of commands) {
      const result = await api.request(command)
      expect(result.values[command.key]).toBe(command.value)
      expect(updates).toHaveBeenLastCalledWith(result)
    }
    expect(Object.isFrozen(api.snapshot().capabilities.output?.options)).toBe(true)
    unsubscribe()
    sim.publish(seed)
    expect(api.snapshot()).toEqual(seed)
    expect(updates).toHaveBeenCalledTimes(5)
  })

  it('clears missing and malformed values and distinguishes zero volume', () => {
    const sim = createSystemSimulator()
    const api = connectSystem(sim)
    const seed = sim.snapshot()
    sim.publish({ ...seed, values: {} })
    expect(api.snapshot().values).toEqual({})
    sim.publish({ ...seed, values: { volume: NaN, output: '', sampleRate: 0, clockSource: ' ' } })
    expect(api.snapshot().values).toEqual({})
    sim.publish({ ...seed, values: { volume: 0 } })
    expect(api.snapshot().values).toEqual({ volume: 0 })
    sim.publish({ ...seed, capabilities: {} })
    expect(api.snapshot().values).toEqual({})
  })

  it('rejects invalid, unsupported, read-only and compound actions before set()', async () => {
    const sim = createSystemSimulator()
    const set = vi.spyOn(sim, 'set')
    const api = connectSystem(sim)
    for (const change of [
      { key: 'volume', value: -1 }, { key: 'volume', value: 101 },
      { key: 'volume', value: Infinity }, { key: 'volume', value: '23' },
      { key: 'sampleRate', value: 22050 }, { key: 'output', value: 'hdmi' },
      { key: 'volume', value: 1, sampleRate: 48000 },
    ]) {
      await expect(api.request(change as SystemChange)).rejects.toMatchObject({ code: 'invalid' })
    }
    await expect(api.request({ key: 'clockSource', value: 'direct' })).rejects.toMatchObject({ code: 'unsupported' })
    sim.publish({ ...sim.snapshot(), capabilities: {} })
    await expect(api.request({ key: 'volume', value: 5 })).rejects.toMatchObject({ code: 'unsupported' })
    expect(set).not.toHaveBeenCalled()
  })

  it('does not enqueue a second request or repeat an unconfirmed change', async () => {
    const sim = createSystemSimulator()
    const set = vi.fn(async () => {})
    const api = connectSystem({ ...sim, set })
    const pending = api.request({ key: 'volume', value: 20 })
    await expect(api.request({ key: 'volume', value: 10 })).rejects.toMatchObject({ code: 'busy' })
    await expect(pending).rejects.toMatchObject({ code: 'unconfirmed' })
    expect(set).toHaveBeenCalledTimes(1)
    expect(api.snapshot().values.volume).toBe(25)
  })

  it('discards stale values and pending confirmations on external disconnect', async () => {
    const sim = createSystemSimulator()
    const api = connectSystem(sim)
    const listener = vi.fn()
    api.subscribe(listener)
    const pending = api.request({ key: 'volume', value: 35 })
    sim.disconnect()
    await expect(pending).rejects.toMatchObject({ code: 'disconnected' })
    expect(listener).toHaveBeenLastCalledWith({ connected: false, capabilities: {}, values: {} })
    await expect(api.request({ key: 'volume', value: 0 })).rejects.toMatchObject({ code: 'disconnected' })
  })

  it('releases the adapter only once on explicit disconnect', () => {
    const sim = createSystemSimulator()
    const release = vi.spyOn(sim, 'disconnect')
    const api = connectSystem(sim)
    api.disconnect()
    api.disconnect()
    expect(api.snapshot().connected).toBe(false)
    expect(release).toHaveBeenCalledTimes(1)
  })
})
