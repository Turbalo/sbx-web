import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Device, Params, Snapshot } from './contracts'
import { setLanguage } from './i18n'
import { LiveWriter,restoreValues } from './live'

it('preserves linked effect switches for an exact SBX undo on G6',()=>{
  const before={sbx:1,bass:1,surround:0,eq:0}
  const after={sbx:0,bass:0,surround:0,eq:0}
  expect(restoreValues({sbx:1},before,after)).toEqual(before)
  expect(restoreValues({eq:0},before,{...before,eq:1})).toEqual({eq:0})
  expect(restoreValues({direct:0},before,after)).toEqual({direct:0})
})

// Resolve each device operation manually to simulate slow readback without USB.
function rig() {
  let state: Snapshot = {
    status: 'ready', demo: false, busy: false,
    values: { output: 4, direct: 0, spdifDirect: 0, scout: 0, sbx: 1, eq: 1, eq31: 3, eq62: -1, preamp: -2.25, micBand8: 0, lighting: 0 },
    writable: ['eq31', 'eq62', 'preamp', 'micBand8', 'lighting'],
  }
  const update = (patch: Partial<Snapshot>) => { state = { ...state, ...patch } }
  const operations: Array<(result?: Params | Error) => void> = []
  const apply = vi.fn((params: Params) => new Promise<void>((resolve, reject) => {
    update({ busy: true })
    operations.push((result = params) => {
      update({ busy: false })
      if (result instanceof Error) reject(result)
      else {
        update({ values: { ...state.values, ...result } })
        resolve()
      }
    })
  }))
  const device: Device = {
    apply,
    subscribe: () => () => {},
    connect: vi.fn(), connectGranted: vi.fn(), setAutoReconnect: vi.fn(),
    refresh: vi.fn(), disconnect: vi.fn(),
  }
  const ui = { show: vi.fn(), confirmed: vi.fn(), failed: vi.fn() }
  const writer = new LiveWriter(device, () => state, ui)
  return { writer, ui, apply, update, operations }
}

const tick = (ms = 100) => vi.advanceTimersByTimeAsync(ms)

