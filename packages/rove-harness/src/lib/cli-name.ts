import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-daemon/compat-env"

export const DEFAULT_CLI_NAME = ROVE_PRODUCT_NAME

export function displayProductName(name = DEFAULT_CLI_NAME): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}
