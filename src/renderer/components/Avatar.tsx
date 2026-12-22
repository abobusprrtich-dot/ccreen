import { useRef, useState } from "react"
import { attempt, set, useApp } from "../app.ts"
import { squarePicture } from "../pictures.ts"
import { Button } from "./basics.tsx"

/** Your picture, or the first letter of your name. */
export function Avatar({ size = 22 }: { size?: number }) {
  const { settings, cli } = useApp(), name = settings.name || cli?.email?.split("@")[0] || "C", look = { width: size, height: size, fontSize: size * 0.5 }
  return settings.picture ? <img className="avatar" src={settings.picture} alt="" style={look} /> : <span className="avatar" aria-hidden="true" style={look}>{cli?.signedIn || settings.name ? name[0].toUpperCase() : "?"}</span>
}

/** Choose a picture, or drop one on the preview. */
export function PicturePicker() {
  const { settings } = useApp(), field = useRef<HTMLInputElement>(null), [over, setOver] = useState(false)
  const take = (file?: File | null) => { if (file) void attempt(async () => set({ picture: await squarePicture(file) })) }
  return (
    <span className={`ends picture-picker ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); take(e.dataTransfer.files[0]) }}>
      <Avatar size={44} />
      <Button onClick={() => field.current!.click()}>{settings.picture ? "Change…" : "Choose…"}</Button>
      {settings.picture && <Button onClick={() => set({ picture: "" })}>Remove</Button>}
      <input ref={field} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" aria-label="Picture file" onChange={(e) => { take(e.target.files?.[0]); e.target.value = "" }} />
    </span>
  )
}
