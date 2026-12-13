import type { Extension } from '@codemirror/state'

/** Must match server/src/languages.ts (ids are Piston language names). */
export interface LanguageInfo {
    id: string
    label: string
    ext: string
    entry: string
    starter: string
}

export interface Runtime extends LanguageInfo {
    version: string
}

export const LANGUAGES: LanguageInfo[] = [
    { id: 'javascript', label: 'JavaScript', ext: 'js', entry: 'main.js', starter: 'console.log("Hello, world!")\n' },
    { id: 'typescript', label: 'TypeScript', ext: 'ts', entry: 'main.ts', starter: 'const greeting: string = "Hello, world!"\nconsole.log(greeting)\n' },
    { id: 'python', label: 'Python', ext: 'py', entry: 'main.py', starter: 'print("Hello, world!")\n' },
    { id: 'c++', label: 'C++', ext: 'cpp', entry: 'main.cpp', starter: '#include <iostream>\n\nint main() {\n    std::cout << "Hello, world!" << std::endl;\n}\n' },
    { id: 'c', label: 'C', ext: 'c', entry: 'main.c', starter: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, world!\\n");\n    return 0;\n}\n' },
    { id: 'java', label: 'Java', ext: 'java', entry: 'Main.java', starter: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, world!");\n    }\n}\n' },
    { id: 'go', label: 'Go', ext: 'go', entry: 'main.go', starter: 'package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("Hello, world!")\n}\n' },
    { id: 'rust', label: 'Rust', ext: 'rs', entry: 'main.rs', starter: 'fn main() {\n    println!("Hello, world!");\n}\n' },
    { id: 'ruby', label: 'Ruby', ext: 'rb', entry: 'main.rb', starter: 'puts "Hello, world!"\n' },
]

export function languageInfo(id: string): LanguageInfo {
    return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!
}

export function extensionOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.')
    return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

/** Syntax highlighting is chosen per file by extension, loaded on demand. */
export async function loadHighlighting(fileName: string): Promise<Extension> {
    switch (extensionOf(fileName)) {
        case 'js': case 'mjs': case 'cjs': case 'jsx':
            return (await import('@codemirror/lang-javascript')).javascript({ jsx: true })
        case 'ts': case 'tsx':
            return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })
        case 'py':
            return (await import('@codemirror/lang-python')).python()
        case 'c': case 'h': case 'cpp': case 'cc': case 'hpp':
            return (await import('@codemirror/lang-cpp')).cpp()
        case 'java':
            return (await import('@codemirror/lang-java')).java()
        case 'go':
            return (await import('@codemirror/lang-go')).go()
        case 'rs':
            return (await import('@codemirror/lang-rust')).rust()
        case 'rb': {
            const [{ StreamLanguage }, { ruby }] = await Promise.all([
                import('@codemirror/language'),
                import('@codemirror/legacy-modes/mode/ruby'),
            ])
            return StreamLanguage.define(ruby)
        }
        default:
            return []
    }
}

/** Prettier supports these; other languages have no formatter in the browser. */
export function canFormat(fileName: string): boolean {
    return ['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(extensionOf(fileName))
}

export async function formatCode(fileName: string, code: string): Promise<string> {
    const [prettier, babel, estree, typescript] = await Promise.all([
        import('prettier/standalone'),
        import('prettier/plugins/babel'),
        import('prettier/plugins/estree'),
        import('prettier/plugins/typescript'),
    ])
    const ts = ['ts', 'tsx'].includes(extensionOf(fileName))
    return prettier.format(code, {
        parser: ts ? 'typescript' : 'babel',
        plugins: [babel, estree, typescript],
        semi: false,
        singleQuote: true,
    })
}
