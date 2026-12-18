import { parseRegister } from '../registers.js';
/**
 * The public-register rule for authored posts.
 *
 * Every other record is projected out of prose and cannot contradict it. A
 * post is written *as* the character and goes out on a permanent public feed,
 * so it is the one place where the author can leak the plot.
 *
 * The rule: a post may be anchored only to a chapter where its author is in a
 * public register, or to a chapter where the author has no register annotation
 * at all (they are off-page, so nothing on the page can contradict them). A
 * private or under-pressure state produces silence.
 *
 * This is checked at the chapter, not the day. A character can be public at
 * the dinner table and private in a phone call three hours later, and the post
 * belongs to the scene it is anchored to.
 */
export const postRegister = {
    id: 'post-register',
    check({ chapters, registry, config, loadPosts }, severity) {
        const out = [];
        const safe = config.posts.publicRegisters;
        const posts = loadPosts();
        if (posts.length === 0)
            return out;
        // (chapter, resolved character id) -> the register annotation there.
        const registerAt = new Map();
        for (const ch of chapters) {
            for (const [name, val] of Object.entries(ch.registers)) {
                const hit = registry.resolve(name, 'character');
                if (!hit)
                    continue;
                // The register is the first term: `public -> private (...)` is a
                // performance that begins in public, which is what the reader of the
                // feed sees.
                registerAt.set(`${ch.chapterNum}::${hit.id}`, parseRegister(String(val)).register);
            }
        }
        for (const post of posts) {
            const authorName = post.frontmatter.author;
            const author = authorName ? registry.resolve(String(authorName), 'character') : undefined;
            if (!author)
                continue; // the compiler reports an unresolvable author
            const chapter = post.frontmatter.chapter;
            if (chapter === undefined || chapter === null)
                continue;
            // Normalised the way `chapterNum` is, so `chapter: "03"` finds chapter 3.
            const chapterKey = isNaN(Number(chapter)) ? chapter : Number(chapter);
            const register = registerAt.get(`${chapterKey}::${author.id}`);
            if (register === undefined)
                continue; // off-page: no annotation to contradict
            if (!safe.includes(register)) {
                out.push({
                    file: post.relativeFilePath,
                    rule: 'post-register',
                    severity,
                    message: `Post is anchored to chapter ${chapter}, where ${author.id} is in the ` +
                        `'${register}' register. Only ${safe.map((r) => `'${r}'`).join(' or ')} ` +
                        `permits a post; anything else is silence.`,
                });
            }
        }
        return out;
    },
};