describe('LiveWriter', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('sends tenths, tolerates float32 noise and keeps exact undo values for both equalizers', async () => {
    const { writer, ui, operations, apply } = rig()
    const values = { eq31: 3.1, preamp: -2.3, micBand8: -0.1 }
    writer.edit(values, 1)
    await tick()
    expect(apply).toHaveBeenCalledExactlyOnceWith(values)
    operations[0]({ eq31: Math.fround(3.1), preamp: Math.fround(-2.3), micBand8: Math.fround(-0.1) })
    await tick()
    expect(ui.confirmed).toHaveBeenCalledExactlyOnceWith({ eq31: 3, preamp: -2.25, micBand8: 0 })
    writer.edit({ micBand8: -0.2 }, 2)
    await tick()
    operations[1]({ micBand8: -0.1 })
    await tick()
    expect(ui.failed).toHaveBeenCalledOnce()
  })

  it('uses the language selected while the device is processing a write', async () => {
    const { writer, operations, ui } = rig()
    writer.edit({ eq31: 4 }, 1)
    await tick()
    try {
      setLanguage('ru')
      operations[0]({ eq31: 1 })
      await tick()
      expect(ui.failed.mock.calls[0][0].message).toMatch(/^Не совпало при чтении/)
    } finally {
      setLanguage('en')
    }
  })

  it('shows the latest slider value immediately and coalesces a burst before sending', async () => {
    const { writer, ui, apply, operations } = rig()
    expect(writer.edit({ eq31: 2 }, 1)).toBe(true)
    writer.edit({ eq31: 1 }, 1)
    writer.edit({ eq31: 0 }, 1)
    expect(ui.show).toHaveBeenLastCalledWith({ eq31: 0 })
    expect(writer.busy).toBe(true)
    await tick(59)
    expect(apply).not.toHaveBeenCalled()
    await tick()
    expect(apply).toHaveBeenCalledExactlyOnceWith({ eq31: 0 })
    expect(ui.confirmed).not.toHaveBeenCalled()
    operations[0]()
    await tick()
    expect(writer.busy).toBe(false)
    expect(ui.confirmed).toHaveBeenCalledExactlyOnceWith({ eq31: 3 })
    expect(ui.show).toHaveBeenLastCalledWith({})
    expect(ui.failed).not.toHaveBeenCalled()
  })

  it('starts a switch without waiting for a slider interval and preserves a zero undo value', async () => {
    const { writer, ui, apply, operations } = rig()
    expect(writer.edit({ lighting: 1 }, 2)).toBe(true)
    await tick(0)
    expect(apply).toHaveBeenCalledExactlyOnceWith({ lighting: 1 })
    operations[0]()
    await tick(0)
    expect(ui.confirmed).toHaveBeenCalledExactlyOnceWith({ lighting: 0 })
    expect(writer.busy).toBe(false)
  })

  it('refuses to replace the active slider with another control and skips a duplicate target', async () => {
    const { writer, ui, apply, operations } = rig()
    expect(writer.edit({ eq31: 2 }, 10)).toBe(true)
    expect(writer.edit({ eq62: 1 }, 11)).toBe(false)
    await tick()
    expect(writer.edit({ lighting: 1 }, 12)).toBe(false)
    expect(writer.edit({ eq31: 2 }, 10)).toBe(true)
    operations[0]()
    await tick(500)
    expect(apply).toHaveBeenCalledExactlyOnceWith({ eq31: 2 })
    expect(ui.confirmed).toHaveBeenCalledExactlyOnceWith({ eq31: 3 })
    expect(writer.busy).toBe(false)
  })

  it.each([0, 3])('sends only the latest target %i after the outstanding write, even for a return to the starting value', async target => {
    const { writer, ui, apply, operations } = rig()
    writer.edit({ eq31: 4 }, 3)
    await tick()
    expect(apply).toHaveBeenCalledExactlyOnceWith({ eq31: 4 })
    expect(writer.edit({ eq31: 5 }, 3)).toBe(true)
    expect(writer.edit({ eq31: target }, 3)).toBe(true)
    await tick(500)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(ui.show).toHaveBeenLastCalledWith({ eq31: target })
    operations[0]()
    await tick()
    expect(apply).toHaveBeenNthCalledWith(2, { eq31: target })
    operations[1]()
    await tick(500)
    expect(apply).toHaveBeenCalledTimes(2)
    expect(ui.failed).not.toHaveBeenCalled()
    expect(writer.busy).toBe(false)
  })

  it('keeps the original undo through confirmed intermediate steps, then starts a new gesture', async () => {
    const { writer, ui, operations } = rig()
    for (const [i, value] of [4, 5, 6].entries()) {
      writer.edit({ eq31: value }, i === 2 ? 12 : 11)
      await tick()
      operations[i]()
      await tick()
      expect(ui.confirmed).toHaveBeenLastCalledWith({ eq31: i === 2 ? 5 : 3 })
    }
  })

  it.each(['rejected', 'mismatch'])('drops queued edits after %s without retrying', async kind => {
    const { writer, ui, apply, operations } = rig()
    writer.edit({ eq31: 4 }, 4)
    await tick()
    writer.edit({ eq31: 5 }, 4)
    operations[0](kind === 'rejected' ? new Error('G6 rejected the change') : { eq31: 2 })
    await tick(1000)
    expect(ui.failed).toHaveBeenCalledTimes(1)
    if (kind === 'mismatch') expect(ui.failed.mock.calls[0][0].message).toMatch(/^The device returned different values/)
    expect(ui.confirmed).not.toHaveBeenCalled()
    expect(ui.show).toHaveBeenLastCalledWith({})
    expect(apply).toHaveBeenCalledTimes(1)
    expect(writer.busy).toBe(false)
  })

  it.each(['cancel', 'demo'])('discards a scheduled write on %s', async reason => {
    const { writer, apply, update, ui } = rig()
    writer.edit({ eq31: 2 }, 5)
    if (reason === 'cancel') writer.cancel()
    else update({ demo: true })
    await tick(500)
    expect(apply).not.toHaveBeenCalled()
    expect(ui.confirmed).not.toHaveBeenCalled()
    expect(writer.busy).toBe(false)
  })

  it.each([{ output: 2 }, { direct: 1 }, { scout: 1 }, { eq31: -1 }])(
    'refuses a stale slider edit after an external change %j', async value => {
      const { writer, ui, apply, update } = rig()
      writer.edit({ eq31: 2 }, 9)
      update({ values: { output: 4, direct: 0, spdifDirect: 0, scout: 0, eq31: 3, ...value } })
      await tick()
      expect(apply).not.toHaveBeenCalled()
      expect(ui.failed).toHaveBeenCalledTimes(1)
      expect(writer.busy).toBe(false)
    },
  )

  it('ignores a late completion after cancellation and never forwards queued edits to a new session', async () => {
    const { writer, apply, update, ui, operations } = rig()
    writer.edit({ eq31: 2 }, 6)
    await tick()
    writer.edit({ eq31: 1 }, 6)
    writer.cancel()
    update({ demo: true, busy: false })
    operations[0](new Error('Old device disconnected'))
    await tick(500)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(ui.failed).not.toHaveBeenCalled()
    expect(ui.confirmed).not.toHaveBeenCalled()
    expect(writer.busy).toBe(false)
  })

  it('keeps a new session’s slider pending when a cancelled operation fails late', async () => {
    const { writer, apply, update, ui, operations } = rig()
    writer.edit({ eq31: 2 }, 7)
    await tick()
    writer.cancel()
    update({ demo: true, busy: false })
    expect(writer.edit({ eq62: -2 }, 8)).toBe(true)
    operations[0](new Error('Previous session'))
    await tick()
    expect(apply).toHaveBeenNthCalledWith(2, { eq62: -2 })
    expect(ui.failed).not.toHaveBeenCalled()
    operations[1]()
    await tick()
    expect(ui.confirmed).toHaveBeenCalledExactlyOnceWith({ eq62: -1 })
    expect(writer.busy).toBe(false)
  })
})
