import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { FILE_EXTENSION, validateFileName } from '../../lib/fileName'

interface RenameFileModalProps {
    currentName: string
    onSave: (name: string) => void
    onClose: () => void
}

export default function RenameFileModal({ currentName, onSave, onClose }: RenameFileModalProps) {
    const [value, setValue] = useState(currentName)
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
    }, [])

    const check = validateFileName(value)
    const unchanged = check.ok && check.name === currentName
    const canSave = check.ok && !unchanged

    function submit() {
        if (check.ok && canSave) onSave(check.name)
    }

    return (
        <div
            className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4"
            onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        >
            <div role="dialog" aria-modal="true" aria-labelledby="rename-title" className="w-full max-w-md rounded-xl bg-surface shadow-xl">
                <div className="relative border-b border-gray-700 p-4">
                    <h2 id="rename-title" className="text-center text-lg">
                        Rename File
                    </h2>

                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="absolute right-4 top-1/2 -translate-y-1/2 rounded p-1 hover:bg-accent transition"
                    >
                        <X size={22} />
                    </button>
                </div>

                <form
                    className="flex flex-col gap-4 p-4"
                    onSubmit={(e) => { e.preventDefault(); submit() }}
                >
                    <div className="flex items-center gap-2">
                        <input
                            ref={inputRef}
                            type="text"
                            aria-label="File name"
                            aria-invalid={!check.ok}
                            className="w-full rounded bg-panel px-4 py-3 outline-none focus:ring-1 focus:ring-muted"
                            value={value}
                            onChange={(e) => setValue(e.target.value)}
                        />
                        <span className="text-muted">{FILE_EXTENSION}</span>
                    </div>
                    {!check.ok && value !== '' && <p className="text-sm text-danger">{check.error}</p>}

                    <div className="flex justify-end gap-2">
                        <button
                            type="submit"
                            disabled={!canSave}
                            className="rounded bg-accent px-4 py-2 hover:bg-accent-hover disabled:opacity-50">
                            Save
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}
