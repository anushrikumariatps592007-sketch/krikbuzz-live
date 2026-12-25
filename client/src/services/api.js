export async function api(path,{body,token,signal,cycle,requestId,extraHeaders}={}) {
  const headers={...(path.startsWith('auth/')?{'X-Krikbuzz':'browser'}:{}),...(extraHeaders||{})}
  if(requestId) headers['Idempotency-Key']=requestId
  if(cycle) headers['If-Match']='"'+cycle+'"'
  if (body) headers['Content-Type']='application/json'
  if (token) headers.Authorization='Bearer '+token
  const response=await fetch('/api/'+path,{
    method:body?'POST':'GET', headers,body:JSON.stringify(body), signal:signal || AbortSignal.timeout(requestId?30000:10000)
  })
  const data=await response.json().catch(()=>null)
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Service unavailable. Try again shortly.')
    error.status=response.status
    throw error
  }
  return data
}
