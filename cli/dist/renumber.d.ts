import type { LinterEngine } from './linter/engine.js';
export interface RenumberOptions {
    story: string;
    from: number;
    delta: number;
    dryRun?: boolean;
}
export interface RenumberFileChange {
    oldFile: string;
    newFile: string;
    oldChapter: number;
    newChapter: number;
    headingsUpdated: number;
}
export interface StaleChapterReference {
    file: string;
    line: number;
    match: string;
    chapterNum: number;
    suggestedNum: number;
    snippet: string;
}
export interface RenumberResult {
    storyDir: string;
    from: number;
    delta: number;
    dryRun: boolean;
    changes: RenumberFileChange[];
    staleReferences: StaleChapterReference[];
}
/** Converts an integer in [1, 199] to Title-Case English words (e.g. 21 -> "Twenty-One"). */
export declare function numberToChapterWord(n: number): string | null;
export declare function chapterWordToNumber(word: string): number | null;
export declare function renumberChapters(projectRoot: string, engine: LinterEngine, options: RenumberOptions): RenumberResult;
