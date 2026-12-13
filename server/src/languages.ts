/** Languages the runner accepts (Piston language names). Only those installed in Piston are offered. */
export interface LanguageInfo {
    id: string
    label: string
    ext: string
    /** Entry file name used for new rooms and starters. */
    entry: string
    starter: string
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

export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id) as [string, ...string[]]

export function languageInfo(id: string): LanguageInfo {
    return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!
}
