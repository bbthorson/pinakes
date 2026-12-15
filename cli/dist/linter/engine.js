import path from 'path';
import YAML from 'yaml';
import { parseRegister } from './registers.js';
import { ACCOUNT_FIELDS, readAccountField } from './identity.js';
import { isCalendarDate } from './stretches.js';
import { nodeFS } from '../fs.js';
export class LinterEngine {
    config;
    registry;
    projectRoot;
    ufs;
    constructor(projectRoot, config, registry, ufs = nodeFS) {
        this.projectRoot = projectRoot;
        this.config = config;
        this.registry = registry;
        this.ufs = ufs;
    }
    // Parses the frontmatter between the first two '---' fences
    parseFrontmatter(content) {
        const lines = content.split(/\r?\n/);
        if (lines.length === 0 || lines[0].trim() !== '---') {
            return { data: {}, text: '', lineOffset: 0, body: content.trim() };
        }
        const fmLines = [];
        let closingIndex = -1;
        for (let i = 1; i < lines.length; i++) {
            if (lines[i].trim() === '---') {
                closingIndex = i;
                break;
            }
            fmLines.push(lines[i]);
        }
        if (closingIndex === -1) {
            return { data: {}, text: '', lineOffset: 0, body: content.trim() };
        }
        const fmText = fmLines.join('\n');
        const body = lines.slice(closingIndex + 1).join('\n').trim();
        try {
            const data = YAML.parse(fmText) || {};
            return { data, text: fmText, lineOffset: 1, body };
        }
        catch (e) {
            return { data: null, text: fmText, lineOffset: 1, body };
        }
    }
    // Scan stories and load metadata
    /** Chapter files in a story, in filename order; `_` and `00_` files are templates. */
    chapterFiles(storyDir) {
        const chaptersPath = path.join(storyDir, 'chapters');
        if (!this.ufs.exists(chaptersPath))
            return [];
        return this.ufs.readdir(chaptersPath)
            .filter(f => f.endsWith('.md') && !f.startsWith('_') && !f.startsWith('00_'))
            .sort()
            .map(f => path.join(chaptersPath, f));
    }
    loadChapters(storyDir) {
        const chapters = [];
        for (const filePath of this.chapterFiles(storyDir)) {
            const relativeFilePath = path.relative(this.projectRoot, filePath);
            const content = this.ufs.readFile(filePath);
            const { data, text, body } = this.parseFrontmatter(content);
            // Unparseable or chapter-less files are skipped here and reported by
            // `frontmatterDiagnostics`, so every consumer sees the same chapter set.
            if (data === null)
                continue;
            if (!data.chapter)
                continue;
            // Extract ISO dates via regex
            const dateString = String(data.date || '');
            const dates = dateString.match(/\d{4}-\d{2}-\d{2}/g) || [];
            // Locations
            let locationNames = [];
            if (typeof data.location === 'string') {
                locationNames = [data.location];
            }
            else if (Array.isArray(data.location)) {
                locationNames = data.location.map((l) => String(l));
            }
            // Characters Present & Referenced
            const charactersPresent = Array.isArray(data.characters_present)
                ? data.characters_present.map((c) => String(c))
                : [];
            const charactersReferenced = Array.isArray(data.characters_referenced)
                ? data.characters_referenced.map((c) => String(c))
                : [];
            // Registers
            const registers = {};
            if (data.registers && typeof data.registers === 'object') {
                for (const [k, v] of Object.entries(data.registers)) {
                    registers[k] = String(v);
                }
            }
            const affect = data.affect && typeof data.affect === 'object' && !Array.isArray(data.affect) ? { ...data.affect } : {};
            // Custody hand-offs. A list rather than a map (unlike `registers:`)
            // because one chapter can pass the same item twice, and each entry
            // carries a previous holder and a description of its own.
            const custody = [];
            if (Array.isArray(data.custody)) {
                for (const raw of data.custody) {
                    if (!raw || typeof raw !== 'object')
                        continue;
                    const itemName = raw.item !== undefined ? String(raw.item) : '';
                    const holderName = raw.holder !== undefined ? String(raw.holder) : '';
                    if (!itemName || !holderName)
                        continue;
                    custody.push({
                        item: itemName,
                        holder: holderName,
                        from: raw.from !== undefined && raw.from !== null ? String(raw.from) : undefined,
                        event: raw.event !== undefined && raw.event !== null ? String(raw.event) : undefined,
                    });
                }
            }
            chapters.push({
                filePath,
                relativeFilePath,
                frontmatter: data,
                frontmatterText: text,
                chapterNum: isNaN(Number(data.chapter)) ? data.chapter : Number(data.chapter),
                title: data.title || '',
                dates,
                locationNames,
                charactersPresent,
                charactersReferenced,
                pov: data.pov ? String(data.pov) : null,
                registers,
                affect,
                custody,
                beatPurpose: data.beat_purpose || null,
                onPageSummary: data.on_page_summary || data.scene_summary || null,
                body,
            });
        }
        return chapters;
    }
    /**
     * Splits a source file into its frontmatter block and everything after it.
     * `parseFrontmatter` hands back the YAML but not the prose, and a post's
     * prose *is* the record's payload.
     */
    splitBody(content) {
        const lines = content.split(/\r?\n/);
        if (lines[0]?.trim() !== '---')
            return content.trim();
        for (let i = 1; i < lines.length; i++) {
            if (lines[i].trim() === '---')
                return lines.slice(i + 1).join('\n').trim();
        }
        return content.trim();
    }
    /**
     * Posts live in `posts/` beside a story's `chapters/`, one file per post:
     * frontmatter carries the anchors, the body is the text the character said.
     *
     * Read in filename order, which is the order the compiler assigns sequence
     * numbers in, so ids stay stable across recompiles. `00_`-prefixed files are
     * templates, matching the convention the rest of the tree uses.
     */
    loadPosts(storyDir) {
        const dir = path.join(storyDir, 'posts');
        if (!this.ufs.exists(dir))
            return [];
        return this.ufs
            .readdir(dir)
            .filter((f) => f.endsWith('.md') && !f.startsWith('00_'))
            .sort()
            .map((fileName) => {
            const filePath = path.join(dir, fileName);
            const content = this.ufs.readFile(filePath);
            const { data } = this.parseFrontmatter(content);
            return {
                filePath,
                relativeFilePath: path.relative(this.projectRoot, filePath),
                frontmatter: data || {},
                body: this.splitBody(content),
            };
        });
    }
    /**
     * Stretches live in `stretches/<character-slug>/<asOf>.md` beside a story's
     * `chapters/`. Unlike posts they are nested one level, because a character's
     * stretches form a chain and read best together.
     *
     * A stray `.md` at the root (other than a `00_` file) is still loaded, with an
     * empty `folder`, so the filename lint can say where it belongs instead of
     * the file being silently ignored.
     */
    loadStretches(storyDir) {
        const dir = path.join(storyDir, 'stretches');
        if (!this.ufs.exists(dir))
            return [];
        const found = [];
        for (const entry of this.ufs.readdir(dir).sort()) {
            if (entry.startsWith('00_') || entry.startsWith('.'))
                continue;
            const entryPath = path.join(dir, entry);
            if (this.ufs.isDirectory(entryPath)) {
                for (const fileName of this.ufs.readdir(entryPath).sort()) {
                    if (fileName.endsWith('.md') && !fileName.startsWith('00_')) {
                        found.push({ filePath: path.join(entryPath, fileName), folder: entry, fileName });
                    }
                }
            }
            else if (entry.endsWith('.md')) {
                found.push({ filePath: entryPath, folder: '', fileName: entry });
            }
        }
        return found.map(({ filePath, folder, fileName }) => {
            const content = this.ufs.readFile(filePath);
            const { data } = this.parseFrontmatter(content);
            return {
                filePath,
                relativeFilePath: path.relative(this.projectRoot, filePath),
                frontmatter: data || {},
                body: this.splitBody(content),
                folder,
                fileName,
            };
        });
    }
    /**
     * Chapter files that `loadChapters` cannot load. Skipping them silently would
     * drop a chapter from every check and let `lint` pass on a typo in its YAML.
     */
    frontmatterDiagnostics(storyDir) {
        const out = [];
        for (const filePath of this.chapterFiles(storyDir)) {
            const file = path.relative(this.projectRoot, filePath);
            const content = this.ufs.readFile(filePath);
            const { data, text } = this.parseFrontmatter(content);
            if (data === null) {
                let detail = '';
                try {
                    YAML.parse(text);
                }
                catch (e) {
                    detail = `: ${String(e.message).split('\n')[0]}`;
                }
                out.push({ file, rule: 'malformed-frontmatter', severity: 'error', message: `Frontmatter is not valid YAML${detail}` });
            }
            else if (!data.chapter) {
                out.push({
                    file,
                    rule: 'malformed-frontmatter',
                    severity: 'warning',
                    message: 'No `chapter` in frontmatter, so this file is not checked or compiled. Prefix it with `_` or `00_` if it is not a chapter.',
                });
            }
        }
        return out;
    }
    // Get active stories (non-templates)
    getStories() {
        const storiesPath = path.join(this.projectRoot, this.config.paths.stories);
        if (!this.ufs.exists(storiesPath))
            return [];
        return this.ufs.readdir(storiesPath)
            .map(name => path.join(storiesPath, name))
            .filter(p => this.ufs.isDirectory(p) && !path.basename(p).startsWith('_') && !path.basename(p).startsWith('.'));
    }
    /**
     * Registry entries that make resolution a guess: one alias claimed by two
     * entities of the same type, or one id registered twice. Also entries that
     * failed validation and were dropped. Shared by `lint` and `compile`, since
     * either would otherwise pick an entity, or lose one, silently.
     */
    registryDiagnostics() {
        const invalid = this.registry.invalidEntries.map((e) => ({
            file: this.registry.registryFile,
            rule: 'invalid-registry-entry',
            severity: 'error',
            message: `Entry ${e.index + 1} under '${e.group}'${e.id ? ` ('${e.id}')` : ''} is not a valid entity ` +
                `(${e.issues.join('; ')}). It is left out of the registry, so nothing resolves to it.`,
        }));
        return invalid.concat(this.registry.conflicts().map((c) => ({
            file: this.registry.registryFile,
            rule: c.kind,
            severity: 'error',
            message: c.kind === 'duplicate-id'
                ? `Entity id '${c.name}' is registered more than once.`
                : `Alias '${c.name}' is claimed by more than one ${c.type}: ${c.ids.join(', ')}. ` +
                    'It resolves to neither until one entry drops it.',
        })));
    }
    /**
     * Character accounts: a `did` and a `handle`, which live on the registry
     * entry beside the id they belong to (see `linter/identity.ts`). Each is a
     * way a profile could go out under the wrong identity, so, like the registry
     * checks, both `lint` and `compile` report them. For each field:
     *
     * - `invalid-did` / `invalid-handle`: a value atproto would reject, or one on
     *   something other than a character (places and items have no accounts).
     * - `duplicate-did` / `duplicate-handle`: one value on two characters. Every
     *   character is checked, not only active ones: a retired character still
     *   owns its account.
     * - `did-in-codex` / `handle-in-codex`: the field in a character's codex
     *   frontmatter. It is an error rather than a fallback, so a universe has one
     *   place its accounts come from, not two that can disagree.
     */
    identityDiagnostics() {
        const out = [];
        const registryFile = this.registry.registryFile;
        for (const name of ACCOUNT_FIELDS) {
            /** Lower-cased value -> the entity that claimed it first. Handles and did:web hosts are case-insensitive. */
            const claimed = new Map();
            for (const ent of this.registry.allEntities) {
                const field = readAccountField(ent, name);
                if (field.kind !== 'absent' && ent.type !== 'character') {
                    out.push({
                        file: registryFile,
                        rule: `invalid-${name}`,
                        severity: 'error',
                        message: `${ent.id} has a ${name}, but only characters have accounts.`,
                    });
                }
                else if (field.kind === 'invalid') {
                    out.push({
                        file: registryFile,
                        rule: `invalid-${name}`,
                        severity: 'error',
                        message: `${name === 'did' ? 'DID' : 'Handle'} ${JSON.stringify(field.value)} for ${ent.id} is not valid: ${field.reason}.`,
                    });
                }
                else if (field.kind === 'valid') {
                    const key = field.value.toLowerCase();
                    const first = claimed.get(key);
                    if (first) {
                        out.push({
                            file: registryFile,
                            rule: `duplicate-${name}`,
                            severity: 'error',
                            message: `${name === 'did' ? 'DID' : 'Handle'} '${field.value}' for ${ent.id} is also claimed by ${first}. Each character needs its own.`,
                        });
                    }
                    else {
                        claimed.set(key, ent.id);
                    }
                }
            }
        }
        for (const ent of this.registry.allEntities) {
            if (ent.type !== 'character' || !ent.sourceFile)
                continue;
            const file = path.resolve(this.projectRoot, ent.sourceFile);
            if (!this.ufs.exists(file))
                continue;
            const data = this.parseFrontmatter(this.ufs.readFile(file)).data;
            if (!data || typeof data !== 'object')
                continue;
            for (const name of ACCOUNT_FIELDS) {
                if (!(name in data))
                    continue;
                out.push({
                    file: path.relative(this.projectRoot, file),
                    rule: `${name}-in-codex`,
                    severity: 'error',
                    message: `\`${name}\` belongs on ${ent.id}'s entry in ${registryFile}, not in its codex file. ` +
                        'Move it there; the codex value is not read.',
                });
            }
        }
        return out;
    }
    // Perform linting
    lint() {
        const diagnostics = [...this.registryDiagnostics(), ...this.identityDiagnostics()];
        const stories = this.getStories();
        for (const storyDir of stories) {
            diagnostics.push(...this.frontmatterDiagnostics(storyDir));
            const chapters = this.loadChapters(storyDir);
            if (chapters.length === 0)
                continue;
            // Chapter numbers are record ids (`scene.book1.ch12`), so a repeat
            // compiles two records under one id.
            const byNum = new Map();
            for (const ch of chapters) {
                const first = byNum.get(String(ch.chapterNum));
                if (first) {
                    diagnostics.push({
                        file: ch.relativeFilePath,
                        rule: 'duplicate-chapter',
                        severity: 'error',
                        message: `Chapter ${ch.chapterNum} is also declared by ${first}.`,
                    });
                }
                else {
                    byNum.set(String(ch.chapterNum), path.basename(ch.filePath));
                }
            }
            // 1. Built-in: Entity Resolution checks
            if (this.config.rules['unresolved-entities'] !== 'off') {
                const severity = this.config.rules['unresolved-entities'];
                for (const ch of chapters) {
                    // POV check
                    if (ch.pov) {
                        this.checkEntity(ch.pov, 'character', ch, 'pov', severity, diagnostics);
                    }
                    // Location check
                    for (const loc of ch.locationNames) {
                        this.checkEntity(loc, 'place', ch, 'location', severity, diagnostics);
                    }
                    // Present check
                    for (const char of ch.charactersPresent) {
                        this.checkEntity(char, 'character', ch, 'characters_present', severity, diagnostics);
                    }
                    // Referenced check
                    for (const char of ch.charactersReferenced) {
                        this.checkEntity(char, 'character', ch, 'characters_referenced', severity, diagnostics);
                    }
                    // Registers check
                    for (const char of Object.keys(ch.registers)) {
                        this.checkEntity(char, 'character', ch, 'registers keys', severity, diagnostics);
                    }
                    for (const char of Object.keys(ch.affect)) {
                        this.checkEntity(char, 'character', ch, 'affect keys', severity, diagnostics);
                    }
                    // Custody check — an unregistered item or holder would otherwise be
                    // dropped silently by the compiler, losing the hand-off.
                    for (const entry of ch.custody) {
                        this.checkEntity(entry.item, 'item', ch, 'custody item', severity, diagnostics);
                        this.checkEntity(entry.holder, 'character', ch, 'custody holder', severity, diagnostics);
                        if (entry.from) {
                            this.checkEntity(entry.from, 'character', ch, 'custody from', severity, diagnostics);
                        }
                    }
                }
            }
            // 2. Built-in: every chapter has a date. This used to run inside the
            // sequence check below, hardcoded to error, so `non-sequential-dates:
            // off` silently stopped reporting undated chapters as well.
            if (this.config.rules['missing-date'] !== 'off') {
                const severity = this.config.rules['missing-date'];
                for (const ch of chapters) {
                    if (ch.dates.length === 0) {
                        diagnostics.push({
                            file: ch.relativeFilePath,
                            rule: 'missing-date',
                            severity,
                            message: `Chapter missing valid ISO date in frontmatter \`date\` field`,
                        });
                    }
                }
            }
            // 3. Built-in: Sequential dates check
            if (this.config.rules['non-sequential-dates'] !== 'off') {
                const severity = this.config.rules['non-sequential-dates'];
                // Sort chapters sequentially by their chapter identifier if numeric
                const sortedChapters = [...chapters].sort((a, b) => {
                    const aNum = typeof a.chapterNum === 'number' ? a.chapterNum : 0;
                    const bNum = typeof b.chapterNum === 'number' ? b.chapterNum : 0;
                    return aNum - bNum;
                });
                let lastStartDate = null;
                let lastChapterFile = '';
                for (const ch of sortedChapters) {
                    // Undated chapters are reported by missing-date; there is nothing to order.
                    if (ch.dates.length === 0)
                        continue;
                    const chStartDate = ch.dates[0];
                    if (lastStartDate && chStartDate < lastStartDate) {
                        diagnostics.push({
                            file: ch.relativeFilePath,
                            rule: 'non-sequential-dates',
                            severity,
                            message: `Chapter date (${chStartDate}) is out of sequence. It occurs before previous chapter ${lastChapterFile} date (${lastStartDate}).`,
                        });
                    }
                    lastStartDate = chStartDate; // update to start date of this chapter
                    lastChapterFile = path.basename(ch.filePath);
                }
            }
            // 4. Built-in: Co-presence conflicts check (same character in different locations on same date range)
            if (this.config.rules['co-presence-conflict'] !== 'off') {
                const severity = this.config.rules['co-presence-conflict'];
                // Match characters present in each chapter against other chapters occurring on overlapping dates.
                // Chapters are compared by their RESOLVED place ids: a chapter whose location entries
                // resolve to no registry place (a distributed montage, transit, or unlocated chapter)
                // pins its characters to no particular place, so it cannot co-presence-conflict (#12).
                // Resolving also makes alias spellings of the same place compare equal.
                const resolvedPlaceIds = (fmLocation) => {
                    const locs = fmLocation ? (Array.isArray(fmLocation) ? fmLocation : [fmLocation]) : [];
                    return locs
                        .map((l) => this.registry.resolve(String(l), 'place')?.id)
                        .filter((id) => Boolean(id));
                };
                for (let i = 0; i < chapters.length; i++) {
                    const chA = chapters[i];
                    if (chA.dates.length === 0)
                        continue;
                    const placeIdsA = resolvedPlaceIds(chA.frontmatter.location);
                    if (placeIdsA.length === 0)
                        continue;
                    const startA = chA.dates[0];
                    const endA = chA.dates[chA.dates.length - 1];
                    for (let j = i + 1; j < chapters.length; j++) {
                        const chB = chapters[j];
                        if (chB.dates.length === 0)
                            continue;
                        const startB = chB.dates[0];
                        const endB = chB.dates[chB.dates.length - 1];
                        // Overlap check
                        const overlaps = (startA <= endB) && (startB <= endA);
                        if (overlaps) {
                            const placeIdsB = resolvedPlaceIds(chB.frontmatter.location);
                            // Only trigger if both chapters resolve to places and share none of them
                            const hasSharedLocation = placeIdsA.some((id) => placeIdsB.includes(id));
                            if (!hasSharedLocation && placeIdsB.length > 0) {
                                // Resolve character IDs for both
                                const idsA = chA.charactersPresent.map(c => this.registry.resolve(c, 'character')?.id).filter(Boolean);
                                const idsB = chB.charactersPresent.map(c => this.registry.resolve(c, 'character')?.id).filter(Boolean);
                                const overlapsChars = idsA.filter(id => idsB.includes(id));
                                for (const charId of overlapsChars) {
                                    const displayName = this.registry.allEntities.find(e => e.id === charId)?.displayName || charId;
                                    diagnostics.push({
                                        file: chA.relativeFilePath,
                                        rule: 'co-presence-conflict',
                                        severity,
                                        message: `Co-presence conflict: Character '${displayName}' is present in Chapter ${chA.chapterNum} and Chapter ${chB.chapterNum} (${chB.relativeFilePath}) at the same time in different locations.`,
                                    });
                                }
                            }
                        }
                    }
                }
            }
            // 5. Built-in: the public-register rule for authored posts.
            //
            // Every other record is projected out of prose and cannot contradict it.
            // A post is written *as* the character and goes out on a permanent public
            // feed, so it is the one place where the author can leak the plot.
            //
            // The rule: a post may be anchored only to a chapter where its author is
            // in a public register, or to a chapter where the author has no register
            // annotation at all (they are off-page, so nothing on the page can
            // contradict them). A private or under-pressure state produces silence.
            //
            // This is checked at the chapter, not the day. A character can be public
            // at the dinner table and private in a phone call three hours later, and
            // the post belongs to the scene it is anchored to.
            if (this.config.rules['post-register'] !== 'off') {
                const severity = (this.config.rules['post-register'] ?? 'error');
                const safe = this.config.posts.publicRegisters;
                const posts = this.loadPosts(storyDir);
                if (posts.length > 0) {
                    // (chapter, resolved character id) -> the register annotation there.
                    const registerAt = new Map();
                    for (const ch of chapters) {
                        for (const [name, val] of Object.entries(ch.registers)) {
                            const hit = this.registry.resolve(name, 'character');
                            if (!hit)
                                continue;
                            // The register is the first term: `public -> private (...)` is a
                            // performance that begins in public, which is what the reader of
                            // the feed sees.
                            registerAt.set(`${ch.chapterNum}::${hit.id}`, parseRegister(String(val)).register);
                        }
                    }
                    for (const post of posts) {
                        const authorName = post.frontmatter.author;
                        const author = authorName ? this.registry.resolve(String(authorName), 'character') : undefined;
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
                            diagnostics.push({
                                file: post.relativeFilePath,
                                rule: 'post-register',
                                severity,
                                message: `Post is anchored to chapter ${chapter}, where ${author.id} is in the ` +
                                    `'${register}' register. Only ${safe.map((r) => `'${r}'`).join(' or ')} ` +
                                    `permits a post; anything else is silence.`,
                            });
                        }
                    }
                }
            }
            // 6. Built-in: Calendar day-of-week check (`day:` frontmatter matches ISO `date:`)
            if (this.config.rules['day-of-week-mismatch'] !== 'off') {
                const severity = (this.config.rules['day-of-week-mismatch'] ?? 'error');
                for (const ch of chapters) {
                    if (typeof ch.frontmatter.day !== 'string' || ch.dates.length === 0)
                        continue;
                    const declaredDays = extractWeekdayNames(ch.frontmatter.day);
                    if (declaredDays.length === 0)
                        continue;
                    const dayLine = findFrontmatterFieldLine(ch.frontmatterText, 'day');
                    const actualStart = weekdayOfIsoDate(ch.dates[0]);
                    if (actualStart && declaredDays[0] !== actualStart) {
                        diagnostics.push({
                            file: ch.relativeFilePath,
                            line: dayLine,
                            rule: 'day-of-week-mismatch',
                            severity,
                            message: `Frontmatter \`day\` says '${declaredDays[0]}', but ${ch.dates[0]} is a ${actualStart}.`,
                        });
                    }
                    if (ch.dates.length >= 2 && declaredDays.length >= 2) {
                        const endDate = ch.dates[ch.dates.length - 1];
                        const declaredEnd = declaredDays[declaredDays.length - 1];
                        const actualEnd = weekdayOfIsoDate(endDate);
                        if (actualEnd && declaredEnd !== actualEnd) {
                            diagnostics.push({
                                file: ch.relativeFilePath,
                                line: dayLine,
                                rule: 'day-of-week-mismatch',
                                severity,
                                message: `Frontmatter \`day\` ends on '${declaredEnd}', but ${endDate} is a ${actualEnd}.`,
                            });
                        }
                    }
                }
            }
            // 7. Built-in: Weekend chapters containing weekday-only phrases
            // (unless inside dialogue referencing another day)
            if (this.config.rules['weekend-weekday-phrase'] !== 'off') {
                const severity = (this.config.rules['weekend-weekday-phrase'] ?? 'warning');
                for (const ch of chapters) {
                    const weekendDay = chapterWeekendLabel(ch);
                    if (!weekendDay || !ch.body)
                        continue;
                    const fmLinesCount = ch.frontmatterText ? ch.frontmatterText.split(/\r?\n/).length + 2 : 0;
                    const dialogueSpans = findDialogueSpans(ch.body);
                    for (const m of ch.body.matchAll(WEEKDAY_ONLY_PHRASE_RE)) {
                        const idx = m.index ?? 0;
                        const end = idx + m[0].length;
                        const enclosingDialogue = dialogueSpans.find((sp) => idx >= sp.start && end <= sp.end);
                        if (enclosingDialogue && OTHER_DAY_REF_RE.test(enclosingDialogue.text)) {
                            continue;
                        }
                        const bodyLine = ch.body.slice(0, idx).split(/\r?\n/).length;
                        diagnostics.push({
                            file: ch.relativeFilePath,
                            line: fmLinesCount + bodyLine,
                            rule: 'weekend-weekday-phrase',
                            severity,
                            message: `Weekend chapter (${weekendDay}) contains weekday-only phrase '${m[0]}' outside dialogue referencing another day.`,
                        });
                    }
                }
            }
        }
        return diagnostics;
    }
    checkEntity(name, type, ch, field, severity, diagnostics) {
        const norm = this.registry.normalize(name);
        if (!norm)
            return;
        const resolved = this.registry.resolve(norm, type);
        if (resolved)
            return;
        const ambiguousIds = this.registry.ambiguity(norm, type);
        if (!ambiguousIds && this.registry.isNonEntity(norm))
            return;
        // Line number search in frontmatter
        let line;
        const fmLineOffset = 2; // starts after the opening ---
        const lines = ch.frontmatterText.split(/\n/);
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes(name)) {
                line = i + fmLineOffset;
                break;
            }
        }
        diagnostics.push({
            file: ch.relativeFilePath,
            line,
            rule: 'unresolved-entities',
            severity,
            message: ambiguousIds
                ? `Ambiguous reference to ${type} '${norm}' in field '${field}': it could be ${ambiguousIds.join(' or ')}`
                : `Unresolved reference to ${type} '${norm}' in field '${field}'`,
        });
    }
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_ALIASES = {
    sunday: 'Sunday',
    sun: 'Sunday',
    monday: 'Monday',
    mon: 'Monday',
    tuesday: 'Tuesday',
    tues: 'Tuesday',
    tue: 'Tuesday',
    wednesday: 'Wednesday',
    wed: 'Wednesday',
    thursday: 'Thursday',
    thurs: 'Thursday',
    thu: 'Thursday',
    friday: 'Friday',
    fri: 'Friday',
    saturday: 'Saturday',
    sat: 'Saturday',
};
const WEEKDAY_TOKEN_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thurs?|fri|sat)\b/gi;
const WEEKDAY_ONLY_PHRASE_RE = /\b(after[- ]school|school pick[- ]?up|morning commute|rush[- ]hour)\b/gi;
const OTHER_DAY_REF_RE = /\b(monday|tuesday|wednesday|thursday|friday|weekday(?:s)?|workday(?:s)?|school day(?:s)?|tomorrow|yesterday|last week|next week|this week|during the week|all week)\b/i;
function extractWeekdayNames(raw) {
    const out = [];
    for (const m of raw.matchAll(WEEKDAY_TOKEN_RE)) {
        const canon = WEEKDAY_ALIASES[m[1].toLowerCase()];
        if (canon)
            out.push(canon);
    }
    return out;
}
function weekdayOfIsoDate(isoDate) {
    if (!isCalendarDate(isoDate))
        return null;
    const [y, m, d] = isoDate.split('-').map(Number);
    return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
function findFrontmatterFieldLine(fmText, field) {
    const re = new RegExp(`^\\s*${field}\\s*:`);
    const lines = fmText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i]))
            return i + 2; // starts after opening ---
    }
    return undefined;
}
function chapterWeekendLabel(ch) {
    if (ch.dates.length > 0) {
        const days = ch.dates.map(weekdayOfIsoDate).filter((d) => d !== null);
        if (days.length === ch.dates.length && days.every((d) => d === 'Saturday' || d === 'Sunday')) {
            return [...new Set(days)].join('/');
        }
        return null;
    }
    if (typeof ch.frontmatter.day === 'string') {
        const days = extractWeekdayNames(ch.frontmatter.day);
        if (days.length > 0 && days.every((d) => d === 'Saturday' || d === 'Sunday')) {
            return [...new Set(days)].join('/');
        }
    }
    return null;
}
function findDialogueSpans(body) {
    const spans = [];
    const re = /["“]([^"”\n]+)["”]/g;
    for (const m of body.matchAll(re)) {
        const start = m.index ?? 0;
        spans.push({ start, end: start + m[0].length, text: m[1] });
    }
    return spans;
}
