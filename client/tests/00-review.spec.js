import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'

test('complete routes and shared footers in Chrome',async({page})=>{
  test.setTimeout(200000)
  const issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(['error','warning'].includes(m.type()))issues.push(m.text())})
  page.on('response',r=>{if(r.status()>=400)issues.push(r.status()+' '+r.url())})
  async function capture(name){
    await expect(page.locator('footer')).toHaveCount(1)
    await page.evaluate(async()=>{
      await document.fonts.ready
      await Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode()}))
    })
    for(const width of [320,390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900})
      const layout=await page.evaluate(()=>({
        w:document.documentElement.scrollWidth,
        gap:document.querySelector('footer').getBoundingClientRect().top-document.querySelector('main').getBoundingClientRect().bottom
      }))
      expect(layout.w,name+' '+width).toBeLessThanOrEqual(width)
      expect(layout.gap).toBeGreaterThanOrEqual(-1)
      await page.evaluate(()=>window.scrollTo(0,0))
      if(width===390||width===1440){
        const path='test-results/review-'+name+'-'+width+'.jpg'
        await page.screenshot({path,fullPage:true,quality:80,animations:'disabled'})
        if(name==='match')await page.locator('footer').screenshot({path:path.replace('match','footer')})
      }
    }
  }
  for(const [name,path] of Object.entries({home:'/',match:'/matches/demo',prediction:'/predictions',empty:'/leaderboard',insights:'/insights',login:'/login',signup:'/signup',error:'/missing'})){
    await page.goto(path)
    await expect(page.locator('h1')).toBeVisible()
    if(name==='home'){
      await expect(page.locator('.signal')).toHaveText('Live')
      await page.locator('footer a[href="/#how"]').click()
      await expect(page.locator('#how')).toBeInViewport()
      await page.locator('#how').screenshot({path:'test-results/review-how.jpg'})
      await page.locator('.bar .brand').click()
    }
    if(name==='empty')await expect(page.locator('.empty')).toBeVisible()
    if(name==='match')await expect(page.locator('.connection')).toHaveText('Live')
    if(name==='insights')await expect(page.locator('.performance')).toBeVisible()
    await capture(name)
    if(name==='match'){
      await page.getByRole('button',{name:'Commentary'}).click()
      await capture('timeline')
    }
  }
  await page.goto('/admin')
  await page.getByLabel('Email').fill('operator@example.test')
  await page.locator('#password').fill(process.env.QA_ADMIN)
  await page.locator('form .btn').click()
  await expect(page.getByText('Admin access verified by the server.')).toBeVisible()
  await capture('admin')
  await page.getByText('Log out',{exact:true}).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/profile')
  await page.locator('form a').click()
  await page.getByLabel('Name',{exact:true}).fill('Review Fan')
  await page.getByLabel('Email').fill('review@example.test')
  await page.locator('#password').fill(randomUUID())
  await page.locator('form .btn').click()
  await expect(page.locator('.profile')).toBeVisible()
  await page.reload()
  await expect(page.locator('.profile')).toBeVisible()
  await capture('profile')
  expect(issues).toEqual([])
})
