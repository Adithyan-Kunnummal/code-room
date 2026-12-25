import { expect, test, type Page } from '@playwright/test'

async function createRoom(page: Page) {
  await page.goto('/')
  await expect(page.getByText('Current user').locator('..').locator('p.font-semibold')).toBeVisible()
  await page.getByRole('button', { name: 'Create New Room' }).click()
  await page.waitForURL(/\/room\//)
  await expect(page.getByText('Loading document…')).toBeHidden()
}

/** New rooms start with a starter program; clear it for exact-text checks. */
async function clearEditor(page: Page) {
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
}

const editor = (page: Page) => page.locator('.cm-content')

test('two users edit, chat, rename and run in one room', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()

  await createRoom(a)
  await b.goto(a.url())
  await expect(b.getByText('Loading document…')).toBeHidden()

  // Live edits
  await clearEditor(a)
  await a.keyboard.type('console.log(1); console.error(2)')
  await expect(editor(b)).toContainText('console.log(1); console.error(2)')

  // Chat
  await b.getByLabel('Chat message').fill('hi from b')
  await b.getByRole('button', { name: 'Send message' }).click()
  await expect(a.getByText('hi from b')).toBeVisible()

  // Rename appears in the other tab
  await a.getByRole('button', { name: 'Rename main.js' }).click({ force: true })
  await a.getByLabel('File name').fill('renamed.js')
  await a.keyboard.press('Enter')
  await expect(b.getByRole('tab', { name: 'renamed.js' })).toBeVisible()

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

test('switching language is live and Run uses it', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()
  await createRoom(a)
  await b.goto(a.url())
  await expect(b.getByText('Loading document…')).toBeHidden()

  await a.getByLabel('Language').selectOption('python')
  await expect(b.getByRole('tab', { name: 'main.py' })).toBeVisible()
  await expect(editor(b)).toContainText('print("Hello, world!")')
  await b.getByRole('button', { name: 'Run' }).click()
  await expect(a.getByText('Hello, world!', { exact: true })).toBeVisible()
})

test('chat history survives a reload', async ({ page }) => {
  await createRoom(page)
  await page.getByLabel('Chat message').fill('remember me')
  await page.getByRole('button', { name: 'Send message' }).click()
  await page.reload()
  await expect(page.getByText('remember me')).toBeVisible()
})

test('opening several tabs at once never duplicates content', async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage()
  await createRoom(owner)
  await clearEditor(owner)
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
