import { useState } from 'react'
import { useProfile } from '../context/ProfileContext'
import { useToast } from '../context/toastContext'
import { Modal } from './Modal'

const COLORS = ['#30bced', '#6eeb83', '#ffbc42', '#ecd444', '#ee6352', '#9ac2c9', '#8acb88', '#1be7ff', '#c792ea', '#f78c6c']

export default function SettingsModal({ onClose }: { onClose: () => void }) {
    const { name, color, prefs, update } = useProfile()
    const toast = useToast()
    const [draftName, setDraftName] = useState(name)
    const [draftColor, setDraftColor] = useState(color)
    const [theme, setTheme] = useState(prefs.theme ?? 'dark')
    const [fontSize, setFontSize] = useState(prefs.fontSize ?? 14)
    const [saving, setSaving] = useState(false)
    const trimmed = draftName.trim()

    async function save(e: React.FormEvent) {
        e.preventDefault()
        if (!trimmed || trimmed.length > 40) return
        setSaving(true)
        const nameChanged = trimmed !== name
        const error = await update({
            display_name: trimmed,
            color: draftColor,
            prefs: { theme, fontSize, ...(nameChanged ? { custom_name: true } : {}) },
        })
        setSaving(false)
        if (error) toast(`Could not save settings: ${error}`)
        else onClose()
    }

    return (
        <Modal title="Settings" onClose={onClose}>
            <form onSubmit={save} className="flex flex-col gap-4 p-4 text-sm">
                <label className="flex flex-col gap-1">
                    Display name
                    <input
                        value={draftName}
                        maxLength={40}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="rounded bg-panel px-3 py-2 outline-none focus:ring-1 focus:ring-muted"
                    />
                </label>
                <fieldset>
                    <legend className="mb-1">Cursor color</legend>
                    <div className="flex flex-wrap gap-2">
                        {COLORS.map((c) => (
                            <button
                                key={c}
                                type="button"
                                aria-label={`Color ${c}`}
                                aria-pressed={draftColor === c}
                                onClick={() => setDraftColor(c)}
                                className="size-7 rounded-full"
                                style={{ backgroundColor: c, boxShadow: draftColor === c ? '0 0 0 2px white' : undefined }}
                            />
                        ))}
                        <button type="button" onClick={() => setDraftColor(null)} className="rounded px-2 text-xs text-muted hover:text-white">Automatic</button>
                    </div>
                </fieldset>
                <div className="flex gap-4">
                    <label className="flex flex-col gap-1">
                        Editor theme
                        <select value={theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light')} className="rounded bg-panel px-2 py-2">
                            <option value="dark">Dark</option>
                            <option value="light">Light</option>
                        </select>
                    </label>
                    <label className="flex flex-col gap-1">
                        Font size
                        <input
                            type="number"
                            min={10}
                            max={24}
                            value={fontSize}
                            onChange={(e) => setFontSize(Math.min(24, Math.max(10, Number(e.target.value) || 14)))}
                            className="w-20 rounded bg-panel px-2 py-2"
                        />
                    </label>
                </div>
                <div className="flex justify-end">
                    <button type="submit" disabled={saving || !trimmed} className="rounded bg-accent px-4 py-2 hover:bg-accent-hover disabled:opacity-50">
                        {saving ? 'Saving…' : 'Save'}
                    </button>
                </div>
            </form>
        </Modal>
    )
}
