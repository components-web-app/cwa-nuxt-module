// Percent-encodes the non-ASCII characters of the path request header.
export function encodePathHeader(path: string | undefined) {
  return path?.replace(/[\u0080-￿]+/g, encodeURIComponent)
}
