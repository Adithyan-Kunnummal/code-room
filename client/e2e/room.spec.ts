import { expect, test, type Page } from '@playwright/test'

async function createRoom(page: Page) {
  await page.goto('/')
  await expect(page.getByText('Current user').locator('..').locator('p.font-semibold')).toBeVisible()
  await page.getByRole('button', { name: 'Create New Room' }).click()
  await page.waitForURL(/\/room\//)
  await expect(page.getByText('Loading document…')).toBeHidden()
}

const editor = (page: Page) => page.locator('.cm-content')

test('two users edit, chat, rename and run in one room', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()

  await createRoom(a)
  await b.goto(a.url())
  await expect(b.getByText('Loading document…')).toBeHidden()

  // Live edits
  await editor(a).click()
  await a.keyboard.type('console.log(1); console.error(2)')
  await expect(editor(b)).toContainText('console.log(1); console.error(2)')

  // Chat
  await b.getByLabel('Chat message').fill('hi from b')
  await b.getByRole('button', { name: 'Send message' }).click()
  await expect(a.getByText('hi from b')).toBeVisible()

  // Rename appears in the other tab
  await a.getByRole('button', { name: 'Rename file' }).click()
  await a.getByLabel('File name').fill('renamed')
  await a.keyboard.press('Enter')
  await expect(b.getByText('renamed.js')).toBeVisible()

  // Run shows stdout and stderr
  await b.getByRole('button', { name: 'Run' }).click()
  await expect(b.getByText('Exited with code 0')).toBeVisible()
  await expect(b.locator('pre.text-danger')).toHaveText('2\n')

  // Saved content survives a reload, without duplication
  await a.keyboard.press('Control+s')
  await expect(a.getByText('Saved', { exact: true })).toBeVisible()
  await a.reload()
  await expect(editor(a)).toHaveText('console.log(1); console.error(2)')
})

test('opening several tabs at once never duplicates content', async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage()
  await createRoom(owner)
  await editor(owner).click()
  await owner.keyboard.type('const x = 1')
  await owner.keyboard.press('Control+s')
  await expect(owner.getByText('Saved', { exact: true })).toBeVisible()
  const url = owner.url()
  await owner.context().close()

  const pages = await Promise.all(
    Array.from({ length: 4 }, async () => (await browser.newContext()).newPage())
  )
  await Promise.all(pages.map((p) => p.goto(url)))
  for (const p of pages) await expect(editor(p)).toHaveText('const x = 1')
})

test('unknown rooms show a not-found screen', async ({ page }) => {
  await page.goto('/room/00000000-0000-4000-8000-00000000dead')
  await expect(page.getByText('Room not found')).toBeVisible()
  await page.goto('/chat')
  await expect(page).toHaveURL(/\/$/)
})
