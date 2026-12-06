#!/usr/bin/env bash
# Builds the starter site of a universe made by `pinakes init`, from the CLI
# in this checkout, and checks that it serves only what is due.
#
# The template site went unbuilt by anything: it shipped unable to build at
# all, and serving undated and future-dated chapters, and no check noticed. This
# runs it the way an author would, against a fixture book with a past, a
# future-dated and an undated chapter.
#
# Usage: .github/scripts/check-template-site.sh   (after `cd cli && npm ci && npm run build`)
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
u="$work/universe"

node "$repo/cli/dist/cli.js" init "$u" >/dev/null
[ -f "$u/site/.gitignore" ] || { echo "::error::init gave no site/.gitignore"; exit 1; }

book="$u/stories/01_ci_book"
cp -R "$u/stories/_story_template" "$book"
chapter() { # file, number, title, extra frontmatter
  printf -- '---\ntitle: %s\nchapter: %s\ndate: "2026-01-0%s"\n%b---\n\nText.\n' "$3" "$2" "$2" "$4" > "$book/chapters/$1"
}
chapter 01.md 1 "Past" 'publishDate: "2026-01-01T12:00:00Z"\n'
chapter 02.md 2 "SECRET-FUTURE" 'publishDate: "2999-01-01T12:00:00Z"\n'
chapter 03.md 3 "SECRET-UNDATED" ''
sed -i "s|export const BOOKS: BookEntry\[\] = \[\];|export const BOOKS: BookEntry[] = [{ folder: '01_ci_book', title: 'CI Book', published: true }];|" "$u/site/src/lib/books.ts"
grep -q "01_ci_book" "$u/site/src/lib/books.ts" || { echo "::error::could not register the fixture book in books.ts"; exit 1; }

cd "$u/site"
# The CLI in this checkout, not the one on npm that the template names. Point
# the dependency at it before installing: a release PR bumps the template to
# the version it is about to publish, which npm doesn't have yet.
node -e '
  const fs = require("fs"), p = "package.json", pkg = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!pkg.devDependencies?.["@bbthorson/pinakes"]) throw new Error("the template site no longer depends on @bbthorson/pinakes");
  pkg.devDependencies["@bbthorson/pinakes"] = "file:" + process.argv[1];
  fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
' "$repo/cli"
npm install --no-audit --no-fund --loglevel=error
npm run build

fail=0
[ -f dist/books/book1/read/1/index.html ] || { echo "::error::the past chapter has no page"; fail=1; }
for n in 2 3; do
  [ ! -e "dist/books/book1/read/$n" ] || { echo "::error::chapter $n (future-dated or undated) has a page"; fail=1; }
done
if grep -rl SECRET dist; then echo "::error::an unreleased chapter's title reached the build (files above)"; fail=1; fi

due="$(node scripts/due-chapters.mjs)"
[ "$due" = "/books/book1/read/1/" ] || { echo "::error::due-chapters.mjs listed: $due"; fail=1; }

[ "$fail" = 0 ] && echo "Template site: builds, serves only the past chapter, and agrees with due-chapters.mjs."
exit "$fail"
