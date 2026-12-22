export interface UniverseFS {
    exists(filePath: string): boolean;
    readFile(filePath: string): string;
    readdir(dirPath: string): string[];
    isDirectory(filePath: string): boolean;
    isFile(filePath: string): boolean;
}
/** Filesystem adapter supporting writes, used by `runScene` on disk or in memory. */
export interface WritableUniverseFS extends UniverseFS {
    writeFile(filePath: string, content: string): void;
}
/** Default Node.js filesystem adapter. */
export declare const nodeFS: UniverseFS;
/** Default writable Node.js filesystem adapter. */
export declare const writableNodeFS: WritableUniverseFS;
/**
 * In-memory filesystem hydrated from a `{ relativePath: content }` map
 * (for example, a GitHub repo snapshot cached in Cloudflare R2, or an
 * ephemeral `runScene` workspace).
 */
export declare class MemoryFS implements WritableUniverseFS {
    readonly root: string;
    private readonly files;
    private readonly dirs;
    constructor(entries: Record<string, string>, root?: string);
    private storeEntry;
    private resolveKey;
    writeFile(filePath: string, content: string): void;
    /** Returns all stored files as a `{ relativePath: content }` map under `this.root`. */
    entries(): Record<string, string>;
    exists(filePath: string): boolean;
    readFile(filePath: string): string;
    readdir(dirPath: string): string[];
    isDirectory(filePath: string): boolean;
    isFile(filePath: string): boolean;
}
