export interface InitResult {
    /** Files written, relative to the destination. Empty when there were conflicts. */
    created: string[];
    /** Files that already exist where the template would write, relative to the destination. */
    conflicts: string[];
    /** Template `.gitignore` files not written because the author has one. */
    keptGitignores: string[];
}
export declare function initUniverse(templateDir: string, dest: string): InitResult;
