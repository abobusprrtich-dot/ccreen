import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { changed, closeLayer, type Dialog, dismiss, type Layer, type MenuItem, state, useApp, useLayer } from "../app.ts"
import { keys } from "../bridge.ts"
import { Button, IconButton } from "./basics.tsx"
import { Icon } from "./Icon.tsx"

/** Finds a place next to the button that stays inside the window. */
function usePlace(anchor: DOMRect, side: Layer["side"], redo: unknown) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!, width = el.offsetWidth, height = el.offsetHeight, gap = 6, edge = 8
    let left = anchor.left, top = side === "above" ? anchor.top - height - gap : anchor.bottom + gap
    if (side === "right") { left = anchor.right + gap; top = anchor.top - 6; if (left + width > innerWidth - edge) left = anchor.left - width - gap }
    else if (side === "above" && top < edge && innerHeight - anchor.bottom > anchor.top) top = anchor.bottom + gap
    else if (side === "below" && top + height > innerHeight - edge && anchor.top > innerHeight - anchor.bottom) top = anchor.top - height - gap
    if (left + width > innerWidth - edge) left = Math.max(edge, side !== "right" && anchor.width ? Math.min(anchor.right - width, innerWidth - width - edge) : innerWidth - width - edge)
    el.style.left = `${Math.max(edge, left)}px`
    el.style.top = `${Math.max(edge, Math.min(top, innerHeight - height - edge))}px`
    el.style.visibility = "visible"
  }, [anchor, side, redo])
  return box
}

