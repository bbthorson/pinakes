interface HasStories {
    getStories(): string[];
}
/**
 * Every story the value names: the exact matches if there are any, otherwise
 * every directory whose name contains it. For callers that filter, such as
 * looking for a guest stub in whichever stories a value covers.
 */
export declare function matchStories(engine: HasStories, story: string): string[];
/** The one story the value names, or why there isn't one. */
export declare function resolveStory(engine: HasStories, story: string): {
    dir: string;
} | {
    error: string;
};
export {};
