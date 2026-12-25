//! Three-way merge of a document's text (spec #297): a save made from a text
//! older than the file. The editor started from `base`; the file has since
//! become `theirs` (an arriving edit was merged into it); the save is `mine`.
//! The result holds both: what changed in the file and what was typed.
//!
//! A diff3: the regions where the file and the save differ from `base` are
//! found line by line, then, where both changed the same lines, word by word,
//! then, where both changed the same words, character by character. A change
//! made the same way on both sides is kept once (a save that already holds
//! the arriving edit adds nothing twice). Two different changes to the same
//! characters are both kept, the save's first: no word from either side is
//! lost, and the user's text is never rewritten.
//!
//! Text neither side changed is written once however large the edits are: a
//! token found on one side only never takes part in the alignment (a find and
//! replace over a whole Note costs nothing), and where the alignment would
//! still take too long, tokens found once on each side anchor it instead.

use std::collections::HashMap;

/// `mine` and `theirs`, both made from `base`, merged into one text.
pub fn merge3(base: &str, theirs: &str, mine: &str) -> String {
    let mut out = String::new();
    merge_by(0, base, theirs, mine, &mut out);
    out
}

/// Merge at one level (0: lines, 1: words, 2: characters); a region both
/// sides changed goes down a level.
fn merge_by(level: usize, base: &str, theirs: &str, mine: &str, out: &mut String) {
    let split = [lines, words, chars][level];
    let (b, t, m) = (split(base), split(theirs), split(mine));
    diff3(&b, &t, &m, |chunk| match chunk {
        Chunk::Same(tokens) => tokens.iter().for_each(|s| out.push_str(s)),
        Chunk::Both { base, theirs, mine } if level < 2 => merge_by(
            level + 1,
            &base.concat(),
            &theirs.concat(),
            &mine.concat(),
            out,
        ),
        Chunk::Both { theirs, mine, .. } => {
            let c = |t: &[&str]| t.concat().chars().collect::<Vec<_>>();
            keep_both(out, &c(mine), &c(theirs))
        }
    });
}

fn lines(s: &str) -> Vec<&str> {
    s.split_inclusive('\n').collect()
}

/// Runs of letters and digits, and every other character on its own.
fn words(s: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0;
    for (i, c) in s.char_indices() {
        let end = i + c.len_utf8();
        let next_joins =
            c.is_alphanumeric() && s[end..].chars().next().is_some_and(char::is_alphanumeric);
        if !next_joins {
            out.push(&s[start..end]);
            start = end;
        }
    }
    out
}

fn chars(s: &str) -> Vec<&str> {
    s.char_indices()
        .map(|(i, c)| &s[i..i + c.len_utf8()])
        .collect()
}

