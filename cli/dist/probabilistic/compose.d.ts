import { type UniverseFS } from '../fs.js';
import type { CharacterMove, NarratorHandoffBundle, ObservableCharacterMove, Presence } from './schemas.js';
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
    projectRoot?: string;
    extraGuidance?: string[];
    ufs?: UniverseFS;
}
export declare const DEFAULT_NARRATOR_GUIDANCE: readonly string[];
/** Added to the guidance when any non-POV character is remote. */
export declare const REMOTE_PRESENCE_GUIDANCE = "Remote characters are rendered only through what the medium shows: words, timing, typing indicators. They have no physical tell, because the POV character cannot see them.";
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
};
export declare function renderNarratorBundleMarkdown(bundle: NarratorHandoffBundle): string;
