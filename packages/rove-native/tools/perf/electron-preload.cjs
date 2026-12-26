// Loaded with `Rove.app/Contents/MacOS/Rove -r`: keeps the benchmark window out of the user's face.
const { app } = require("electron")
app.on("browser-window-created", (_event, win) => {
  win.show = () => win.showInactive()
  win.focus = () => {}
  if (win.isResizable()) win.setBounds({ width: 1440, height: 900 })
})
