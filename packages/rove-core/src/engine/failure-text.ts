export function isTransientFailureText(message: string): boolean {
  return /unable to connect|fetch failed|network error|connection (error|refused|reset|closed)|socket hang up|econn(refused|reset)|etimedout|enotfound|eai_again|\b50[0234]\b|internal server error|bad gateway|service unavailable|gateway timeout/i.test(
    message,
  )
}
