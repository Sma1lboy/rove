import { createMorph } from "morphicons/dom"
import { useLayoutEffect, useRef } from "react"
import {
  IconAdjustmentsHorizontal,
  IconAlertTriangle,
  IconApps,
  IconArchive,
  IconArchiveOff,
  IconArrowBackUp,
  IconArrowDown,
  IconArrowForwardUp,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconArrowsDiagonal,
  IconArrowsDiagonalMinimize2,
  IconArrowsExchange,
  IconArrowsSplit,
  IconAt,
  IconBell,
  IconBolt,
  IconBook,
  IconBookmark,
  IconBrandAppleFilled,
  IconBrandGithub,
  IconBrandWechat,
  IconBrandWindowsFilled,
  IconCalendar,
  IconCamera,
  IconChartLine,
  IconCheck,
  IconChecklist,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconCircleDot,
  IconClock,
  IconCloud,
  IconCloudComputing,
  IconCode,
  IconCookie,
  IconCopy,
  IconCornerUpLeft,
  IconCpu,
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconDeviceMobile,
  IconDots,
  IconDroplet,
  IconEdit,
  IconExclamationMark,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconFeather,
  IconFile,
  IconFileDiff,
  IconFileSearch,
  IconFileUpload,
  IconFilter2,
  IconFlag,
  IconFlame,
  IconFolder,
  IconGauge,
  IconGhost2,
  IconGift,
  IconGitBranch,
  IconGitFork,
  IconGitMerge,
  IconGitPullRequest,
  IconGripVertical,
  IconHammer,
  IconHandStop,
  IconHeartFilled,
  IconInbox,
  IconInfoCircle,
  IconKeyboard,
  IconKeyboardHide,
  IconLayoutKanban,
  IconLayoutSidebar,
  IconLayoutSidebarRight,
  IconLeaf,
  IconLetterT,
  IconLink,
  IconListCheck,
  IconMail,
  IconMapPin,
  IconMessage,
  IconMessageCircle,
  IconMicrophone,
  IconMinus,
  IconMoodSmile,
  IconPalette,
  IconPaperclip,
  IconPencil,
  IconPencilCheck,
  IconPhoto,
  IconPhotoOff,
  IconPinFilled,
  IconPlayerPlay,
  IconPlayerStopFilled,
  IconPlug,
  IconPlugConnected,
  IconPlus,
  IconPointFilled,
  IconPointer,
  IconPuzzle,
  IconQuestionMark,
  IconRefresh,
  IconRepeat,
  IconRobot,
  IconRun,
  IconSearch,
  IconSelect,
  IconSettings,
  IconShieldLock,
  IconShieldOff,
  IconShoppingCart,
  IconSkull,
  IconSlash,
  IconSparkles,
  IconSquare,
  IconStarFilled,
  IconTerminal2,
  IconTrash,
  IconTrophy,
  IconUsersGroup,
  IconUsersPlus,
  IconWorld,
  IconX,
} from "@tabler/icons-react"