function Menu({ anchor, side, items, title, width, close, first, enter }: { anchor: DOMRect; side: Layer["side"]; items: (MenuItem | "line")[]; title?: string; width?: number; close: (all: boolean) => void; first: boolean; enter?: () => void }) {
  const [sub, setSub] = useState<{ item: MenuItem; items: (MenuItem | "line")[]; anchor: DOMRect } | null>(null)
  const later = useRef<ReturnType<typeof setTimeout>>(undefined), stay = () => clearTimeout(later.current)
  useEffect(() => stay, [])
  const show = (item: MenuItem | null, el?: Element) => { stay(); if (item !== (sub?.item ?? null)) setSub(item && { item, items: item.more!(), anchor: el!.getBoundingClientRect() }) }
  // The way to an open submenu crosses other lines. Only a pointer that stays on one of them means it.
  const over = (item: MenuItem, el: Element) => { stay(); const next = item.more ? item : null; if (!sub) { if (next) show(next, el) } else if (next !== sub.item) later.current = setTimeout(() => show(next, el), 220) }
  const box = usePlace(anchor, side, items)
  useEffect(() => { (first ? box.current : box.current?.querySelector<HTMLElement>("[role=menuitem]"))?.focus() }, [])
  const pick = (item: MenuItem, el: Element) => {
    if (item.disabled) return
    if (item.more) return show(item, el)
    close(true)
    item.act?.()
  }
  const keyDown = (e: KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>(":scope > button:not(:disabled)")], at = all.indexOf(document.activeElement as HTMLElement)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") all[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + all.length) % all.length]?.focus()
    else if (e.key === "Home") all[0]?.focus()
    else if (e.key === "End") all.at(-1)?.focus()
    else if (e.key === "ArrowRight" && document.activeElement?.getAttribute("aria-haspopup")) (document.activeElement as HTMLElement).click()
    else if (e.key === "ArrowLeft" && !first) close(false)
    else if (e.key === "Escape") close(first)
    else if (e.key === "Tab") close(true)
    else if (/^[1-9]$/.test(e.key) && items.some((x) => x !== "line" && x.hint === e.key)) all.find((b) => b.dataset.key === e.key)?.click()
    else if (e.key.length === 1 && e.key !== " ") all.find((b, i) => i > at && b.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return <>
    <div ref={box} className={`menu from-${side}`} role="menu" onPointerEnter={enter} tabIndex={-1} style={{ width, visibility: "hidden" }} onKeyDown={keyDown}>
      {title && <div className="menu-title">{title}</div>}
      {items.map((item, i) => item === "line" ? <hr key={i} /> : (
        <button key={i} type="button" role="menuitem" data-key={item.hint} aria-haspopup={item.more ? "menu" : undefined} aria-current={item.on || undefined} disabled={item.disabled} className={item.danger ? "danger" : ""}
          onPointerEnter={(e) => over(item, e.currentTarget)} onClick={(e) => pick(item, e.currentTarget)}>
          {item.icon && <Icon name={item.icon} size={17} />}<span className="grow"><span>{item.label}</span>{item.badge && <em className="badge">{item.badge}</em>}{item.note && <small>{item.note}</small>}</span>
          {item.value && <span className="dim">{item.value}</span>}{item.hint && !(item.on && /^\d$/.test(item.hint)) && <kbd>{keys(item.hint)}</kbd>}{item.on && <Icon name="Check" size={16} />}{item.more && <Icon name="ChevronRight" size={16} />}{item.out && <Icon name="ArrowUpRight" size={15} />}
        </button>
      ))}
    </div>
    {sub && <Menu key={sub.anchor.y} enter={stay} anchor={sub.anchor} side="right" items={sub.items} width={270} first={false} close={(all) => (all ? close(true) : (setSub(null), box.current?.focus()))} />}
  </>
}

function Card({ layer }: { layer: Layer }) {
  const box = usePlace(layer.anchor, layer.side, layer)
  useEffect(() => {
    // The content can grow after it opened, for example when details unfold.
    const watch = new ResizeObserver(() => { const el = box.current; if (!el) return; const height = el.offsetHeight, bottom = el.offsetTop + height; if (bottom > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - 8 - height)}px`; else if (layer.side === "above" && bottom < layer.anchor.top - 6) el.style.top = `${layer.anchor.top - 6 - height}px` })
    watch.observe(box.current!)
    box.current!.focus()
    return () => watch.disconnect()
  }, [layer])
  return <div ref={box} className={`menu pop from-${layer.side}`} role="dialog" tabIndex={-1} style={{ width: layer.width, visibility: "hidden" }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); closeLayer() } }}>{layer.node}</div>
}

function DialogBox({ dialog }: { dialog: Dialog }) {
  const [text, setText] = useState(dialog.field?.value ?? "")
  const box = useRef<HTMLFormElement>(null)
  const before = useRef(document.activeElement as HTMLElement | null)
  useEffect(() => { const f = box.current?.querySelector<HTMLInputElement>("input"); f ? f.select() : box.current?.querySelector<HTMLElement>(".button")?.focus(); return () => before.current?.focus?.() }, [])
  const finish = (yes: boolean) => dialog.done(yes ? (dialog.field ? text : true) : false)
  return (
    <div className="shade" onPointerDown={(e) => { if (e.target === e.currentTarget) finish(false) }}>
      <form ref={box} className="dialog" role="alertdialog" aria-modal="true" aria-label={dialog.title} onSubmit={(e) => { e.preventDefault(); finish(true) }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") finish(false); if (e.key === "Tab") { const all = [...box.current!.querySelectorAll<HTMLElement>("input, button")], at = all.indexOf(document.activeElement as HTMLElement); e.preventDefault(); all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus() } }}>
        <h2>{dialog.title}</h2>{dialog.text && <p>{dialog.text}</p>}
        {dialog.field && <input autoFocus value={text} placeholder={dialog.field.hint} aria-label={dialog.title} onChange={(e) => setText(e.target.value)} />}
        <div className="ask-actions"><Button strong={!dialog.danger} danger={dialog.danger} type="submit">{dialog.action}</Button><Button onClick={() => finish(false)}>Cancel</Button></div>
      </form>
    </div>
  )
}

export function Layers() {
  useApp()
  const layer = useLayer(), { dialogs, notices } = state
  useEffect(() => {
    if (!layer) return
    const away = (e: Event) => { if (!(e.target as Element)?.closest?.(".menu") && !(layer.owner instanceof Element && layer.owner.contains(e.target as Node))) closeLayer() }
    const gone = () => closeLayer()
    addEventListener("pointerdown", away, true); addEventListener("blur", gone); addEventListener("resize", gone)
    return () => { removeEventListener("pointerdown", away, true); removeEventListener("blur", gone); removeEventListener("resize", gone) }
  }, [layer])
  const close = () => { const back = layer?.owner; closeLayer(); if (back instanceof HTMLElement) back.focus({ preventScroll: true }) }
  return <>
    {layer?.items && <Menu key={`${layer.anchor.x},${layer.anchor.y}`} anchor={layer.anchor} side={layer.side} items={layer.items} title={layer.title} width={layer.width} close={close} first />}
    {layer?.node && <Card key={`${layer.anchor.x},${layer.anchor.y}`} layer={layer} />}
    {dialogs[0] && <DialogBox key={dialogs[0].title} dialog={dialogs[0]} />}
    <div className="notices" aria-live="polite">{notices.map((n) => <div key={n.id} className={`notice ${n.tone}`} role={n.tone === "bad" ? "alert" : "status"}><Icon name={n.tone === "bad" ? "TriangleAlert" : "Info"} size={17} /><span>{n.text}</span>{n.action && <Button onClick={() => { dismiss(n.id); n.action!.act() }}>{n.action.label}</Button>}<IconButton icon="X" label="Dismiss" size={14} className="small" onClick={() => dismiss(n.id)} /></div>)}</div>
  </>
}
export { changed }
