import demo from "../../../packages/rove-web/vite.demo.config.ts"

export default {
  ...demo,
  build: {
    ...demo.build,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { input: "demo.html", output: { codeSplitting: false } },
  },
}
