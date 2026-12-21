import { useId } from "react"
import type { DesktopBrowserImportSourceId } from "../../browser/desktop-browser.ts"

const SIZE = {
  sm: "size-4",
  md: "size-5",
} as const

export function BrowserLogo({
  id,
  size = "md",
}: {
  readonly id: DesktopBrowserImportSourceId
  readonly size?: keyof typeof SIZE
}) {
  const uid = useId()
  const cls = `${SIZE[size]} flex-none`

  switch (id) {
    case "chrome":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.7 4.34A9.97 9.97 0 0 1 12 2Z" fill="#EA4335" />
          <path d="M20.66 7A10 10 0 0 1 12 22l4.33-7.5A5 5 0 0 0 12 7h8.66Z" fill="#FBBC05" />
          <path
            d="M12 22A10 10 0 0 1 4.7 4.34l2.97 5.16A5 5 0 0 0 12 17a4.96 4.96 0 0 0 4.33-2.5L12 22Z"
            fill="#34A853"
          />
          <circle cx="12" cy="12" r="4.5" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3.4" fill="#4285F4" />
        </svg>
      )

    case "chromium":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.7 4.34A9.97 9.97 0 0 1 12 2Z" fill="#1D4ED8" />
          <path d="M20.66 7A10 10 0 0 1 12 22l4.33-7.5A5 5 0 0 0 12 7h8.66Z" fill="#93C5FD" />
          <path
            d="M12 22A10 10 0 0 1 4.7 4.34l2.97 5.16A5 5 0 0 0 12 17a4.96 4.96 0 0 0 4.33-2.5L12 22Z"
            fill="#60A5FA"
          />
          <circle cx="12" cy="12" r="4.5" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3.4" fill="#3B82F6" />
        </svg>
      )

    case "arc":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-arc`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#4F7BFF" />
              <stop offset="0.55" stopColor="#7C5CFF" />
              <stop offset="1" stopColor="#FF6B8B" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill={`url(#${uid}-arc)`} />
          <path
            d="M7 17.5V12a5 5 0 0 1 10 0v5.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M9.6 17.5V13a2.4 2.4 0 0 1 4.8 0v4.5"
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity="0.85"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      )

    case "safari":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-saf`} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#35B8FF" />
              <stop offset="1" stopColor="#1B6CE5" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="10" fill={`url(#${uid}-saf)`} />
          <circle cx="12" cy="12" r="8.2" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.9" />
          <polygon points="12,12 17.4,6.6 14.1,14.1" fill="#FF3B30" />
          <polygon points="12,12 6.6,17.4 9.9,9.9" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="1.1" fill="#E5E7EB" />
        </svg>
      )

    case "firefox":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-ff`} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFCB3B" />
              <stop offset="0.45" stopColor="#FF7139" />
              <stop offset="1" stopColor="#E62154" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="10" fill={`url(#${uid}-ff)`} />
          <circle cx="12.5" cy="12.5" r="4.8" fill="#6F42E5" />
          <path
            d="M15.6 5.2c1.2 1.2 1.8 2.8 1.5 4.4-.5-1.1-1.6-1.7-2.8-1.6 1.5 1.3 2.1 3.4 1.3 5.3-.9 2.2-3.4 3.4-5.7 2.6-2-.7-3.2-2.7-3-4.8.2-1.8 1.3-3.3 2.9-4.1-.7 1.3-.5 2.9.5 3.9 1.1 1.1 2.9 1.1 4.1 0 1.4-1.3 1.4-3.7 1.2-5.7Z"
            fill="#FFE066"
            fillOpacity="0.92"
          />
        </svg>
      )

    case "zen":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#202020" />
          <circle cx="12" cy="12" r="7.5" fill="none" stroke="#F76F53" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="4.4" fill="none" stroke="#F76F53" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="1.8" fill="#F76F53" />
        </svg>
      )

    case "brave":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5.5 4.2 12 2l6.5 2.2 1.8 4.4-2.1 9.1L12 22l-6.2-4.3-2.1-9.1 1.8-4.4Z" fill="#FB542B" />
          <path d="M12 5.4 16.4 8l-1.2 6.8L12 17.5l-3.2-2.7L7.6 8 12 5.4Z" fill="#FFFFFF" />
          <path d="M12 8.2 14.3 9.7 12 14.5 9.7 9.7 12 8.2Z" fill="#FB542B" />
        </svg>
      )

    case "edge":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-edge`} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2EE59D" />
              <stop offset="0.5" stopColor="#00B4D8" />
              <stop offset="1" stopColor="#0066CC" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="10" fill={`url(#${uid}-edge)`} />
          <path
            d="M19.8 14.6A8.5 8.5 0 0 1 12 20.5a8.5 8.5 0 0 1-5.8-2.3c2.4.7 5.2.3 6.8-1.4-2.8.4-5.5-1.1-6.2-3.7-.7-2.6.8-5.3 3.4-6 2.5-.7 5.1.8 5.8 3.2.4 1.3.1 2.7-.7 3.7h4.5Z"
            fill="#0D57A6"
            fillOpacity="0.55"
          />
          <circle cx="12.2" cy="12.2" r="3.2" fill="#FFFFFF" />
        </svg>
      )

    case "vivaldi":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#EF3939" />
          <path
            d="M6.8 7.5 11.4 16.8a.7.7 0 0 0 1.2 0l4.6-9.3c.3-.7-.2-1.5-.9-1.5h-.2c-.6 0-1.1.4-1.3 1l-1.9 4.2a1.7 1.7 0 0 1-3.1-.1L8.5 7.4c-.3-.6-.9-1-1.5-.8-.5.1-.5.6-.2.9Z"
            fill="#FFFFFF"
          />
        </svg>
      )

    case "opera":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#FF1B2D" />
          <ellipse cx="12" cy="12" rx="4.2" ry="6.6" fill="#141413" />
        </svg>
      )

    case "dia":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-dia`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#6366F1" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="20" height="20" rx="6" fill={`url(#${uid}-dia)`} />
          <path d="M8.5 7.5h3.2a4.5 4.5 0 0 1 0 9H8.5v-9Z" fill="none" stroke="#FFFFFF" strokeWidth="2.1" />
        </svg>
      )

    case "helium":
      return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#38BDF8" />
          <circle cx="12" cy="12" r="5" fill="#0F172A" />
          <circle cx="12" cy="12" r="2.2" fill="#E0F2FE" />
        </svg>
      )
  }
}
