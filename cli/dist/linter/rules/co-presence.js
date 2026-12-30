import { provablyApart } from '../time-of-day.js';
/**
 * The same character in two different places over overlapping dates.
 *
 * Chapters are compared by their RESOLVED place ids: a chapter whose location
 * entries resolve to no registry place (a distributed montage, transit, or
 * unlocated chapter) pins its characters to no particular place, so it cannot
 * co-presence-conflict (#12). Resolving also makes alias spellings of the same
 * place compare equal.
 *
 * Two chapters on the same single day also don't conflict when their `time:`
 * values can both be read and share no hour: a morning market and that
 * evening's dinner. A time that can't be read counts as any time.
 */
export const coPresenceConflict = {
    id: 'co-presence-conflict',
    check({ chapters, registry }, severity) {
        const out = [];
        const resolvedPlaceIds = (fmLocation) => {
            const locs = fmLocation ? (Array.isArray(fmLocation) ? fmLocation : [fmLocation]) : [];
            return locs
                .map((l) => registry.resolve(String(l), 'place')?.id)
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
                if (!(startA <= endB && startB <= endA))
                    continue;
                const oneDay = startA === endA && startB === endB;
                if (oneDay && provablyApart(chA.frontmatter.time, chB.frontmatter.time))
                    continue;
                // Only when both chapters resolve to places and share none of them.
                const placeIdsB = resolvedPlaceIds(chB.frontmatter.location);
                if (placeIdsB.length === 0 || placeIdsA.some((id) => placeIdsB.includes(id)))
                    continue;
                const idsA = chA.charactersPresent.map((c) => registry.resolve(c, 'character')?.id).filter(Boolean);
                const idsB = chB.charactersPresent.map((c) => registry.resolve(c, 'character')?.id).filter(Boolean);
                for (const charId of idsA.filter((id) => idsB.includes(id))) {
                    const displayName = registry.allEntities.find((e) => e.id === charId)?.displayName || charId;
                    out.push({
                        file: chA.relativeFilePath,
                        rule: 'co-presence-conflict',
                        severity,
                        message: `Co-presence conflict: Character '${displayName}' is present in Chapter ${chA.chapterNum} and Chapter ${chB.chapterNum} (${chB.relativeFilePath}) at the same time in different locations.`,
                    });
                }
            }
        }
        return out;
    },
};
