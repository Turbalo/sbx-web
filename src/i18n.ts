export type Language = 'en' | 'ru'
const storageKey = 'sbx-web:language:v1'

function savedLanguage(): Language {
  if (typeof window === 'undefined') return 'en'
  try {
    return window.localStorage.getItem(storageKey) === 'ru' ? 'ru' : 'en'
  } catch {
    return 'en'
  }
}

let current = savedLanguage()
export const language = () => current
export const locale = () => current === 'ru' ? 'ru-RU' : 'en-US'
export const t = (en: string, ru: string) => current === 'ru' ? ru : en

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
