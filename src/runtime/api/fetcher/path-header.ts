export function encodePathHeader(path: string | undefined) {
  return path?.replace(/[\u0080-￿]+/g, encodeURIComponent)
}