/// Two different changes to the same characters: the save's, then the
/// file's, with the whole lines they share at their start and end written once.
fn keep_both(out: &mut String, mine: &[char], theirs: &[char]) {
    let start = mine.iter().zip(theirs).take_while(|(a, b)| a == b).count();
    let start = mine[..start]
        .iter()
        .rposition(|&c| c == '\n')
        .map_or(0, |i| i + 1);
    let end = mine[start..]
        .iter()
        .rev()
        .zip(theirs[start..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    // A shared end counts from the start of a line in both.
    let line_start =
        |s: &[char], len: usize| len == s.len() - start || s[s.len() - len - 1] == '\n';
    let end = (0..=end)
        .rev()
        .find(|&e| e == 0 || (line_start(mine, e) && line_start(theirs, e)))
        .unwrap_or(0);
    out.extend(&mine[..start]);
    out.extend(&mine[start..mine.len() - end]);
    out.extend(&theirs[start..theirs.len() - end]);
    out.extend(&mine[mine.len() - end..]);
}

enum Chunk<'a, T> {
    /// Tokens both sides kept, or changed the same way, or only one side changed.
    Same(&'a [T]),
    /// A region both sides changed, each its own way.
    Both {
        base: &'a [T],
        theirs: &'a [T],
        mine: &'a [T],
    },
}

/// Walk `base` against both sides, handing `emit` the merged text chunk by chunk.
fn diff3<'a, T: Eq + std::hash::Hash>(
    base: &'a [T],
    theirs: &'a [T],
    mine: &'a [T],
    mut emit: impl FnMut(Chunk<'a, T>),
) {
    let to_theirs = matched(base, theirs);
    let to_mine = matched(base, mine);
    let (mut i, mut t, mut m) = (0, 0, 0);
    loop {
        // Tokens neither side touched.
        let stable = i;
        while i < base.len() && to_theirs[i] == Some(t) && to_mine[i] == Some(m) {
            i += 1;
            t += 1;
            m += 1;
        }
        if i > stable {
            emit(Chunk::Same(&base[stable..i]));
        }
        if i == base.len() && t == theirs.len() && m == mine.len() {
            return;
        }
        // Up to the next token both sides kept.
        let (j, jt, jm) = (i..base.len())
            .find_map(|j| Some((j, to_theirs[j]?, to_mine[j]?)))
            .unwrap_or((base.len(), theirs.len(), mine.len()));
        let (o, th, mi) = (&base[i..j], &theirs[t..jt], &mine[m..jm]);
        if mi == o || mi == th {
            emit(Chunk::Same(th));
        } else if th == o {
            emit(Chunk::Same(mi));
        } else {
            // Changes of the two sides that sit next to each other without
            // overlapping are each kept; only overlapping ones are merged finer.
            let theirs_hunks = hunks(&to_theirs, (i, j), (t, jt));
            let mine_hunks = hunks(&to_mine, (i, j), (m, jm));
            let mut all: Vec<(Hunk, bool)> = theirs_hunks
                .iter()
                .map(|&h| (h, false))
                .chain(mine_hunks.iter().map(|&h| (h, true)))
                .collect();
            all.sort_by_key(|(h, _)| (h.base.0, h.base.1));
            let mut k = 0;
            while k < all.len() {
                // A cluster: hunks that overlap, or insert at one place.
                let (cs, mut ce) = all[k].0.base;
                let mut end = k + 1;
                while end < all.len() {
                    let (bs, be) = all[end].0.base;
                    let inside = bs < ce && cs < be;
                    let same_place = bs == be && cs == ce && bs == cs;
                    if !(inside || same_place) {
                        break;
                    }
                    ce = ce.max(be);
                    end += 1;
                }
                let cluster = &all[k..end];
                let side = |mine: bool| {
                    let hs: Vec<&Hunk> = cluster
                        .iter()
                        .filter(|(_, m)| *m == mine)
                        .map(|(h, _)| h)
                        .collect();
                    let (first, last) = (hs.first()?, hs.last()?);
                    Some((
                        first.side.0 - (first.base.0 - cs),
                        last.side.1 + (ce - last.base.1),
                    ))
                };
                match (side(false), side(true)) {
                    (Some((ts, te)), Some((ms, me))) => {
                        let (o, th, mi) = (&base[cs..ce], &theirs[ts..te], &mine[ms..me]);
                        if th == mi {
                            emit(Chunk::Same(th));
                        } else {
                            emit(Chunk::Both {
                                base: o,
                                theirs: th,
                                mine: mi,
                            });
                        }
                    }
                    (Some((ts, te)), None) => emit(Chunk::Same(&theirs[ts..te])),
                    (None, Some((ms, me))) => emit(Chunk::Same(&mine[ms..me])),
                    (None, None) => unreachable!("a cluster holds a hunk"),
                }
                k = end;
            }
        }
        (i, t, m) = (j, jt, jm);
    }
}

/// One side's change: base tokens `base.0..base.1` became the side's
/// `side.0..side.1`.
#[derive(Clone, Copy)]
struct Hunk {
    base: (usize, usize),
    side: (usize, usize),
}

/// One side's changes within base `range`, which that side holds as `side`.
fn hunks(to: &[Option<usize>], range: (usize, usize), side: (usize, usize)) -> Vec<Hunk> {
    let mut out = Vec::new();
    let (mut pb, mut ps) = (range.0, side.0);
    let kept = (range.0..range.1)
        .filter_map(|k| Some((k, to[k]?)))
        .chain([(range.1, side.1)]);
    for (k, ks) in kept {
        if pb < k || ps < ks {
            out.push(Hunk {
                base: (pb, k),
                side: (ps, ks),
            });
        }
        (pb, ps) = (k + 1, ks + 1);
    }
    out
}

/// For each token of `a`, the token of `b` it is kept as, if any.
pub(crate) fn matched<T: Eq + std::hash::Hash>(a: &[T], b: &[T]) -> Vec<Option<usize>> {
    // Tokens as numbers, so comparing two is cheap.
    let mut by_value: HashMap<&T, usize> = HashMap::new();
    let (mut ia, mut ib) = (Vec::with_capacity(a.len()), Vec::with_capacity(b.len()));
    for (side, ids) in [(a, &mut ia), (b, &mut ib)] {
        for t in side {
            let next = by_value.len();
            ids.push(*by_value.entry(t).or_insert(next));
        }
    }
    let mut in_a = vec![usize::MAX; by_value.len()];
    let mut in_b = vec![usize::MAX; by_value.len()];
    let mut to = vec![None; a.len()];
    let mut stamp = 0;
    // Ranges of `a` and `b` still to align.
    let mut todo = vec![(0, a.len(), 0, b.len())];
    while let Some((mut a0, mut a1, mut b0, mut b1)) = todo.pop() {
        while a0 < a1 && b0 < b1 && ia[a0] == ib[b0] {
            to[a0] = Some(b0);
            (a0, b0) = (a0 + 1, b0 + 1);
        }
        while a0 < a1 && b0 < b1 && ia[a1 - 1] == ib[b1 - 1] {
            (a1, b1) = (a1 - 1, b1 - 1);
            to[a1] = Some(b1);
        }
        if a0 == a1 || b0 == b1 {
            continue;
        }
        // A token on one side only is never kept as one on the other: leave
        // it out, so the alignment only walks what could match.
        stamp += 1;
        (a0..a1).for_each(|k| in_a[ia[k]] = stamp);
        (b0..b1).for_each(|k| in_b[ib[k]] = stamp);
        let ra: Vec<usize> = (a0..a1).filter(|&k| in_b[ia[k]] == stamp).collect();
        let rb: Vec<usize> = (b0..b1).filter(|&k| in_a[ib[k]] == stamp).collect();
        let xa: Vec<usize> = ra.iter().map(|&k| ia[k]).collect();
        let xb: Vec<usize> = rb.iter().map(|&k| ib[k]).collect();
        if let Some(pairs) = myers(&xa, &xb) {
            for (x, y) in pairs {
                to[ra[x]] = Some(rb[y]);
            }
            continue;
        }
        // Too far apart to align in time: keep the tokens found once on each
        // side, in order, and align what lies between them the same way.
        let (mut pa, mut pb) = (a0, b0);
        for (x, y) in unique_in_both(&xa, &xb) {
            let (ka, kb) = (ra[x], rb[y]);
            to[ka] = Some(kb);
            todo.push((pa, ka, pb, kb));
            (pa, pb) = (ka + 1, kb + 1);
        }
        if pa > a0 {
            todo.push((pa, a1, pb, b1));
        }
    }
    to
}

/// The tokens found exactly once in `a` and once in `b`, as the longest run
/// of them in the same order on both sides (patience diff).
fn unique_in_both(a: &[usize], b: &[usize]) -> Vec<(usize, usize)> {
    let mut seen: HashMap<usize, (usize, usize, usize, usize)> = HashMap::new();
    for (k, &t) in a.iter().enumerate() {
        let e = seen.entry(t).or_insert((0, 0, 0, 0));
        (e.0, e.1) = (e.0 + 1, k);
    }
    for (k, &t) in b.iter().enumerate() {
        if let Some(e) = seen.get_mut(&t) {
            (e.2, e.3) = (e.2 + 1, k);
        }
    }
    let mut pairs: Vec<(usize, usize)> = seen
        .into_values()
        .filter(|e| e.0 == 1 && e.2 == 1)
        .map(|e| (e.1, e.3))
        .collect();
    pairs.sort_unstable();
    // Longest increasing run of positions in `b`.
    let mut tails: Vec<usize> = Vec::new();
    let mut prev = vec![usize::MAX; pairs.len()];
    for i in 0..pairs.len() {
        let at = tails.partition_point(|&j| pairs[j].1 < pairs[i].1);
        if at > 0 {
            prev[i] = tails[at - 1];
        }
        if at == tails.len() {
            tails.push(i);
        } else {
            tails[at] = i;
        }
    }
    let mut run = Vec::new();
    let mut i = tails.last().copied().unwrap_or(usize::MAX);
    while i != usize::MAX {
        run.push(pairs[i]);
        i = prev[i];
    }
    run.reverse();
    run
}

/// Past this many edits an alignment is abandoned for a cheaper one: time and
/// memory grow with its square, and it runs under the Vault lock.
const MOST_EDITS: usize = 2000;

/// The pairs of equal tokens on a shortest edit script from `a` to `b`
/// (Myers, 1986), in order; `None` past `MOST_EDITS` edits.
fn myers<T: Eq>(a: &[T], b: &[T]) -> Option<Vec<(usize, usize)>> {
    let (n, m) = (a.len() as isize, b.len() as isize);
    if n == 0 || m == 0 {
        return Some(Vec::new());
    }
    let most = (n + m).min(MOST_EDITS as isize);
    let off = most + 1;
    let mut v = vec![0isize; 2 * off as usize + 1];
    // trace[d]: v over diagonals -d..=d as it stood before step d.
    let mut trace: Vec<Vec<isize>> = Vec::new();
    let at = |k: isize| (k + off) as usize;
    let mut found = None;
    'outer: for d in 0..=most {
        trace.push(v[at(-d)..=at(d)].to_vec());
        for k in (-d..=d).step_by(2) {
            let mut x = if k == -d || (k != d && v[at(k - 1)] < v[at(k + 1)]) {
                v[at(k + 1)]
            } else {
                v[at(k - 1)] + 1
            };
            let mut y = x - k;
            while x < n && y < m && a[x as usize] == b[y as usize] {
                x += 1;
                y += 1;
            }
            v[at(k)] = x;
            if x >= n && y >= m {
                found = Some(d);
                break 'outer;
            }
        }
    }
    let edits = found?;
    let mut pairs = Vec::new();
    let (mut x, mut y) = (n, m);
    for d in (1..=edits).rev() {
        let w = &trace[d as usize];
        let get = |k: isize| w[(k + d) as usize];
        let k = x - y;
        let prev = if k == -d || (k != d && get(k - 1) < get(k + 1)) {
            k + 1
        } else {
            k - 1
        };
        let px = get(prev);
        let py = px - prev;
        while x > px && y > py {
            x -= 1;
            y -= 1;
            pairs.push((x as usize, y as usize));
        }
        (x, y) = (px, py);
    }
    while x > 0 && y > 0 {
        x -= 1;
        y -= 1;
        pairs.push((x as usize, y as usize));
    }
    pairs.reverse();
    Some(pairs)
}

#[cfg(test)]
mod tests {
    use super::merge3;
    use std::collections::HashSet;

    #[test]
    fn an_unchanged_side_takes_the_other() {
        assert_eq!(merge3("one\n", "one\n", "one two\n"), "one two\n");
        assert_eq!(merge3("one\n", "one two\n", "one\n"), "one two\n");
    }

    #[test]
    fn edits_on_different_lines_are_both_kept() {
        let base = "# Title\n\nfirst\n\nsecond\n";
        let theirs = "# Title\n\nfirst, from the phone\n\nsecond\n";
        let mine = "# Title\n\nfirst\n\nsecond, typed here\n";
        assert_eq!(
            merge3(base, theirs, mine),
            "# Title\n\nfirst, from the phone\n\nsecond, typed here\n"
        );
    }

    #[test]
    fn edits_in_one_line_are_merged_by_character() {
        assert_eq!(
            merge3("hello world\n", "Hello world\n", "hello world, again\n"),
            "Hello world, again\n"
        );
    }

    #[test]
    fn the_same_change_on_both_sides_is_kept_once() {
        assert_eq!(merge3("a\n", "a\nb\n", "a\nb\n"), "a\nb\n");
        assert_eq!(merge3("a\n", "a\nb\n", "a\nb\nc\n"), "a\nb\nc\n");
    }

    #[test]
    fn two_different_insertions_at_one_place_are_both_kept_the_save_first() {
        assert_eq!(merge3("ab", "aYb", "aXb"), "aXYb");
        assert_eq!(
            merge3("one\n", "one\nthem\n", "one\nme\n"),
            "one\nme\nthem\n"
        );
    }

    #[test]
    fn a_deletion_on_one_side_and_an_edit_elsewhere_are_both_kept() {
        let base = "a\nb\nc\nd\n";
        assert_eq!(merge3(base, "a\nc\nd\n", "a\nb\nc\nd!\n"), "a\nc\nd!\n");
    }

    #[test]
    fn non_ascii_text_is_merged_by_character_not_byte() {
        assert_eq!(
            merge3("Ἐν ἀρχῇ\n", "Ἐν ἀρχῇ ἦν\n", "« Ἐν ἀρχῇ\n"),
            "« Ἐν ἀρχῇ ἦν\n"
        );
    }

    /// A seeded generator of one Note and two edits of it: each line keeps
    /// the id of the base line it came from, and each side records which
    /// base lines it changed (edited, deleted or moved).
    mod gen {
        use rand::rngs::StdRng;
        use rand::Rng;
        use std::collections::HashSet;

        const WORDS: &[&str] = &[
            "the",
            "a",
            "and",
            "of",
            "in",
            "Lord",
            "said",
            "unto",
            "him",
            "light",
            "word",
            "was",
            "God",
            "beginning",
            "with",
            "-",
            "1:1",
            "**",
            "[[John]]",
        ];

        pub type Line = (Option<usize>, String);

        pub fn base(rng: &mut StdRng, lines: usize) -> Vec<Line> {
            (0..lines)
                .map(|i| {
                    let n = rng.gen_range(0..8);
                    let mut s = format!("[{i}]");
                    for _ in 0..n {
                        s.push(' ');
                        s.push_str(WORDS[rng.gen_range(0..WORDS.len())]);
                    }
                    s.push('\n');
                    (Some(i), s)
                })
                .collect()
        }

        /// Apply `edits` random edits to `doc`; `tag` makes inserted words
        /// belong to this side only.
        pub fn edit(
            rng: &mut StdRng,
            doc: &[Line],
            edits: usize,
            tag: &str,
            changed: &mut HashSet<usize>,
        ) -> Vec<Line> {
            let mut doc = doc.to_vec();
            for k in 0..edits {
                if doc.is_empty() {
                    doc.push((None, format!("<{tag}{k}> new\n")));
                    continue;
                }
                let at = rng.gen_range(0..doc.len());
                match rng.gen_range(0..10) {
                    // Change a word, or add one.
                    0..=4 => {
                        let (id, line) = &mut doc[at];
                        let mut words: Vec<String> =
                            line.trim_end().split(' ').map(str::to_string).collect();
                        let w = rng.gen_range(0..=words.len());
                        let fresh = format!("<{tag}{k}>");
                        if w > 0 && w < words.len() && rng.gen_bool(0.5) {
                            words[w] = fresh;
                        } else {
                            words.insert(w.max(1), fresh);
                        }
                        *line = words.join(" ") + "\n";
                        id.map(|i| changed.insert(i));
                    }
                    5 => {
                        let (id, _) = doc.remove(at);
                        id.map(|i| changed.insert(i));
                    }
                    6..=7 => doc.insert(at, (None, format!("<{tag}{k}> inserted line\n"))),
                    _ => move_one(rng, &mut doc, changed),
                }
            }
            doc
        }

        /// Move `n` lines each a few lines up or down, as reordering does.
        pub fn reorder(
            rng: &mut StdRng,
            doc: &[Line],
            n: usize,
            changed: &mut HashSet<usize>,
        ) -> Vec<Line> {
            let mut doc = doc.to_vec();
            for _ in 0..n {
                move_one(rng, &mut doc, changed);
            }
            doc
        }

        /// Move a line a few lines up or down: the lines it passes count as
        /// changed too, as moving them past it is the same edit.
        fn move_one(rng: &mut StdRng, doc: &mut Vec<Line>, changed: &mut HashSet<usize>) {
            if doc.is_empty() {
                return;
            }
            let at = rng.gen_range(0..doc.len());
            let to = (at + rng.gen_range(0..7))
                .saturating_sub(3)
                .min(doc.len() - 1);
            for (id, _) in &doc[at.min(to)..=at.max(to)] {
                id.map(|i| changed.insert(i));
            }
            let line = doc.remove(at);
            doc.insert(to, line);
        }

        /// Replace one common word by another in every line, as a find and
        /// replace across the whole Note does.
        pub fn replace_all(doc: &[Line], changed: &mut HashSet<usize>) -> Vec<Line> {
            doc.iter()
                .map(|(id, line)| {
                    let new = line.replace(" the", " THE").replace(" and", " AND");
                    if new != *line {
                        id.map(|i| changed.insert(i));
                    }
                    (*id, new)
                })
                .collect()
        }

        pub fn text(doc: &[Line]) -> String {
            doc.iter().map(|(_, l)| l.as_str()).collect()
        }
    }

    /// The property behind "no text appears twice" (spec #297): every line
    /// of the base that neither side changed is in the merge exactly once, and
    /// the merge is never the two whole versions.
    fn check(
        seed: u64,
        base: &[gen::Line],
        theirs: &[gen::Line],
        mine: &[gen::Line],
        changed: (&HashSet<usize>, &HashSet<usize>),
    ) {
        let (bt, tt, mt) = (gen::text(base), gen::text(theirs), gen::text(mine));
        let start = std::time::Instant::now();
        let out = merge3(&bt, &tt, &mt);
        let took = start.elapsed();
        assert!(
            took.as_secs_f64() < 2.0,
            "seed {seed}: merge3 took {took:?}"
        );
        let (by_theirs, by_mine) = changed;
        let count = |line: &str| out.split_inclusive('\n').filter(|l| *l == line).count();
        for (id, line) in base {
            let id = id.unwrap();
            if !by_theirs.contains(&id) && !by_mine.contains(&id) {
                assert_eq!(count(line), 1, "seed {seed}: unchanged {line:?}");
            }
        }
        if bt.lines().count() > 10 && tt != bt && mt != bt && tt != mt {
            assert!(
                !(out.contains(&tt) && out.contains(&mt)),
                "seed {seed}: both whole versions in the merge"
            );
        }
    }

    #[test]
    fn merging_never_duplicates_unchanged_text() {
        use rand::{Rng, SeedableRng};
        for seed in 0..300u64 {
            let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
            let lines = if seed % 10 == 9 {
                rng.gen_range(2_000..4_000)
            } else {
                rng.gen_range(0..60)
            };
            let base = gen::base(&mut rng, lines);
            let (mut by_theirs, mut by_mine) = (HashSet::new(), HashSet::new());
            let edits = |rng: &mut rand::rngs::StdRng| {
                if seed % 10 == 9 {
                    rng.gen_range(0..3_000)
                } else {
                    rng.gen_range(0..12)
                }
            };
            let n = edits(&mut rng);
            let mut theirs = gen::edit(&mut rng, &base, n, "them", &mut by_theirs);
            if rng.gen_bool(0.3) {
                theirs = gen::replace_all(&theirs, &mut by_theirs);
            }
            // Lines reordered past what one alignment allows.
            if seed % 20 == 19 {
                theirs = gen::reorder(&mut rng, &theirs, 4_000, &mut by_theirs);
            }
            let n = edits(&mut rng);
            let mine = gen::edit(&mut rng, &base, n, "me", &mut by_mine);
            check(seed, &base, &theirs, &mine, (&by_theirs, &by_mine));
        }
    }

    /// The case the review found: a find and replace over a 3,000-line Note
    /// arrives while one line is typed in: the merge is the replaced Note with
    /// the typed words, not the two Notes one after the other.
    #[test]
    fn a_replace_over_a_long_note_and_one_typed_line_merge_without_duplication() {
        let line = |i: usize, the: &str, and: &str, typed: &str| {
            format!("[{i}] {the} word {and} {the} light{typed}\n")
        };
        let note = |the, and, typed_at| {
            (0..3_000)
                .map(|i| line(i, the, and, if i == typed_at { ", typed" } else { "" }))
                .collect::<String>()
        };
        let base = note("the", "and", usize::MAX);
        let theirs = note("THE", "AND", usize::MAX);
        let mine = note("the", "and", 1_500);
        let start = std::time::Instant::now();
        assert_eq!(merge3(&base, &theirs, &mine), note("THE", "AND", 1_500));
        assert!(start.elapsed().as_secs_f64() < 2.0, "{:?}", start.elapsed());
    }

    #[test]
    fn empty_texts_merge() {
        assert_eq!(merge3("", "", ""), "");
        assert_eq!(merge3("", "them", "me"), "methem");
        assert_eq!(merge3("x", "", "x"), "");
    }
}
