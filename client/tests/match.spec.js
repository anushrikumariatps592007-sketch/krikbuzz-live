import {test,expect} from '@playwright/test'

for(const width of [1440,390]){
  test('persisted score, timeline and live refresh at '+width,async({page})=>{
    await page.setViewportSize({width,height:960})
    await page.goto('/matches/demo')
    const score=page.getByTestId('score')
    const current=page.locator('.timeline li').first()
    await expect(score).toBeVisible()
    await expect(page.getByRole('table',{name:'Batting scorecard'})).toBeVisible()
    await expect(page.getByRole('table',{name:'Bowling scorecard'})).toBeVisible()
    await expect(current).toBeVisible()
    const first=Number(await current.getAttribute('data-seq'))
    await expect.poll(async()=>Number(await current.getAttribute('data-seq')),{timeout:8000}).toBeGreaterThan(first)
    const frame=await page.evaluate(()=>({
      seq:Number(document.querySelector('.timeline li').dataset.seq),
      score:document.querySelector('[data-testid=score]').textContent,
      recent:document.querySelectorAll('.delivery-row .outcome').length,
      width:document.documentElement.scrollWidth
    }))
    expect(frame.width).toBeLessThanOrEqual(width)
    const {balls}=await (await page.request.get('/api/matches/demo/balls?since='+(frame.seq-1))).json()
    const ball=balls[0]
    expect(ball.seq).toBe(frame.seq)
    expect(frame.score).toEqual(ball.score.runs+'/'+ball.score.wickets)
    expect(frame.recent).toBeGreaterThan(0)
    expect(frame.recent).toBeLessThanOrEqual(6)
    await page.screenshot({path:'test-results/scorecard-'+width+'.png',fullPage:true})
    if(ball.innings===2) {
      const switcher=page.locator('.innings-switch button')
      await expect(page.getByText('Target',{exact:true})).toBeVisible()
      await switcher.first().click()
      await expect(switcher.first()).toHaveAttribute('aria-pressed','true')
      await expect(page.locator('.timeline li').first().locator('b')).toHaveText(
        (await switcher.first().innerText()).split(' ')[1]
      )
      await switcher.last().click()
      await expect(switcher.last()).toHaveAttribute('aria-pressed','true')
    }
    await page.getByRole('button',{name:'Commentary'}).click()
    const seqs=await page.locator('.timeline li').evaluateAll(rows=>rows.map(r=>Number(r.dataset.seq)))
    expect(seqs.length).toBeGreaterThan(0)
    expect(seqs.every((n,i)=>!i||seqs[i-1]===n+1)).toBe(true)
    if(width===1440) await page.screenshot({path:'test-results/timeline.png'})
  })
}

test('empty commentary state before play, then real scores after network recovery',async({page})=>{
  // Hold the stream until the empty HTTP snapshot has actually rendered.
  let resume
  const gate=new Promise(resolve=>{resume=resolve})
  await page.routeWebSocket('**/ws**',async socket=>{
    await gate
    socket.connectToServer()
  })
  // Exercise the Phase 1 empty state using a test-only response before the first delivery.
  await page.route('**/api/matches',async route=>{
    const response=await route.fetch()
    const {matches:[match]}=await response.json()
    match.history=[]
    match.startSeq=match.head+1
    match.lastBalls=[]
    await route.fulfill({json:{matches:[match]}})
  })
  await page.goto('/matches/demo')
  await page.getByRole('button',{name:'Commentary'}).click()
  await expect(page.getByText('No deliveries recorded.')).toBeVisible()
  resume()
  await page.unroute('**/api/matches')
  await page.context().setOffline(true)
  await expect(page.locator('.connection')).toHaveText('Offline')
  await page.context().setOffline(false)
  await page.getByRole('button',{name:'Refresh connection'}).click()
  await expect(page.locator('.timeline li').first()).toBeVisible()
})
