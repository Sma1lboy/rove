export const hooks = {
  attr(_el: any, _name: string) {},
  kids(_p: any) {},
  gone(_c: any) {},
  moved(_c: any) {},
  text(_t: any) {},
  geo(_el: any): number[] {
    return [0, 0, 0, 0, 0, 0, 0, 0]
  },
  scroll(_el: any) {},
  fade(_el: any) {},
  value(_el: any) {},
  focus(_el: any) {},
  select(_el: any) {},
  computed(_el: any): any {
    return {}
  },
  selection(_selection: any) {},
  rangeRects(_range: any): any[] {
    return []
  },
  getAnimations(_el: any, _options?: { subtree?: boolean }): any[] {
    return []
  },
  animate(_el: any, _frames?: any, _options?: any): any {
    return {
      cancel() {},
      finish() {},
      play() {},
      pause() {},
      playState: "finished",
      finished: Promise.resolve(),
      addEventListener() {},
      set onfinish(f: any) {
        queueMicrotask(f)
      },
    }
  },
}
