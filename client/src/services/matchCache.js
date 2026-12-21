// The cursor and the public score it represents always travel as one record.
// Private browsing / disabled storage falls back to the hook's memory state.
let database
function open() {
  return database??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('krikbuzz-live',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('matches')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}

export async function restoreMatch(){
  try {
    const db=await open()
    const cached=await new Promise((resolve,reject)=>{
      const req=db.transaction('matches').objectStore('matches').get('demo')
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
    const view=cached?.view
    if(cached?.version!==1 || view?.id!=='demo' || !Number.isSafeInteger(view.head) ||
      !view.scorecard?.length || view.history?.length!==view.head-view.startSeq+1 ||
      !view.history.every((b,i)=>b.seq===view.startSeq+i && b.matchId===view.id)) return null
    return view
  } catch {return null}
}

export async function saveMatch(view){
  try {
    const db=await open()
    const tx=db.transaction('matches','readwrite')
    const store=tx.objectStore('matches')
    const previous=store.get(view.id)
    previous.onsuccess=()=>{
      if((previous.result?.view?.head??-1)<=view.head) store.put({version:1,view},view.id)
    }
  } catch { /* Storage is optional. Never delay socket application. */ }
}
