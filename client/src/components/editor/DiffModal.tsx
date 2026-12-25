import { useEffect, useRef } from 'react'
import { MergeView } from '@codemirror/merge'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { loadHighlighting } from '../../lib/languages'
import { Modal } from '../Modal'

/** Side-by-side diff (left: current, right: proposed) with an optional apply action. */
export default function DiffModal({ title, fileName, current, proposed, leftLabel = 'Current', rightLabel, applyLabel, onApply, onClose }: {
    title: string
    fileName: string
    current: string
    proposed: string
    leftLabel?: string
    rightLabel: string
    applyLabel?: string
    onApply?: () => void
    onClose: () => void
}) {
    const parentRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const parent = parentRef.current
        if (!parent) return
        let view: MergeView | null = null
        let cancelled = false
        loadHighlighting(fileName).then((lang) => {
            if (cancelled) return
            const extensions = [basicSetup, oneDark, lang, EditorState.readOnly.of(true), EditorView.editable.of(false)]
            view = new MergeView({ parent, a: { doc: current, extensions }, b: { doc: proposed, extensions } })
        })
        return () => {
            cancelled = true
            view?.destroy()
        }
    }, [fileName, current, proposed])

    return (
        <Modal title={title} onClose={onClose} wide>
            <div className="grid grid-cols-2 px-4 pt-3 text-xs text-muted">
                <span>{leftLabel}</span>
                <span>{rightLabel}</span>
            </div>
            <div ref={parentRef} className="m-4 max-h-[60vh] overflow-auto rounded border border-accent text-sm" />
            {onApply && (
                <div className="flex justify-end gap-2 p-4 pt-0">
                    <button onClick={onClose} className="rounded px-4 py-2 hover:bg-accent">Cancel</button>
                    <button onClick={onApply} className="rounded bg-accent px-4 py-2 hover:bg-accent-hover">{applyLabel ?? 'Apply'}</button>
                </div>
            )}
        </Modal>
    )
}
