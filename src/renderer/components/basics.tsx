import { type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { keys } from "../bridge.ts"
import { Icon } from "./Icon.tsx"

type Press = ButtonHTMLAttributes<HTMLButtonElement>
export const IconButton = ({ icon, label, size, className = "", hint, ...rest }: { icon: string; label: string; size?: number; hint?: string } & Press) =>
  <button type="button" className={`icon ${className}`} title={hint ? `${label} (${keys(hint)})` : label} aria-label={label} {...rest}><Icon name={icon} size={size ?? 18} /></button>

export const Button = ({ strong, danger, children, className = "", ...rest }: { strong?: boolean; danger?: boolean } & Press) =>
  <button type="button" className={`button ${strong ? "strong" : ""} ${danger ? "danger" : ""} ${className}`} {...rest}>{children}</button>

export const Switch = ({ on, change, label }: { on: boolean; change: (on: boolean) => void; label: string }) =>
  <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => change(!on)}><span /></button>

export function Segments<T extends string>({ value, options, change, label }: { value: T; options: readonly (readonly [T, string])[]; change: (value: T) => void; label: string }) {
  const move = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const at = options.findIndex(([id]) => id === value)
    change(options[(at + step + options.length) % options.length][0])
    const buttons = (e.currentTarget as HTMLElement).querySelectorAll("button")
    buttons[(at + step + options.length) % options.length].focus()
  }
  return (
    <div className="segments" role="radiogroup" aria-label={label} onKeyDown={move}>
      {options.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={id === value} tabIndex={id === value ? 0 : -1} onClick={() => change(id)}>{name}</button>)}
    </div>
  )
}

export function Finder({ hint, value, change, autoFocus, onKeyDown }: { hint: string; value: string; change: (value: string) => void; autoFocus?: boolean; onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void }) {
  return <label className="finder"><Icon name="Search" size={17} /><input value={value} placeholder={hint} aria-label={hint} autoFocus={autoFocus} spellCheck={false} onChange={(e) => change(e.target.value)} onKeyDown={onKeyDown} />{value && <IconButton icon="X" label="Clear" size={14} className="small" onClick={() => change("")} />}</label>
}

/** A button that says for a moment that it copied something. */
export function CopyButton({ text, label = "Copy", size = 16, className }: { text: () => string; label?: string; size?: number; className?: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  return <IconButton icon={done ? "Check" : "Copy"} label={done ? "Copied" : label} size={size} className={className} onClick={() => { void navigator.clipboard.writeText(text()); setDone(true); clearTimeout(timer.current); timer.current = window.setTimeout(() => setDone(false), 1400) }} />
}

/** A text field that grows with its content. */
export function GrowingText({ value, change, max = 240, ...rest }: { value: string; change: (value: string) => void; max?: number } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = box.current; if (el) { el.style.height = "0"; el.style.height = `${Math.min(max, el.scrollHeight)}px`; el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden" } }, [value, max])
  return <textarea ref={box} rows={1} value={value} onChange={(e) => change(e.target.value)} {...rest} />
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>
export const Counts = ({ plus, minus }: { plus: number; minus: number }) => <>{plus > 0 && <span className="plus">+{plus.toLocaleString("en-US")}</span>}{minus > 0 && <span className="minus">−{minus.toLocaleString("en-US")}</span>}</>
