import { useMemo } from "react"
import { RichEditor } from "../editor/lazy-editor.ts"
import { useTextDoc } from "../editor/text-doc.ts"
import { Overlays } from "../shell/overlays.tsx"
import { DocGroup, DocTool } from "../ui/controls/doc-bar.tsx"
import { DOC_PAPER, DOC_STATE } from "../ui/controls/doc-paper.ts"
import { memory } from "./documents.tsx"

function picture(width: number, height: number, sky: string, ground: string): string {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const draw = canvas.getContext("2d")
  if (!draw) return ""
  const wash = draw.createLinearGradient(0, 0, 0, height)
  wash.addColorStop(0, sky)
  wash.addColorStop(0.7, "#c9d6e2")
  draw.fillStyle = wash
  draw.fillRect(0, 0, width, height)
  draw.fillStyle = ground
  draw.fillRect(0, height * 0.78, width, height * 0.22)
  for (const [x, w, h] of [
    [0.32, 0.12, 0.36],
    [0.47, 0.11, 0.6],
    [0.7, 0.2, 0.2],
  ] as const) {
    draw.fillStyle = "#6f7f92"
    draw.fillRect(width * x, height * (0.78 - h), width * w, height * h)
  }
  return canvas.toDataURL("image/jpeg", 0.8)
}

const sample = (): string => `![](${picture(1286, 900, "#0a2239", "#0a2239")})

414 Cinnamon 官方户型（与 #1908 面积一致）

![](${picture(1285, 858, "#3a5f9e", "#8a4f45")})

414 Light Street 楼体

- 优先 600–850 sqft（56–79㎡）或利用率高的 Studio、1B1B、ADU、Loft；小卫生间、少玄关和走廊，客厅能放下一张桌子。
- 偏现代装修、大窗、最好有独立洗烘、可靠停车；高层不是硬要求。
- 喜欢住宅周边有商业、咖啡店、散步环境；附近实际街景也要看。
- 未来车租赁预计 $700–1,000/月，因此以真实每月总支出、而非首年优惠为准。

## 2. 房源总览（未确认全包，不代表保证可租）

表里的价格是十二月中旬查到的，签约前再核对一次。

| 房源 | 面积 | 月租 |
| --- | --- | --: |
| 414 Light Street | 720 sqft | $2,350 |
| 414 Cinnamon | 690 sqft | $2,180 |

最后一段。
`

export function PaperPage() {
  const source = useMemo(() => {
    const made = memory(sample())
    Object.assign(window, { richDoc: made })
    return made
  }, [])
  const { doc, state } = useTextDoc(source, true)
  const none = () => {}
  return (
    <div className="fixed inset-0 flex bg-line">
      <div className={DOC_PAPER} data-paper="">
        {state.phase === "ready" && (
          <RichEditor
            doc={doc}
            label="plan.md"
            onNote={none}
            onQuote={none}
            lead={() => (
              <DocGroup>
                <DocTool look="mode" icon="page" label="View or edit" menu onClick={none} />
              </DocGroup>
            )}
            trail={
              <>
                <DocGroup>
                  <span className={DOC_STATE}>Saved</span>
                </DocGroup>
                <DocGroup>
                  <DocTool icon="message" label="Comments" onClick={none} />
                  <DocTool icon="send" label="Add to message" onClick={none} />
                </DocGroup>
                <DocGroup>
                  <DocTool look="words" icon="share-arrow" text="Share" label="Share" onClick={none} />
                </DocGroup>
                <DocGroup>
                  <DocTool look="round" icon="expand-corners" label="Expand" onClick={none} />
                </DocGroup>
                <DocGroup>
                  <DocTool look="round" icon="close" label="Close" onClick={none} />
                </DocGroup>
              </>
            }
          />
        )}
      </div>
      <Overlays />
    </div>
  )
}
