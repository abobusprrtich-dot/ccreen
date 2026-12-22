import type { Picture } from "./conversation.ts"

const addresses = new WeakMap<Blob, string>()
const forget = new FinalizationRegistry<string>((url) => URL.revokeObjectURL(url))

const toBlob = (p: Picture) => (p.blob ??= new Blob([Uint8Array.from(atob(p.data ?? ""), (c) => c.charCodeAt(0))], { type: p.media }))

/** An address for this picture. The memory behind it is released together with the picture. */
export function pictureUrl(p: Picture): string {
  const blob = toBlob(p)
  let url = addresses.get(blob)
  if (!url) { url = URL.createObjectURL(blob); addresses.set(blob, url); forget.register(blob, url) }
  return url
}
/** The text form, which the CLI needs. */
export async function pictureData(p: Picture): Promise<string> {
  if (p.data !== undefined) return p.data
  const bytes = new Uint8Array(await p.blob!.arrayBuffer())
  let text = ""
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}

/** The middle of a picture as a small square, ready to be kept in the settings. */
export async function squarePicture(file: Blob, size = 256): Promise<string> {
  const image = await createImageBitmap(file).catch(() => { throw new Error("This file is not a picture that can be shown here.") })
  const side = Math.min(image.width, image.height), canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const area = canvas.getContext("2d")!
  area.imageSmoothingQuality = "high"
  area.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
  image.close()
  return canvas.toDataURL("image/webp", 0.9)
}
