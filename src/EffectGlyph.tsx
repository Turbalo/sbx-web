import './effectGlyph.css'

// Drawn on a shared 40-unit grid. The lighter strokes mark the sound or signal.
const symbols = {
  surround: <>
    <path d="M8 6a20 20 0 0 0 0 28M32 6a20 20 0 0 1 0 28" opacity=".64"/>
    <path d="M11 11a13 13 0 0 0 0 18M29 11a13 13 0 0 1 0 18"/>
    <circle cx="20" cy="16.5" r="5.2" fill="currentColor" fillOpacity=".16"/>
    <path d="M13 30v-1c0-2.7 3.1-4.5 7-4.5s7 1.8 7 4.5v1c-4.4 2.3-9.6 2.3-14 0Z" fill="currentColor" fillOpacity=".18"/>
  </>,
  crystalizer: <>
    <path d="m4 17 7-10h15l8 10-15 19Z" fill="currentColor" fillOpacity=".09"/>
    <path d="M4 17h30M11 7l2 10 6 19 6-19 1-10M13 17l6-10 6 10" strokeWidth="1.6"/>
    <path d="m13 17 6 19 6-19Z" stroke="none" fill="currentColor" fillOpacity=".24"/>
    <path className="signal" d="M34.5 2v8m-4-4h8"/>
  </>,
  bass: <>
    <circle cx="20" cy="20" r="16.5"/>
    <circle cx="20" cy="20" r="12.5" fill="currentColor" fillOpacity=".13" strokeOpacity=".62" strokeWidth="1.6"/>
    <path d="M11.5 24a9.4 9.4 0 0 0 17 0" opacity=".72"/>
    <circle className="signal" cx="20" cy="20" r="5.5" fill="currentColor" fillOpacity=".32"/>
  </>,
  smartVolume: <>
    <path d="M4 10h32M4 30h32" opacity=".64" strokeDasharray="5 4"/>
    <path className="signal" d="M16 3l4 4 4-4M16 37l4-4 4 4"/>
    <path d="M5 18v4m5-7v10m5-12v14m5-10v6m5-9v12m5-11v10m5-7v4" strokeWidth="2.8"/>
  </>,
  dialog: <>
    <path d="M23 7H9a5 5 0 0 0-5 5v13a5 5 0 0 0 5 5h2v6l8-6h12a5 5 0 0 0 5-5V15" fill="currentColor" fillOpacity=".08"/>
    <path d="M11 18v2m4.5-5v8M20 12v14m4.5-10v6m4.5-4v2"/>
    <path className="signal" d="M32 3v9m-4.5-4.5h9" strokeWidth="2.6"/>
  </>,
  micBoost: <>
    <rect x="11" y="4" width="13" height="21" rx="6.5" fill="currentColor" fillOpacity=".12"/>
    <path d="M6 18v1a11.5 11.5 0 0 0 23 0v-1M17.5 31v5m-6 0h12M11 12h5m-5 5h5"/>
    <path className="signal" d="M33 4v9m-4.5-4.5h9" strokeWidth="2.6"/>
  </>,
  noiseReduction: <>
    <path d="M3 17v6m5-11v16m5-22v28m5-19v10m5-13v16m5-11v6m5-5v4" strokeWidth="2.6"/>
    <path d="M8 5v1m10 3v1m5 23v1m5-24v1m5 16v1" opacity=".7"/>
    <path d="m5 35 30-30" stroke="var(--panel)" strokeWidth="7"/>
    <path className="signal" d="m5 35 30-30" strokeWidth="2.6"/>
  </>,
  noiseReductionLevel: <>
    <path d="M4 31h32" opacity=".64"/>
    <path d="M6 26v-4m7 4v-8m7 8V14m7 12V10m7 16V6" strokeWidth="3.6"/>
  </>,
  echoCancellation: <>
    <path d="M4 19v2m5-8v14m5-20v26m5-20v14m5-8v2" strokeWidth="2.8"/>
    <path d="M25 9c6 5 6 17 0 22M30 5c9 7 9 23 0 30" opacity=".65"/>
    <path d="m20 33 17-23" stroke="var(--panel)" strokeWidth="7"/>
    <path className="signal" d="m20 33 17-23" strokeWidth="2.6"/>
  </>,
  scout: <>
    <circle cx="20" cy="20" r="15"/>
    <path d="M20 2v7m0 22v7M2 20h7m22 0h7"/>
    <path className="signal" d="M12 20h3l2-5 4 11 3-8 2 2h2"/>
  </>,
  voiceMorph: <>
    <path d="M4 9q11-6 22 0v6c0 10-6 16-11 18C10 31 4 25 4 15Z" fill="currentColor" fillOpacity=".12"/>
    <path d="M9 15l3 1m9-1-3 1m-7 6q4 5 8 0"/>
    <path className="signal" d="M30 12l6 2v6c0 9-5 14-11 17l-3-2m9-15-2 1m-3 6q2-1 4 1"/>
  </>,
}

export type EffectGlyphName = keyof typeof symbols
export const hasEffectGlyph = (name:string):name is EffectGlyphName => Object.hasOwn(symbols,name)

export function EffectGlyph({name}:{name:EffectGlyphName}) {
  return <svg className="effect-glyph" viewBox="0 0 40 40" width="40" height="40"
    aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {symbols[name]}
  </svg>
}
