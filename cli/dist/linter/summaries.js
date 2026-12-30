export function chapterSummariesFor(ch, registry) {
    const raw = ch.onPageSummaryFor;
    if (raw === undefined || raw === null)
        return { entries: [], problems: [] };
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        return { entries: [], problems: ['`on_page_summary_for` must be a map of character name to summary.'] };
    }
    const present = new Set(ch.charactersPresent.map((c) => registry.resolve(c, 'character')?.id).filter(Boolean));
    const entries = [];
    const problems = [];
    for (const [name, text] of Object.entries(raw)) {
        const id = registry.resolve(name, 'character')?.id;
        if (!id) {
            problems.push(`\`on_page_summary_for\` names '${name}', who is not one registered character.`);
        }
        else if (!present.has(id)) {
            problems.push(`\`on_page_summary_for\` names '${name}', who is not in \`characters_present\`.`);
        }
        else if (typeof text !== 'string' || !text.trim()) {
            problems.push(`\`on_page_summary_for\` has no text for '${name}'.`);
        }
        else if (entries.some((e) => e.subject === id)) {
            problems.push(`\`on_page_summary_for\` names '${name}' twice, under two spellings.`);
        }
        else {
            entries.push({ subject: id, text: text.trim() });
        }
    }
    return { entries: problems.length ? [] : entries, problems };
}
