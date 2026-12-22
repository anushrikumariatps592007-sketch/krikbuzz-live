import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'

const shot=async(page,name,fullPage=true)=>{
  await page.evaluate(async()=>{
    await document.fonts.ready
    await Promise.all(Array.from(document.images,i=>{i.loading='eager';return i.decode()}))
    window.scrollTo(0,0)
  })
  await page.screenshot({path:'test-results/arena-'+name+'.jpg',quality:88,fullPage,animations:'disabled'})
}
test('home navigation, calls to action, disclosure and drawer',async({page})=>{
  test.setTimeout(75000)
  await page.setViewportSize({width:1440,height:900})
  const issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(['warning','error'].includes(m.type()))issues.push(m.location().url+' '+m.text())})
  await page.goto('/')
  await expect(page.locator('.signal')).toHaveText('Live')
  await expect(page.locator('.future')).toContainText('Ask the Match')
  const links=page.locator('header .bar a,main a')
  await expect(page.locator('.champions .empty, .champions .podium')).toBeVisible()
  const urls=await links.evaluateAll(links=>links.map(a=>a.getAttribute('href')))
  for(const [index,url] of urls.entries()){
    await expect(page.locator('.signal')).toHaveText('Live')
    const occurrence=urls.slice(0,index).filter(href=>href===url).length
    await page.locator('header .bar a[href="'+url+'"],main a[href="'+url+'"]').nth(occurrence).click()
    await expect(page).toHaveURL(new URL(url,page.url()).href)
    if(url.includes('#'))await expect(page.locator('#'+url.split('#')[1])).toBeInViewport()
    else await expect(page.locator('h1')).not.toHaveText('Page not found')
    if(url!=='/')await page.locator('.bar .brand').click()
  }
  await page.locator('#faq summary').first().click()
  await expect(page.locator('#faq details').first()).toHaveAttribute('open','')
  await page.setViewportSize({width:390,height:844})
  await page.getByLabel('Menu',{exact:true}).click()
  await shot(page,'drawer',false)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).not.toBeVisible()
  expect(issues).toEqual([])
})

test('real picks, pushed podium, reconnect, history and mobile account',async({page,context,request})=>{
  test.setTimeout(100000)
  const frames=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    if(ws.url().includes('matchId') && JSON.parse(payload).type==='leaderboard')frames.push(JSON.parse(payload))
  }))
  await page.setViewportSize({width:1440,height:900})
  await page.goto('/predictions')
  await page.locator('a[href="/login"]').filter({hasText:'Log in to predict'}).click()
  await page.locator('form a').click()
  await page.getByLabel('Name',{exact:true}).fill('Test Fan A')
  await page.getByLabel('Email').fill('fan-a@example.test')
  await page.locator('#password').fill(randomUUID())
  await page.locator('form button[type=submit],form .btn').last().click()
  await expect(page).toHaveURL('/predictions')
  const tokens=await Promise.all(['B','C'].map(async name=>{
    const response=await request.post('/api/auth/signup',{data:{name:'Test Fan '+name,email:'fan-'+name+'@example.test',password:randomUUID()}})
    expect(response.status()).toBe(201)
    return (await response.json()).token
  }))
  await expect.poll(async()=>{
    const {matches:[m]}=await (await request.get('/api/matches')).json()
    return !!m.open && m.lastBalls.at(-1)?.delivery<=3
  },{timeout:35000}).toBe(true)
  const {matches:[{open:{cycle,innings,over}}]}=await (await request.get('/api/matches')).json()
  await page.locator('.buckets button').nth(1).click()
  await page.getByRole('button',{name:'Submit prediction'}).click()
  await expect(page.locator('.feedback')).toBeVisible()
  await shot(page,'saved')
  for(const [i,token] of tokens.entries()){
    const res=await request.post('/api/matches/demo/predictions',{headers:{Authorization:'Bearer '+token,'If-Match':'"'+cycle+'"'},
      data:{innings,over,bucket:i?'11+':'0-5'}})
    expect(res.status()).toBe(201)
  }
  await page.locator('.bar nav a[href="/leaderboard"]').click()
  await expect(page.locator('.podium li')).toHaveCount(3,{timeout:45000})
  expect(frames.at(-1).leaderboard).toHaveLength(3)
  expect(frames.at(-1)).not.toHaveProperty('seq')
  const rank=await page.locator('.my-rank').innerText()
  await context.setOffline(true)
  await expect(page.locator('.champions .kicker').first()).toContainText('Offline')
  const recovery=page.waitForResponse(r=>r.url().endsWith('/leaderboard') && r.status()===200)
  await context.setOffline(false)
  await recovery
  await expect(page.locator('.champions .kicker').first()).toContainText('Live')
  await expect(page.locator('.my-rank')).toHaveText(rank)
  await shot(page,'leaderboard')
  for(const width of [320,390,768,1024,1440,1920]){
    await page.setViewportSize({width,height:900})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(width===390)await shot(page,'rank-mobile')
  }
  await page.setViewportSize({width:1440,height:900})
  await page.getByLabel('Account',{exact:true}).click()
  await shot(page,'account',false)
  await page.locator('.dropdown a[href="/profile"]').click()
  await expect(page.locator('.activity')).toContainText('pts')
  await shot(page,'profile')
  await page.locator('.text-link').click()
  await page.locator('.buckets button').first().click()
  await shot(page,'prediction')
  await page.locator('.bar .brand').click()
  await expect(page.locator('.podium li')).toHaveCount(3)
  for(const width of [1440,1024,768,390,320,1920]){
    await page.setViewportSize({width,height:width===390?844:900})
    if([1440,390].includes(width))await shot(page,'home-'+width)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({width:320,height:800})
  await page.locator('.drawer-btn').click()
  await page.locator('dialog a[href="/profile"]').click()
  await expect(page.locator('.activity')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.locator('.drawer-btn').click()
  await page.locator('dialog button').filter({hasText:'Logout'}).click()
  await expect(page).toHaveURL('/login')
  expect(errors).toEqual([])
})
