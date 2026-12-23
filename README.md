# Ragequit

Drop a soldier onto any webpage and blow it to pieces, letter by letter. Exit and the page is back to normal.

```bash
npm install
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and pick `.output/chrome-mv3`. In Edge use `edge://extensions`.

Click the icon to start, and again (or Esc) to stop. Reload the extension after a new build. `npm run zip` makes the store upload.

It only gets access to the tab you click it on, and sends nothing anywhere. It can't run on browser pages or the Chrome Web Store.
