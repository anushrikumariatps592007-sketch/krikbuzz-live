import {test,expect} from '@playwright/test'

test('socket-only updates, offline gap, persisted reload cursor and route cleanup',async({page,context})=>{
  const urls=[],requests=[]
  page.on('websocket',ws=>{
    if(ws.url().includes('/ws?matchId=')) urls.push(ws)
  })
  page.on('request',r=>{if(r.url().endsWith('/api/matches')) requests.push(r.url())})
  await page.goto('/matches/demo')
  const status=page.locator('.connection')
  const head=()=>page.locator('.recent .mini-stat').last().locator('b').innerText().then(s=>Number(s.slice(1)))
  await expect(status).toHaveText('Live')
  const first=await head()
  const initial=requests.length
  await expect.poll(head,{timeout:8000}).toBeGreaterThan(first+1)
  expect(requests.length-initial).toBeLessThanOrEqual(1) // allow one innings transition
  await page.screenshot({path:'test-results/live.png'})
  await context.setOffline(true)
  await expect(status).toHaveText('Offline')
  const before=await head()
  await page.screenshot({path:'test-results/offline.png'})
  await expect.poll(async()=>{
    const response=await page.request.get('/api/matches')
    return (await response.json()).matches[0].head
  },{timeout:12000}).toBeGreaterThan(before+1)
  expect(await head()).toBe(before)
  await context.setOffline(false)
  await expect(status).toHaveText('Live')
  await expect.poll(head).toBeGreaterThan(before+1)
  expect(urls.at(-1).url()).toContain('since='+before)
  const saved=await head()
  await page.reload()
  await expect(status).toHaveText('Live')
  expect(Number(new URL(urls.at(-1).url()).searchParams.get('since'))).toBeGreaterThanOrEqual(saved)
  const last=urls.at(-1)
  await page.getByRole('link',{name:'Home',exact:true}).click()
  expect(last.isClosed()).toBe(false) // shared match room on Home
  await page.locator('header a[href="/login"]').first().click()
  await expect.poll(()=>last.isClosed()).toBe(true)
})

test('unexpected socket close retries without a page reload',async({page})=>{
  let opens=0
  await page.routeWebSocket(/\/ws\?matchId=demo/,ws=>{
    const upstream=ws.connectToServer()
    opens++
    if(opens===1) setTimeout(()=>{ws.close({code:1012});upstream.close()},1100)
  })
  await page.goto('/matches/demo')
  await expect(page.locator('.connection')).toHaveText('Live')
  await expect.poll(()=>opens).toBeGreaterThan(1)
  await expect(page.locator('.connection')).toHaveText('Live')
})
