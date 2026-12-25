// Logical values, independent of the OS. Booleans use 0 or 1.
// Effect levels are 0..100, EQ/preamp are in dB. Undefined means unknown.
export const keys = [
  'firmware', 'output', 'direct', 'spdifDirect', 'sbx', 'scout',
  'surround', 'surroundLevel', 'crystalizer', 'crystalizerLevel',
  'bass', 'bassLevel', 'smartVolume', 'smartVolumeLevel', 'smartVolumeMode',
  'dialog', 'dialogLevel', 'eq', 'preamp', 'eq31', 'eq62', 'eq125', 'eq250',
  'eq500', 'eq1000', 'eq2000', 'eq4000', 'eq8000', 'eq16000',
  'micBoost', 'noiseReduction', 'noiseReductionLevel', 'micEq', 'micSmartVolume',
  'echoCancellation', 'decoder', 'filter', 'lighting', 'ring', 'color',
  'virtualization', 'voiceMorph',
  'micBand1', 'micBand2', 'micBand3', 'micBand4', 'micBand5', 'micBand6', 'micBand7', 'micBand8',
  'voiceParam1', 'voiceParam2', 'voiceParam3', 'voiceParam4',
  'voiceParam5', 'voiceParam6', 'voiceParam7', 'voiceParam8',
] as const
// output 4 headphones / 2 speakers, filter 1..5, decoder 1..3,
// micBoost 0/10/20/30, color 0xRRGGBB. firmware is the only string.
export type Key = typeof keys[number]
export type Params = Partial<Record<Exclude<Key,'firmware'>, number>>
export type Values = Params & {firmware?: string}
export interface Codec {
  readable: readonly Key[]
  writable: readonly Key[]
  query(key: Key): Uint8Array
  // Throws for unsupported values. Each report is 64 bytes excluding report ID.
  write(key: Key, value: number): Uint8Array[]
  // Unknown reports result in {}. Non-zero status in ack is failure.
  decode(data: Uint8Array): { values?: Values, ack?: {cmd:number, status:number} }
}
export interface Snapshot {
  status: 'disconnected'|'connecting'|'reading'|'ready'|'reconnecting'|'error'
  demo: boolean
  values: Values
  writable: readonly Key[]
  error?: string
  busy: boolean
}
export interface Device {
  subscribe(fn:(state:Snapshot)=>void): ()=>void
  connect(demo:boolean):Promise<void>
  // Silent, explicit opt-in by the host. Never displays a permission prompt.
  connectGranted():Promise<boolean>
  // Applies only to a USB re-enumeration during a Direct mode transition.
  setAutoReconnect(enabled:boolean):void
  refresh():Promise<void>
  disconnect():Promise<void>
  // Confirm each change. Preserve input order except for linked SBX switches
  // (enable before disable) and Voice Morph (eight coefficients before toggle).
  apply(params:Params):Promise<void>
}

export type PresetKind = 'eq' | 'sbx' | 'lighting' | 'other'
export interface Preset {
  id:string // unique in library (includes source)
  name:string
  kind:PresetKind
  source:'factory'|'local'|'user'
  headphones:Params
  speakers:Params
}
