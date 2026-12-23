export default defineBackground(() => {
  browser.action.onClicked.addListener(async ({ id }) => {
    if (id === undefined) return
    try {
      await browser.scripting.executeScript({ target: { tabId: id }, files: ["/game.js"] })
    } catch {                                        // browser pages and the web store don't allow extensions
      await browser.action.setBadgeText({ tabId: id, text: "✕" })
    }
  })
})
