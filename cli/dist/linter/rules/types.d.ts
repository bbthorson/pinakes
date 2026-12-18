/**
 * The shape every per-story continuity rule shares. `LinterEngine.lint()`
 * loads each story's chapters once and hands them to every rule in
 * `STORY_RULES`, in order; a rule only reads and reports.
 */
import type { Config } from '../../config.js';
import type { Registry } from '../../registry/entities.js';
import type { ChapterData, Diagnostic, PostSource } from '../engine.js';
export type Severity = 'error' | 'warning';
export interface StoryRuleContext {
    storyDir: string;
    /** Every chapter of the story that loaded, in file order. Never empty. */
    chapters: ChapterData[];
    config: Config;
    registry: Registry;
    /** The story's posts; loaded only by the rule that needs them. */
    loadPosts: () => PostSource[];
}
export interface StoryRule {
    /** The id diagnostics carry and `rules:` in pinakes.yaml configures. */
    id: string;
    /**
     * Fixed severity for a rule that can't be configured, because what it
     * catches breaks compile (duplicate chapter numbers collide record ids).
     * Configurable rules take theirs from `config.rules`, defaults in DEFAULT_RULES.
     */
    fixedSeverity?: Severity;
    check(ctx: StoryRuleContext, severity: Severity): Diagnostic[];
}
