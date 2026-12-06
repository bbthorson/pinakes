#!/usr/bin/env bash
# One-off: purge the first docs demo file from this repository's history.
#
# From Sept 27 to Dec 6 2026, docs/public/demo/records.json held every compiled
# record of the demo universe, including material its own publisher withholds
# (see commit "Docs demo: publish only what the universe publishes"). The fix
# replaced the file, but the old version (blob 2ba4635) stayed in history.
#
# This rewrites only the commits from da4e50b onward, swapping that one blob
# for today's filtered demo (23d2fb7). Every other file and all commit metadata
# are unchanged; commits before da4e50b keep their hashes. The rewrite is
# deterministic, so each ref is checked against the hash it got when this
# script was written, unless the ref has moved since.
#
# Run from anywhere with git and python3 (a Codespace works). It clones into a
# temp directory, asks before pushing, and pushes atomically with leases.
# Afterwards: ask GitHub Support to purge refs/pull/* and cached views of the
# file, and delete this script.
set -euo pipefail
work=$(mktemp -d)
git clone -q --mirror https://github.com/bbthorson/pinakes.git "$work/pin"
cd "$work/pin"
git config --unset remote.origin.mirror
git for-each-ref --format='%(refname) %(objectname)' refs/heads refs/tags > ../before.txt
python3 - <<'PY'
import subprocess, os, sys
BAD = "2ba4635acd5bd33f4474cb2b5f69e820cbb2a61a"
GOOD = "23d2fb7d1cb16247c3d061f373440f3bd3a3bdc8"
PATH = "docs/public/demo/records.json"
ROOT = "da4e50b"
def git(*a, inp=None, env=None):
    return subprocess.run(["git", *a], input=inp, capture_output=True, check=True, env=env).stdout
root = git("rev-parse", ROOT + "^{commit}").decode().strip()
lines = git("rev-list", "--branches", "--tags", "--parents", "--topo-order", "--reverse").decode().split("\n")
mapping = {}
env = dict(os.environ, GIT_INDEX_FILE=os.path.abspath("../tmp-index"))
for ln in filter(None, lines):
    c, *parents = ln.split()
    if c != root and not any(p in mapping for p in parents):
        continue
    raw = git("cat-file", "commit", c)
    head, _, msg = raw.partition(b"\n\n")
    out, skip = [], False
    for h in head.split(b"\n"):
        if skip and h.startswith(b" "):
            continue
        skip = False
        if h.startswith(b"gpgsig"):
            skip = True; continue
        if h.startswith(b"tree "):
            tree = h[5:].decode()
            try:
                blob = git("rev-parse", f"{tree}:{PATH}").decode().strip()
            except subprocess.CalledProcessError:
                blob = None
            if blob == BAD:
                git("read-tree", tree, env=env)
                git("update-index", "--cacheinfo", f"100644,{GOOD},{PATH}", env=env)
                tree = git("write-tree", env=env).decode().strip()
            h = b"tree " + tree.encode()
        elif h.startswith(b"parent "):
            p = h[7:].decode()
            h = b"parent " + mapping.get(p, p).encode()
        out.append(h)
    new = git("hash-object", "-t", "commit", "-w", "--stdin", inp=b"\n".join(out) + b"\n\n" + msg).decode().strip()
    mapping[c] = new
print(len(mapping), "commits rewritten", file=sys.stderr)
for ln in git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags").decode().split("\n"):
    if not ln: continue
    ref, sha = ln.split()
    if sha in mapping:
        git("update-ref", ref, mapping[sha], sha)
        print("moved", ref)
PY
# ref, hash before the rewrite, hash after, as of 2026-12-06.
while read ref old new; do
  before=$(awk -v r="$ref" '$1==r{print $2}' ../before.txt)
  if [ "$before" = "$old" ]; then
    [ "$(git rev-parse "$ref")" = "$new" ] || { echo "MISMATCH $ref"; exit 1; }
  else
    echo "note: $ref has moved since 2026-12-06; rewritten but not checked against a known hash"
  fi
done <<'REFS'
refs/heads/claude/handle-in-registry 07bf8b069d652dc5f1c49e1e89160cd8fb8da8d0 6b1a5e22baa48440a79e8974f6754b8d960e1ae0
refs/heads/claude/keystatic-extrafields-type 749b01f28296f94bd84d7a263c22166df3ab33f5 31d05e5423bc638c4072f5bb7dc7f734f9e5f15a
refs/heads/claude/keystatic-paths f7852bbd91aa5d14daeebd250ad65336a4a3dc1f 2335bc2d96b2ddc9c64d6a4c67a29d623154065b
refs/heads/claude/keystatic-schema-fidelity 6bec37e12292f88b84ec59168c4ba2a8dd45f3d5 750f254a3c6219ad8b3f30199127de8d51133ccf
refs/heads/claude/pinakes-affect-spec-review-62f9ab 47070cf918fecb4402230aeb3294a9e4d51cac9c b228639c44785292a55d2a95b52ec755a10b9cd0
refs/heads/claude/publish-design-note 835c92d9d404259bb5af40c23c86c010ce64ed0f 7d7ce236a540fcb247ece3bc2c3f148dd0a8fbc3
refs/heads/claude/record-browser da4e50b7055811f0512f20f351ebd4918280580d d42994be80d90604752c67ddf97e8f1310e81a09
refs/heads/claude/release-1.0.0 570f08d39a240b78a6dbf0cddc04f8b07df3fd86 6d6a2efb99259b0fcfdb376b2b3b3799cf4a78e1
refs/heads/claude/supper-club-podcast-rpg-explore-1sor6e 434e1d105917f0222a9acb2e16c62add2fdf2c06 42c3f5bfd0c3d7e126a9d31e7767f7206d0bbc7b
refs/heads/feat/keystatic-and-affect-engine 7bf194ca39cf1a4799c6084efce5f6df26455296 5d91467db856cfcc880ffd7424b80250f0fca52d
refs/heads/fix/docs-internal-links 1bf912c7532ad0d8c5420d3a3fb9cab8bb597593 31caf41615649f219b2473966e5a9538dbe495af
refs/heads/main ade5671cdaa975afb09bd02bf1ee71776570df6d 0b35b53a0bebed9482592ebba487f7a27e973e0e
refs/tags/v1.1.0 081fcafc358a01a4b45f2c25b0f211b02a2f63d7 57ad9e33370b3e8e0018ba28ab0779262202effe
REFS
[ "$(git rev-list --branches --tags --objects | grep -c 2ba4635 || true)" = 0 ] || { echo "old blob still reachable"; exit 1; }
leases=(); specs=()
while read ref old; do
  new=$(git rev-parse "$ref")
  [ "$new" = "$old" ] && continue
  leases+=("--force-with-lease=$ref:$old"); specs+=("+$ref:$ref")
done < ../before.txt
[ ${#specs[@]} -gt 0 ] || { echo "Nothing to rewrite: already done."; exit 0; }
echo "Force-pushing ${#specs[@]} refs:"; printf '  %s\n' "${specs[@]}"
read -rp "Push? [y/N] " ok; [ "$ok" = y ]
git push --atomic "${leases[@]}" origin "${specs[@]}"
echo "Done. Delete $work when finished."
