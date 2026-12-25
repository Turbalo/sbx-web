export interface Preferences {
  autoConnect:boolean
  reconnectDirect:boolean
  live:boolean
}

const key='sbx-web:g6:preferences:v1'
const pausedKey='sbx-web:g6:paused'
export function preferences(): Preferences {
  const defaults={autoConnect:true,reconnectDirect:true,live:true}
  try{
    const data=JSON.parse(localStorage.getItem(key)??'{}')
    for(const name of Object.keys(defaults) as (keyof Preferences)[]){
      if(typeof data[name]==='boolean')defaults[name]=data[name]
    }
  }catch{/* Storage can be unavailable in embedded browsers. */}
  return defaults
}
export function savePreferences(p:Preferences){
  try{localStorage.setItem(key,JSON.stringify(p));return true}catch{return false}
}
export function paused(){
  try{return sessionStorage.getItem(pausedKey)==='1'}catch{return false}
}
export function pauseConnection(value:boolean){
  try{
    if(value)sessionStorage.setItem(pausedKey,'1')
    else sessionStorage.removeItem(pausedKey)
  }catch{/* Also held in memory for this tab. */}
}
