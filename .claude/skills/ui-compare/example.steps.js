const toMods = async ({ d, live, ping, wait }) => {
  const ext = d.querySelector("[data-nav=extensions]")
  ping(d, ext, "点这里")
  await wait(900)
  if (!live()) return false
  ext.click()
  await wait(900)
  const add = d.querySelector("[data-ext-row=add]")
  ping(d, add, "点 Add mod")
  await wait(1100)
  if (!live()) return false
  add.click()
  await wait(1100)
  return true
}
const modsTitle = (d) => [...d.querySelectorAll("h1")].find((e) => e.textContent.trim() === "Mods")

const STEPS = [
  {
    id: "engine",
    title: "新建时选引擎",
    modes: ["desktop"],
    before: "不能用的引擎只是颜色淡一点",
    after: "装了但没登录的引擎后面写「sign in first」",
    async go({ d, after, live, ping, wait }) {
      const chip = d.querySelector("[data-field=engine]")
      ping(d, chip, "点引擎")
      await wait(900)
      if (!live()) return
      chip.click()
      await wait(500)
      const menu = d.querySelector("[role=menuitemradio]")?.parentElement
      ping(d, menu, after ? "没登录的引擎后面写了原因" : "Copilot 只是淡一点，没说为什么")
    },
  },
  {
    id: "mod",
    title: "模组页",
    modes: ["phone"],
    before: "点 Add mod 落到一页空话",
    after: "一层列表，开关在行上；添加在底部按钮里，点开是抽屉",
    async go(ctx) {
      const { d, after, live, ping, wait } = ctx
      if (!(await toMods(ctx))) return
      if (!after) return ping(d, modsTitle(d), "落到这页空话，只能返回")
      ping(d, modsTitle(d).parentElement.nextElementSibling, "一层列表，开关直接在行上")
      await wait(2200)
      if (!live()) return
      const bar = d.querySelector("[data-new-task-bar]")
      ping(d, bar, "添加放在拇指够得到的地方")
      await wait(1400)
      if (!live()) return
      bar.click()
      await wait(900)
      ping(d, d.querySelector("[data-add-mod]"), "抽屉里装：填地址，或从市场里挑")
    },
  },
]

const NOTES = ["这一轮撤掉的", "搜索放大镜、收件箱行尾的回复箭头，代码已还原。"]
