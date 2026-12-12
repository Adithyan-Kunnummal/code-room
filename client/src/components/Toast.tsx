import { useCallback, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../lib/cn'
import { ToastContext, type ToastKind } from '../context/toastContext'

interface Toast {
    id: number
    message: string
    kind: ToastKind
}

let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([])

    const dismiss = useCallback((id: number) => {
        setToasts((list) => list.filter((t) => t.id !== id))
    }, [])

    const show = useCallback(
        (message: string, kind: ToastKind = 'error') => {
            const id = nextId++
            setToasts((list) => [...list.slice(-3), { id, message, kind }])
            setTimeout(() => dismiss(id), 5000)
        },
        [dismiss]
    )

    return (
        <ToastContext.Provider value={show}>
            {children}
            <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2" role="status" aria-live="polite">
                {toasts.map((t) => (
                    <div
                        key={t.id}
                        className={cn(
                            'flex items-start gap-3 rounded-lg border px-4 py-3 text-sm text-white shadow-lg max-w-sm bg-surface',
                            t.kind === 'error' && 'border-danger',
                            t.kind === 'success' && 'border-success',
                            t.kind === 'info' && 'border-accent'
                        )}
                    >
                        <span className="flex-1">{t.message}</span>
                        <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-muted hover:text-white">
                            <X size={16} />
                        </button>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    )
}
