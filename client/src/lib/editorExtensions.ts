import { RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, gutter } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic } from '@codemirror/lint'

/** Lines (1-based) that carry a comment thread, pushed in from React. */
export const setCommentLines = StateEffect.define<number[]>()

const commentLines = StateField.define<number[]>({
    create: () => [],
    update(lines, tr) {
        for (const e of tr.effects) if (e.is(setCommentLines)) return e.value
        return lines
    },
})

class CommentMarker extends GutterMarker {
    toDOM() {
        const el = document.createElement('span')
        el.textContent = '●'
        el.title = 'Comment thread'
        el.style.cssText = 'color:#ffbc42;cursor:pointer;font-size:10px'
        return el
    }
}
const marker = new CommentMarker()

export function commentGutter(onClick: (line: number) => void): Extension {
    return [
        commentLines,
        gutter({
            class: 'cm-comment-gutter',
            markers(view) {
                const lines = view.state.field(commentLines)
                const doc = view.state.doc
                const ranges = [...new Set(lines)]
                    .filter((l) => l >= 1 && l <= doc.lines)
                    .sort((a, b) => a - b)
                    .map((l) => marker.range(doc.line(l).from))
                return RangeSet.of(ranges)
            },
            lineMarkerChange: (update) => update.transactions.some((tr) => tr.effects.some((e) => e.is(setCommentLines))),
            domEventHandlers: {
                click(view, block) {
                    onClick(view.state.doc.lineAt(block.from).number)
                    return true
                },
            },
            initialSpacer: () => marker,
        }),
    ]
}

/**
 * Syntax errors from the Lezer parse tree, for every language with a Lezer grammar.
 * shortcut: syntax errors only, no ESLint rules; add an ESLint browser build if rule-level lint is wanted.
 */
export const syntaxLint: Extension = linter((view) => {
    const diagnostics: Diagnostic[] = []
    syntaxTree(view.state).iterate({
        enter(node) {
            if (!node.type.isError || diagnostics.length >= 50) return
            const from = node.from
            const to = Math.max(node.to, Math.min(from + 1, view.state.doc.length))
            diagnostics.push({ from, to, severity: 'error', message: 'Syntax error' })
        },
    })
    return diagnostics
}, { delay: 750 })

export function fontSizeTheme(px: number): Extension {
    return EditorView.theme({ '&': { fontSize: `${px}px` } })
}
