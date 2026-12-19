import type { createError as h3CreateError } from 'h3'
declare global {
  const createError: typeof h3CreateError
}
export {}
