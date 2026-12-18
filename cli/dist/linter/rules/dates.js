import path from 'path';
/**
 * Every chapter has a date. This used to run inside the sequence check,
 * hardcoded to error, so `non-sequential-dates: off` silently stopped
 * reporting undated chapters as well.
 */
export const missingDate = {
    id: 'missing-date',
    check({ chapters }, severity) {
        return chapters
            .filter((ch) => ch.dates.length === 0)
            .map((ch) => ({
            file: ch.relativeFilePath,
            rule: 'missing-date',
            severity,
            message: `Chapter missing valid ISO date in frontmatter \`date\` field`,
        }));
    },
};
/** In chapter order, no chapter starts before the one before it. */
export const nonSequentialDates = {
    id: 'non-sequential-dates',
    check({ chapters }, severity) {
        const out = [];
        const sorted = [...chapters].sort((a, b) => {
            const aNum = typeof a.chapterNum === 'number' ? a.chapterNum : 0;
            const bNum = typeof b.chapterNum === 'number' ? b.chapterNum : 0;
            return aNum - bNum;
        });
        let lastStartDate = null;
        let lastChapterFile = '';
        for (const ch of sorted) {
            // Undated chapters are reported by missing-date; there is nothing to order.
            if (ch.dates.length === 0)
                continue;
            const start = ch.dates[0];
            if (lastStartDate && start < lastStartDate) {
                out.push({
                    file: ch.relativeFilePath,
                    rule: 'non-sequential-dates',
                    severity,
                    message: `Chapter date (${start}) is out of sequence. It occurs before previous chapter ${lastChapterFile} date (${lastStartDate}).`,
                });
            }
            lastStartDate = start;
            lastChapterFile = path.basename(ch.filePath);
        }
        return out;
    },
};
