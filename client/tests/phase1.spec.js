import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'

for (const width of [320,390,768,1024,1440,1920]) {
  test('responsive navigation and pages at '+width,async({page})=>{
    await page.setViewportSize({width,height:900})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    for(const path of ['/','/login','/signup','/predictions','/leaderboard','/insights','/matches/demo']){
      await page.goto(path)
      await expect(page.locator('h1')).toBeVisible()
      await page.evaluate(()=>document.fonts.ready)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if(path==='/' && [390,1440].includes(width)) {
        await page.screenshot({path:'test-results/home-'+width+'.jpg',fullPage:true,quality:80})
      }
    }
    await expect(page.locator('.connection')).toHaveText('Live')
    await page.getByRole('button',{name:'Commentary'}).click()
    await expect(page.getByRole('heading',{name:'Ball by ball'})).toBeVisible()
    await expect(page.locator('.timeline li').first()).toBeVisible({timeout:7000})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(width<=1190) await page.getByRole('button',{name:'Menu'}).click()
    await page.getByRole('link',{name:'Home',exact:true}).click()
    await expect(page).toHaveURL('/')
    expect(errors).toEqual([])
  })
}

test('fan registration, profile, logout and protected login', async({page})=>{
  const email='browser-'+randomUUID()+'@example.test'
  const password=randomUUID()
  await page.goto('/profile')
  await expect(page).toHaveURL('/login')
  await page.locator('form').getByRole('link',{name:'Sign up',exact:true}).click()
  await page.getByLabel('Name',{exact:true}).fill('Browser QA')
  await page.getByLabel('Email').fill(email)
  await page.locator('#password').fill(password)
  await page.getByRole('button',{name:'Create account'}).click()
  await expect(page.getByText(email)).toBeVisible()
  await page.getByRole('button',{name:'Log out'}).click()
  await page.getByLabel('Email').fill(email)
  await page.locator('#password').fill('incorrect')
  await page.getByRole('button',{name:'Log in'}).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect')
  await page.locator('#password').fill(password)
  await page.getByRole('button',{name:'Log in'}).click()
  await expect(page.getByText(email)).toBeVisible()
  await page.reload()
  await expect(page.getByText(email)).toBeVisible()
  await page.goto('/admin')
  await expect(page).toHaveURL('/profile')
  await page.getByRole('button',{name:'Log out'}).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/admin')
  await expect(page).toHaveURL('/login')
})
