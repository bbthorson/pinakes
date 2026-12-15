import { type UniverseFS } from '../fs.js';
import type { CharacterMove, NarratorHandoffBundle, ObservableCharacterMove, PovCharacterMove, Presence } from './schemas.js';
export interface WinningCharacterMove {
    character: string;
    characterId?: string;
    move: CharacterMove;
    /** Defaults to `in-room`. */
    presence?: Presence;
}
export interface ComposeNarratorOptions {
    book?: string;
    chapter?: number | string;
    asOf?: string;
    povCharacter: string;
    sceneSetup: string;
    /** Narrator-only direction: where the scene should land. Never sent to a character. */
    intent?: string;
    winningMoves: WinningCharacterMove[];
    writingGuidePath?: string;
    /** `embed` (default) inlines the guide file; `path` writes a pointer instead. */
    writingGuideMode?: 'embed' | 'path';
    projectRoot?: string;
    extraGuidance?: string[];
    ufs?: UniverseFS;
}
export declare const DEFAULT_NARRATOR_GUIDANCE: readonly string[];
/** Added to the guidance when any non-POV character is remote. */
export declare const REMOTE_PRESENCE_GUIDANCE = "Remote characters are rendered only through what the medium shows: words, timing, typing indicators. They have no physical tell, because the POV character cannot see them.";
/**
 * Detects when two or more in-room characters in a scene share the same
 * concrete physical-tell motif so the narrator can vary them in prose.
 */
export declare function detectOverlappingPhysicalTells(pov: PovCharacterMove, others: ObservableCharacterMove[]): string[];
/**
 * Strips non-observable fields (`notice`, `holdBack`, `tactic`) from a non-POV
 * character's winning move. Returns a fresh object containing strictly
 * `{ character, characterId?, say, physicalTell }`. A `remote` character's
 * `physicalTell` is emptied too, and the entry is marked `presence: 'remote'`.
 */
export declare function stripToObservableSurface(entry: WinningCharacterMove): ObservableCharacterMove;
export declare function composeNarratorBundle(options: ComposeNarratorOptions): {
    bundle?: NarratorHandoffBundle;
    errors: string[];
    warnings: string[];
};
export declare function renderNarratorBundleMarkdown(bundle: NarratorHandoffBundle): string;
