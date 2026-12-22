import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, AudioLines, BarChart3, Bell, Blocks, BookText, Bot, Brain, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Clipboard, Clock, Code, Columns2, Copy, CornerDownLeft,
  Download, Ellipsis, ExternalLink, FileCode, FileDiff, FilePen, FileText, Folder, FolderInput, FolderOpen, FolderPlus, GitBranch, GitCommitHorizontal, GitFork, GitPullRequest, Globe, History, Image, Info, KeyRound, Laptop, Layers, Library, Lightbulb, Link, List, ListChecks,
  CircleUser, LogOut, Map, Menu, MessageCircle, MessagesSquare, Mic, Minus, Monitor, Moon, Palette, PanelLeft, PanelRight, Paperclip, Pencil, Pin, PinOff, Play, Plug, Plus, RefreshCw, RotateCcw, Save, Search, Send, Settings, Share, Shield, ShieldCheck, ShieldOff, Sparkles, Square,
  SquareTerminal, Sun, Table, TextQuote, Trash2, TriangleAlert, Undo2, User, Wrench, X, type LucideProps,
} from "lucide-react"

const icons = {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, AudioLines, BarChart3, Bell, Blocks, BookText, Bot, Brain, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Clipboard, Clock, Code, Columns2, Copy, CornerDownLeft,
  Download, Ellipsis, ExternalLink, FileCode, FileDiff, FilePen, FileText, Folder, FolderInput, FolderOpen, FolderPlus, GitBranch, GitCommitHorizontal, GitFork, GitPullRequest, Globe, History, Image, Info, KeyRound, Laptop, Layers, Library, Lightbulb, Link, List, ListChecks,
  CircleUser, LogOut, Map, Menu, MessageCircle, MessagesSquare, Mic, Minus, Monitor, Moon, Palette, PanelLeft, PanelRight, Paperclip, Pencil, Pin, PinOff, Play, Plug, Plus, RefreshCw, RotateCcw, Save, Search, Send, Settings, Share, Shield, ShieldCheck, ShieldOff, Sparkles, Square,
  SquareTerminal, Sun, Table, TextQuote, Trash2, TriangleAlert, Undo2, User, Wrench, X,
}
export type IconName = keyof typeof icons
export function Icon({ name, size = 18, ...rest }: { name: string; size?: number } & Omit<LucideProps, "name" | "size">) {
  const Shape = icons[name as IconName] ?? icons.Wrench
  return <Shape size={size} strokeWidth={1.7} aria-hidden="true" {...rest} />
}
export const fileIcon = (path: string) => /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(path) ? "Image" : /\.(md|txt|pdf|docx?|rtf|csv|log)$/i.test(path) ? "FileText" : "FileCode"
export const stepIcon = (name: string) => (({ Bash: "SquareTerminal", PowerShell: "SquareTerminal", Read: "FileText", Write: "FilePen", Edit: "FilePen", MultiEdit: "FilePen", NotebookEdit: "FilePen", Grep: "Search", Glob: "Search", WebSearch: "Globe", WebFetch: "Globe", Task: "Bot", Agent: "Bot", Skill: "Sparkles", Thought: "Lightbulb" }) as Record<string, string>)[name] ?? "Wrench"
