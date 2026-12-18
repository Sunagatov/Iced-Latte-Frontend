const id = process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?.trim()

export const GOOGLE_ANALYTICS_MEASUREMENT_ID =
  id && /^G-[A-Z0-9]+$/.test(id) ? id : undefined
