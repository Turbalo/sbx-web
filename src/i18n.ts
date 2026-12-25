export const languages = {
  en:'English', de:'Deutsch', es:'Español', fr:'Français',
  'pt-BR':'Português (Brasil)', ru:'Русский', 'zh-CN':'简体中文',
} as const
export type Language = keyof typeof languages
const locales:Record<Language,string> = {
  en:'en-US', de:'de-DE', es:'es-ES', fr:'fr-FR', 'pt-BR':'pt-BR', ru:'ru-RU', 'zh-CN':'zh-CN',
}
const catalogs=import.meta.glob<Record<string,string>>('./locales/*.json',{eager:true,import:'default'})
const storageKey = 'sbx-web:language:v1'

function savedLanguage(): Language {
  if (typeof window === 'undefined') return 'en'
  try {
    const value=window.localStorage.getItem(storageKey)
    return value && Object.hasOwn(languages,value) ? value as Language : 'en'
  } catch {
    return 'en'
  }
}

let current = savedLanguage()
export const language = () => current
export const locale = () => locales[current]

// Only application messages are translated. Interpolate once, after lookup, so
// literal braces, dollar signs and markup in a user's preset name stay intact.
export function t(en:string, ru:string, ...args:(number|string)[]) {
  const catalog=catalogs['./locales/'+current+'.json']
  const template=current==='ru' ? ru : catalog && Object.hasOwn(catalog,en) ? catalog[en] : en
  return args.length ? template.replace(/\{(\d+)\}/g,(token,i)=>String(args[Number(i)]??token)) : template
}

// Module-level labels must remain live when the language changes mid-session.
export function localized<T extends Record<string, string>>(en: T, ru: Record<keyof T, string>): T {
  const labels = {} as T
  for (const key of Object.keys(en)) {
    Object.defineProperty(labels, key, { enumerable: true, get: () => t(en[key], ru[key]) })
  }
  return labels
}

export function updateDocumentLanguage() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = current
  document.title = t(
    'SBX Web — Creative Sound BlasterX G6 for Linux and Windows',
    'SBX Web — Creative Sound BlasterX G6 для Linux и Windows',
  )
}

export function setLanguage(next: Language) {
  current = next
  updateDocumentLanguage()
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(storageKey, next)
    return true
  } catch {
    // A private or restricted browser can still switch languages for this session.
    return false
  }
}
