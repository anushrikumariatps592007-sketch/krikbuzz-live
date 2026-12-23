import {test,expect} from '@playwright/test'
test('public scorecard survives offline navigation',async({page,context})=>{
  await page.goto('/matches/demo')
  await page.evaluate(async()=>{
    await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(()=>localStorage.getItem('kb:score'))
  await context.setOffline(true)
  await page.goto('/matches/demo')
  await expect(page.locator('h1')).toHaveText('Offline scorecard')
  await expect(page.locator('h2').first()).toContainText('ov)')
  await expect(page.locator('#stamp')).toContainText('Not live')
})
