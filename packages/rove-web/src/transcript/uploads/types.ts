export type AttachmentStatus = "uploading" | "waiting" | "failed" | "restoring"

export interface Attachment {
  readonly id: string
  readonly name: string
  readonly size?: number
  readonly mime: string
  readonly thumb?: string
  readonly path?: string
  readonly kind?: string
  readonly status?: AttachmentStatus
  readonly done?: number
  readonly error?: string
  readonly canRetry?: boolean
  readonly uploadId?: string
  readonly offset?: number
  readonly gone?: true
  readonly sentFrom?: string
}

export interface StoredFile {
  readonly path: string
  readonly name: string
  readonly kind?: string
}

export type Outcome =
  | { readonly ok: true; readonly path: string; readonly kind: string }
  | { readonly ok: false; readonly error?: Error; readonly removed?: boolean }
