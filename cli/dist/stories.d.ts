/**
 * The book key of a story directory: `book<N>` from a leading number
 * (`01_book` is `book1`), otherwise the slugged name. It goes into record ids,
 * which never change once published, and into the chapter horizon `context`
 * cuts by, so there is exactly one copy: `compile` and `context` once each had
 * their own, and an edit to one would have silently split them.
 */
export declare function getBookKeyFromDir(storyDir: string): string;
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
