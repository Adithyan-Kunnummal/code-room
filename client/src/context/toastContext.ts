import { createContext, useContext } from 'react'

export type ToastKind = 'error' | 'info' | 'success'

export type ShowToast = (message: string, kind?: ToastKind) => void

export const ToastContext = createContext<ShowToast | undefined>(undefined)

export function useToast(): ShowToast {
    const toast = useContext(ToastContext)
    if (!toast) throw new Error('useToast must be used within a ToastProvider')
    return toast
}
