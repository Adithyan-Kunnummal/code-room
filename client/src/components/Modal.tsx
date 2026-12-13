import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../lib/cn'

export function Modal({ title, onClose, children, wide }: {
    title: string
    onClose: () => void
    children: ReactNode
    wide?: boolean
}) {
    const id = useId()
    return (
        <div
            className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4"
            onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={id}
                className={cn('w-full rounded-xl bg-surface shadow-xl max-h-[90vh] flex flex-col', wide ? 'max-w-5xl' : 'max-w-md')}
            >
                <div className="relative border-b border-accent p-4 shrink-0">
                    <h2 id={id} className="text-center text-lg">{title}</h2>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="absolute right-4 top-1/2 -translate-y-1/2 rounded p-1 hover:bg-accent transition"
                    >
                        <X size={22} />
                    </button>
                </div>
                <div className="scroll-themed overflow-auto min-h-0">{children}</div>
            </div>
        </div>
    )
}

/** A one-field form, e.g. for file names and checkpoint labels. */
export function PromptModal({ title, label, initial = '', suffix, submitLabel = 'Save', validate, onSubmit, onClose }: {
    title: string
    label: string
    initial?: string
    suffix?: string
    submitLabel?: string
    validate: (value: string) => { ok: true; name: string } | { ok: false; error: string }
    onSubmit: (value: string) => void
    onClose: () => void
}) {
    const [value, setValue] = useState(initial)
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
    }, [])

    const check = validate(value)
    const canSave = check.ok && check.name !== initial

    return (
        <Modal title={title} onClose={onClose}>
            <form
                className="flex flex-col gap-4 p-4"
                onSubmit={(e) => {
                    e.preventDefault()
                    if (check.ok && canSave) onSubmit(check.name)
                }}
            >
                <div className="flex items-center gap-2">
                    <input
                        ref={inputRef}
                        type="text"
                        aria-label={label}
                        aria-invalid={!check.ok}
                        className="w-full rounded bg-panel px-4 py-3 outline-none focus:ring-1 focus:ring-muted"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                    />
                    {suffix && <span className="text-muted">{suffix}</span>}
                </div>
                {!check.ok && value !== '' && <p className="text-sm text-danger">{check.error}</p>}
                <div className="flex justify-end">
                    <button type="submit" disabled={!canSave} className="rounded bg-accent px-4 py-2 hover:bg-accent-hover disabled:opacity-50">
                        {submitLabel}
                    </button>
                </div>
            </form>
        </Modal>
    )
}

export function Avatar({ name, color, url, size = 28, ring }: {
    name: string
    color: string
    url?: string | null
    size?: number
    ring?: string | undefined
}) {
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
    return (
        <span
            className="inline-flex items-center justify-center rounded-full text-[11px] font-semibold text-black shrink-0 overflow-hidden"
            style={{ width: size, height: size, backgroundColor: color, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
            title={name}
        >
            {url ? <img src={url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" /> : initials}
        </span>
    )
}