const ICONS = {
  add: IconPlus,
  "adjustments-horizontal": IconAdjustmentsHorizontal,
  "alert-triangle": IconAlertTriangle,
  apps: IconApps,
  archive: IconArchive,
  "archive-off": IconArchiveOff,
  "arrow-down": IconArrowDown,
  "arrow-left": IconArrowLeft,
  "arrow-right": IconArrowRight,
  "arrow-up": IconArrowUp,
  "arrows-exchange": IconArrowsExchange,
  "arrows-split": IconArrowsSplit,
  at: IconAt,
  bell: IconBell,
  bolt: IconBolt,
  book: IconBook,
  bookmark: IconBookmark,
  "brand-apple-filled": IconBrandAppleFilled,
  "brand-github": IconBrandGithub,
  "brand-wechat": IconBrandWechat,
  "brand-windows-filled": IconBrandWindowsFilled,
  calendar: IconCalendar,
  camera: IconCamera,
  chart: IconChartLine,
  check: IconCheck,
  checklist: IconChecklist,
  "chevron-down": IconChevronDown,
  "chevron-left": IconChevronLeft,
  "chevron-right": IconChevronRight,
  "chevron-up": IconChevronUp,
  "circle-dot": IconCircleDot,
  clock: IconClock,
  close: IconX,
  cloud: IconCloud,
  "cloud-computing": IconCloudComputing,
  code: IconCode,
  collapse: IconArrowsDiagonalMinimize2,
  cookie: IconCookie,
  copy: IconCopy,
  "corner-up-left": IconCornerUpLeft,
  cpu: IconCpu,
  delete: IconTrash,
  "device-desktop": IconDeviceDesktop,
  "device-laptop": IconDeviceLaptop,
  "device-mobile": IconDeviceMobile,
  droplet: IconDroplet,
  edit: IconPencil,
  "edit-box": IconEdit,
  "exclamation-mark": IconExclamationMark,
  expand: IconArrowsDiagonal,
  external: IconExternalLink,
  eye: IconEye,
  "eye-off": IconEyeOff,
  feather: IconFeather,
  file: IconFile,
  "file-diff": IconFileDiff,
  "file-search": IconFileSearch,
  "file-upload": IconFileUpload,
  filter: IconFilter2,
  flag: IconFlag,
  flame: IconFlame,
  folder: IconFolder,
  forward: IconArrowForwardUp,
  gauge: IconGauge,
  ghost: IconGhost2,
  gift: IconGift,
  "git-branch": IconGitBranch,
  "git-fork": IconGitFork,
  "git-merge": IconGitMerge,
  "git-pull-request": IconGitPullRequest,
  "grip-vertical": IconGripVertical,
  "hand-stop": IconHandStop,
  hammer: IconHammer,
  "heart-filled": IconHeartFilled,
  inbox: IconInbox,
  "info-circle": IconInfoCircle,
  keyboard: IconKeyboard,
  "keyboard-hide": IconKeyboardHide,
  "layout-kanban": IconLayoutKanban,
  "layout-sidebar": IconLayoutSidebar,
  "layout-sidebar-right": IconLayoutSidebarRight,
  leaf: IconLeaf,
  "letter-t": IconLetterT,
  link: IconLink,
  "list-check": IconListCheck,
  mail: IconMail,
  "map-pin": IconMapPin,
  message: IconMessage,
  "message-circle": IconMessageCircle,
  microphone: IconMicrophone,
  minus: IconMinus,
  "mood-smile": IconMoodSmile,
  more: IconDots,
  palette: IconPalette,
  paperclip: IconPaperclip,
  "pencil-check": IconPencilCheck,
  photo: IconPhoto,
  "photo-off": IconPhotoOff,
  "pin-filled": IconPinFilled,
  play: IconPlayerPlay,
  plug: IconPlug,
  "plug-connected": IconPlugConnected,
  "point-filled": IconPointFilled,
  pointer: IconPointer,
  puzzle: IconPuzzle,
  "question-mark": IconQuestionMark,
  refresh: IconRefresh,
  repeat: IconRepeat,
  reply: IconArrowBackUp,
  robot: IconRobot,
  run: IconRun,
  search: IconSearch,
  select: IconSelect,
  settings: IconSettings,
  "shield-lock": IconShieldLock,
  "shield-off": IconShieldOff,
  "shopping-cart": IconShoppingCart,
  skull: IconSkull,
  slash: IconSlash,
  sparkles: IconSparkles,
  square: IconSquare,
  "star-filled": IconStarFilled,
  stop: IconPlayerStopFilled,
  terminal: IconTerminal2,
  undo: IconArrowBackUp,
  "users-group": IconUsersGroup,
  "users-plus": IconUsersPlus,
  trophy: IconTrophy,
  world: IconWorld,
} as const

export type IconName = keyof typeof ICONS

const STEP = { xs: "size-3!", sm: "size-3.5!", md: "size-4!", lg: "size-5.5!", xl: "size-7!" } as const
const NARROW = {
  xs: "narrow:size-3!",
  sm: "narrow:size-3.5!",
  md: "narrow:size-4!",
  lg: "narrow:size-5.5!",
  xl: "narrow:size-7!",
} as const

export type IconSize = keyof typeof STEP

const FIT: Partial<Record<IconName, string>> = {
  clock: "*:scale-88",
  copy: "*:scale-88",
  delete: "*:scale-88",
  "users-plus": "*:scale-88",
  world: "*:scale-80",
}

type Shape = [string, Record<string, string>][]

const shapeOf = (svg: SVGSVGElement): Shape | null =>
  svg.getAttribute("fill") === "currentColor"
    ? null
    : [...svg.children].map((el) => [el.tagName, Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]))])

function useMorphFromLast(name: IconName) {
  const ref = useRef<SVGSVGElement>(null)
  const last = useRef<Shape | null | undefined>(undefined)
  const drawn = useRef<IconName | null>(null)
  useLayoutEffect(() => {
    const svg = ref.current
    if (!svg || drawn.current === name) return
    drawn.current = name
    const from = last.current
    const to = shapeOf(svg)
    last.current = to
    if (!from || !to) return
    for (const el of svg.children) el.setAttribute("visibility", "hidden")
    const path = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"))
    const morph = createMorph(path, from, { reducedMotion: "user", strokeWidth: 1.33 })
    morph.morphTo(to, "snappy")
    return () => morph.destroy()
  }, [name])
  return ref
}

export function Icon(props: {
  readonly name: IconName
  readonly size?: IconSize
  readonly narrow?: IconSize
  readonly className?: string
}) {
  const Glyph = ICONS[props.name]
  const ref = useMorphFromLast(props.name)
  return (
    <Glyph
      ref={ref}
      stroke={1.33}
      className={[
        "flex-none *:origin-center *:[vector-effect:non-scaling-stroke]",
        STEP[props.size ?? "sm"],
        props.narrow && NARROW[props.narrow],
        FIT[props.name],
        props.className,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-hidden="true"
    />
  )
}
