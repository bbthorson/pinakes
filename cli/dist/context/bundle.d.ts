import { Config } from '../config.js';
import { Registry } from '../registry/entities.js';
import { LinterEngine } from '../linter/engine.js';
import { type AffectState, type AffectTraitProblem } from '../compiler/affect-dynamics.js';
export interface CodexSection {
    heading: string;
    level: number;
    text: string;
}
export interface ContextBundle {
    character: {
        id: string;
        displayName: string;
    };
    asOf: string;
    affect?: {
        /** The stretch record the state starts from. */
        snapshot?: Record<string, any>;
        promptBlock?: string;
        state?: AffectState;
        /** The character's codex affect fields are invalid, so no state was computed. */
        problems?: AffectTraitProblem[];
    };
    long: {
        frontmatter: Record<string, string>;
        sections: CodexSection[];
        /** Sections and paragraphs removed by configuration. A count, never names. */
        withheld: number;
        configured: boolean;
        /** Relative path to the codex or book-scoped guest stub file that populated the long tier. */
        sourceFile?: string;
        /** Whether the long tier came from a series codex file, a book-scoped stub, or a registry fallback. */
        sourceScope?: 'series' | 'book' | 'registry';
    };
    mid: {
        latest?: Record<string, any>;
        earlier: string[];
        draftsIgnored: number;
    };
    short: {
        id: string;
        storyDate: string;
        storyDateEnd?: string;
        register: string;
        registerExpr?: string;
        state?: string;
    }[];
    history: {
        posts: {
            id: string;
            author: string;
            storyDate: string;
            storyTime?: string;
            inReplyTo?: string;
            text: string;
        }[];
        scenes: {
            id: string;
            storyDate: string;
            storyDateEnd?: string;
            title: string;
            summary?: string;
        }[];
    };
    fullState: boolean;
}
export interface BuildResult {
    bundle?: ContextBundle;
    errors: string[];
}
export { chapterRefs, namesUnendedChapter, type ChapterRef } from './chapter-refs.js';
/**
 * Cuts a codex body to the allowed headings.
 *
 * The level-1 title is never shown (the bundle names the character itself).
 * Content before the first heading is not under any included heading, so it is
 * not shown either. `withholdParagraph` is applied to headings as well as
 * paragraphs: a heading like "After Chapter 20" withholds its whole section,
 * subsections included, because the heading says what the section is about.
 */
export declare function cutCodex(body: string, include: string[], exclude: string[], excludeParagraphs: string[], 
/** Extra paragraph test; `true` withholds. Used for the chapter horizon. */
withholdParagraph?: (text: string) => boolean): {
    sections: CodexSection[];
    withheld: number;
    unmatchedExcludes: string[];
};
export declare function buildContext(root: string, config: Config, registry: Registry, engine: LinterEngine, records: any[], characterName: string, asOf: string, options?: {
    fullState?: boolean;
    story?: string;
    registryFallback?: boolean;
    chapter?: number | string;
}): BuildResult;
export declare function renderMarkdown(b: ContextBundle): string;
