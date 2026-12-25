import type { Snapshot, Values } from '../contracts'
import { t } from '../i18n'
import type { HidLink } from './hid'
import { sbxEffects, sbxSwitch, type Setting } from './model'

export class StaleBatch extends Error {
  constructor() {
    super(t(
      'The G6 settings changed or could not be verified. Batch stopped. Refresh the settings before continuing.',
      'Состояние G6 изменилось или не подтверждено. Пакет остановлен. Обновите настройки перед продолжением',
    ))
  }
}

// Web Locks cannot stop an external app or a physical button. GETs catch silent
// changes. A latched push also catches a mode changing away and back during SET.
export class BatchGuard {
  private expected = new Map<Setting, number>()
  private changed = false
  private written = false
  private linked: Setting[] = []
  private fields: Setting[]

  constructor(private link: HidLink, private current: () => Values, fields: Setting[]) {
    const baseline = current()
    const related = fields.some(sbxSwitch) ? sbxEffects.filter(key => baseline[key] !== undefined) : []
    this.fields = [...new Set([...fields, ...related])]
    const track = ['output', 'direct', 'spdifDirect', 'sbx', 'scout', ...this.fields] as const
    for (const key of track) {
      const value = baseline[key]
      if (value !== undefined) this.expected.set(key, value)
    }
  }

  observe = ({ values }: Snapshot) => {
    for (const [key, value] of this.expected) {
      // A full scan briefly clears fields while it repopulates them.
      if (values[key] !== undefined && values[key] !== value) this.changed = true
    }
  }

  check = () => {
    const values = this.current()
    if (this.changed || !this.expected.has('output') || !this.expected.has('direct')) throw new StaleBatch()
    for (const [key, value] of this.expected) {
      if (values[key] !== value) throw new StaleBatch()
    }
  }

  private async verify(keys: Setting[]) {
    this.check()
    for (const key of keys) {
      if (!await this.link.read(key)) throw new StaleBatch()
      this.check()
    }
  }

  // Verify the full source snapshot before any SET and the result after the last one.
  async verifyAll() {
    // The three mode reads below also return the secondary flags.
    const covered = ['output', 'direct', 'spdifDirect', 'scout', 'sbx']
    await this.verify(this.fields.filter(key => !covered.includes(key)))
    await this.verifyMode()
  }

  private async verifyMode() {
    // 0x26 reports both SBX/Scout, 0x39 both Direct flags, 0x2c the physical output.
    const modes: Setting[] = ['direct', 'output']
    if (this.expected.has('scout') || this.expected.has('sbx')) modes.unshift('sbx')
    await this.verify(modes)
  }

  async before(key: Setting) {
    if (this.written) {
      await this.verify([key])
      await this.verifyMode()
    }
    this.check()
    this.expected.delete(key)
    // Either edge of an effect (including EQ) can change master SBX. A
    // master SET can change every effect. Keep guarding sibling effects on
    // individual writes, all levels, Scout, both Direct flags and output.
    const related: readonly Setting[] = key === 'sbx' ? sbxEffects : sbxSwitch(key) ? ['sbx'] : []
    this.linked = related.filter(effect => this.expected.delete(effect))
  }

  confirmed(key: Setting, desired: number) {
    this.check()
    const actual = this.current()[key]
    if (actual === undefined || (key.startsWith('voiceParam')
      ? Math.fround(actual) !== Math.fround(desired)
      : Math.abs(actual - desired) >= 0.0001)) throw new StaleBatch()
    this.expected.set(key, actual)
    for (const linked of this.linked) {
      const linkedValue = this.current()[linked]
      if (linkedValue === undefined) throw new StaleBatch()
      this.expected.set(linked, linkedValue)
    }
    this.written = true
  }
}
