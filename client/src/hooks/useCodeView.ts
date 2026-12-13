import { useCallback, useEffect, useRef } from 'react'
import * as Y from 'yjs'
import type { HocuspocusProvider } from '@hocuspocus/provider'
import { yCollab } from 'y-codemirror.next'
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { loadHighlighting } from '../lib/languages'
import { fileText, type LineComment } from '../lib/roomDoc'
import { commentGutter, fontSizeTheme, setCommentLines, syntaxLint } from '../lib/editorExtensions'

export interface CodeViewHandlers {
    save: () => void
    run: () => void
    format: () => void
    palette: () => void
    commentAt: (line: number) => void
    where: (fileId: string, line: number) => void
}

interface Options {
    doc: Y.Doc
    provider: HocuspocusProvider | null
    fileId: string | null
    fileName: string
    readOnly: boolean
    theme: 'dark' | 'light'
    fontSize: number
    comments: LineComment[]
    handlers: CodeViewHandlers
}

function commentLinesFor(doc: Y.Doc, fileId: string, comments: LineComment[], state: EditorState): number[] {
    const lines: number[] = []
    for (const c of comments) {
        if (c.fileId !== fileId || c.resolved) continue
        const pos = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(c.anchor), doc)
        if (pos && pos.index <= state.doc.length) lines.push(state.doc.lineAt(pos.index).number)
    }
    return lines
}

/** One CodeMirror view bound to the active file's Y.Text; recreated when the file changes. */
export function useCodeView({ doc, provider, fileId, fileName, readOnly, theme, fontSize, comments, handlers }: Options) {
    const parentRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<EditorView | null>(null)
    const handlersRef = useRef(handlers)
    const compartments = useRef({
        language: new Compartment(),
        readOnly: new Compartment(),
        theme: new Compartment(),
        fontSize: new Compartment(),
    })
    const settingsRef = useRef({ readOnly, theme, fontSize })

    useEffect(() => {
        handlersRef.current = handlers
        settingsRef.current = { readOnly, theme, fontSize }
    })

    useEffect(() => {
        const parent = parentRef.current
        const ytext = fileId ? fileText(doc, fileId) : null
        if (!parent || !provider || !fileId || !ytext) return

        const c = compartments.current
        const s = settingsRef.current
        const undoManager = new Y.UndoManager(ytext)
        const h = () => handlersRef.current
        const view = new EditorView({
            parent,
            state: EditorState.create({
                doc: ytext.toString(),
                extensions: [
                    basicSetup,
                    c.language.of([]),
                    c.theme.of(s.theme === 'dark' ? oneDark : []),
                    c.fontSize.of(fontSizeTheme(s.fontSize)),
                    c.readOnly.of([EditorState.readOnly.of(s.readOnly), EditorView.editable.of(!s.readOnly)]),
                    syntaxLint,
                    commentGutter((line) => h().commentAt(line)),
                    Prec.high(keymap.of([
                        { key: 'Mod-s', preventDefault: true, run: () => { h().save(); return true } },
                        { key: 'Mod-Enter', preventDefault: true, run: () => { h().run(); return true } },
                        { key: 'Shift-Alt-f', preventDefault: true, run: () => { h().format(); return true } },
                        { key: 'Mod-k', preventDefault: true, run: () => { h().palette(); return true } },
                    ])),
                    EditorView.updateListener.of((u) => {
                        if (u.selectionSet || u.focusChanged) {
                            h().where(fileId, u.state.doc.lineAt(u.state.selection.main.head).number)
                        }
                    }),
                    yCollab(ytext, provider.awareness!, { undoManager }),
                ],
            }),
        })
        viewRef.current = view
        h().where(fileId, 1)

        return () => {
            view.destroy()
            undoManager.destroy()
            if (viewRef.current === view) viewRef.current = null
        }
    }, [doc, provider, fileId])

    // Highlighting follows the file extension, loaded lazily
    useEffect(() => {
        let cancelled = false
        loadHighlighting(fileName).then((ext) => {
            if (!cancelled) viewRef.current?.dispatch({ effects: compartments.current.language.reconfigure(ext) })
        })
        return () => { cancelled = true }
    }, [fileName, fileId, provider])

    useEffect(() => {
        const c = compartments.current
        viewRef.current?.dispatch({
            effects: [
                c.readOnly.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
                c.theme.reconfigure(theme === 'dark' ? oneDark : []),
                c.fontSize.reconfigure(fontSizeTheme(fontSize)),
            ],
        })
    }, [readOnly, theme, fontSize, fileId, provider])

    useEffect(() => {
        const view = viewRef.current
        if (!view || !fileId) return
        const push = () => view.dispatch({ effects: setCommentLines.of(commentLinesFor(doc, fileId, comments, view.state)) })
        push()
        // Anchors move with edits, so recompute when the text changes.
        const ytext = fileText(doc, fileId)
        ytext?.observe(push)
        return () => ytext?.unobserve(push)
    }, [doc, fileId, comments, provider])

    const goToLine = useCallback((line: number, select = true) => {
        const view = viewRef.current
        if (!view) return
        const l = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
        view.dispatch({
            ...(select ? { selection: EditorSelection.cursor(l.from) } : {}),
            effects: EditorView.scrollIntoView(l.from, { y: 'center' }),
        })
        if (select) view.focus()
    }, [])

    /** Replace the whole file through the view, so it is one undoable, collaborative edit. */
    const replaceAll = useCallback((content: string) => {
        const view = viewRef.current
        if (!view) return false
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } })
        return true
    }, [])

    const getText = useCallback(() => viewRef.current?.state.doc.toString() ?? '', [])

    const getSelection = useCallback(() => {
        const view = viewRef.current
        if (!view) return { text: '', fromLine: 0, toLine: 0, from: 0 }
        const { from, to } = view.state.selection.main
        return {
            text: view.state.sliceDoc(from, to),
            from,
            fromLine: view.state.doc.lineAt(from).number,
            toLine: view.state.doc.lineAt(to).number,
        }
    }, [])

    return { parentRef, goToLine, replaceAll, getText, getSelection }
}

export type CodeView = ReturnType<typeof useCodeView>
