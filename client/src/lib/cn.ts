/** Join class names, skipping falsy values. Use for every conditional className. */
export function cn(...classes: (string | false | null | undefined)[]): string {
    return classes.filter(Boolean).join(' ')
}
