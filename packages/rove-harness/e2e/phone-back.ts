import type { Page } from "@playwright/test"

export const phoneBack = (page: Page): Promise<void> =>
  page.locator('[data-nav="back"]').filter({ visible: true }).last().click()
