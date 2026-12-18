import path from 'path';
/**
 * Chapter numbers are record ids (`scene.book1.ch12`), so a repeat compiles
 * two records under one id. Not configurable for that reason.
 */
export const duplicateChapter = {
    id: 'duplicate-chapter',
    fixedSeverity: 'error',
    check({ chapters }, severity) {
        const out = [];
        const byNum = new Map();
        for (const ch of chapters) {
            const first = byNum.get(String(ch.chapterNum));
            if (first) {
                out.push({
                    file: ch.relativeFilePath,
                    rule: 'duplicate-chapter',
                    severity,
                    message: `Chapter ${ch.chapterNum} is also declared by ${first}.`,
                });
            }
            else {
                byNum.set(String(ch.chapterNum), path.basename(ch.filePath));
            }
        }
        return out;
    },
};
