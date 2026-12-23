import { defineConfig } from "wxt"

export default defineConfig({
  manifest: {
    name: "Ragequit",
    description: "Drop a soldier onto any webpage and blow it to pieces, letter by letter.",
    permissions: ["activeTab", "scripting"],
    action: { default_title: "Ragequit: wreck this page" },
  },
})
