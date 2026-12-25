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
//! Lines are paired before they are merged: a line each side kept whole, then,
//! between two of those, a line with the one sharing most of its words. A
//! line both sides edited is merged with its own two versions only, so a find
//! and replace over a whole Note and a word typed in it make one Note.
//!
//! Text neither side changed is written once however large the edits are: a
//! token found on one side only never takes part in the alignment (a find and
//! replace over a whole Note costs nothing); where the alignment would still
//! take too long, tokens found once on each side anchor it, and where none
//! is found once (a long list of the same lines) it is aligned a stretch at
//! a time.

use std::collections::{HashMap, HashSet};

/// `mine` and `theirs`, both made from `base`, merged into one text.
pub fn merge3(base: &str, theirs: &str, mine: &str) -> String {
    let mut out = String::new();
    merge_by(0, base, theirs, mine, &mut out);
    out
}

/// Merge at one level (0: lines, 1: words, 2: characters); a region both
/// sides changed goes down a level, unless it is lines a side rewrote into
/// lines with nothing of the base but spaces: then both are kept, line by line.
fn merge_by(level: usize, base: &str, theirs: &str, mine: &str, out: &mut String) {
    let split = [lines, words, chars][level];
    let (b, t, m) = (split(base), split(theirs), split(mine));
    let align = |side| {
        if level == 0 {
            paired_lines(&b, side)
        } else {
            matched(&b, side)
        }
    };
    let (to_theirs, to_mine) = (align(&t), align(&m));
    diff3(&b, &t, &m, &to_theirs, &to_mine, |chunk| match chunk {
        Chunk::Same(tokens) => tokens.iter().for_each(|s| out.push_str(s)),
        Chunk::Both { base, theirs, mine }
            if level == 1 || (level == 0 && merges_finer(base, theirs, mine)) =>
        {
            merge_by(
                level + 1,
                &base.concat(),
                &theirs.concat(),
                &mine.concat(),
                out,
            )
        }
        Chunk::Both { base, theirs, mine } if level == 0 => {
            keep_both_lines(base, theirs, mine, out)
        }
        Chunk::Both { theirs, mine, .. } => {
            let c = |t: &[&str]| t.concat().chars().collect::<Vec<_>>();
            keep_both(out, &c(mine), &c(theirs))
        }
    });
}

/// Lines both sides changed, too different to merge word by word: between
/// two base lines both kept as they were, the lines the save changed or
/// added, then the file's. A base line one side kept and the other changed
/// or deleted is not kept twice: the change stands.
fn keep_both_lines(base: &[&str], theirs: &[&str], mine: &[&str], out: &mut String) {
    let (to_theirs, to_mine) = (matched(base, theirs), matched(base, mine));
    let kept = |to: &[Option<usize>], len: usize| {
        let mut kept = vec![false; len];
        to.iter().flatten().for_each(|&k| kept[k] = true);
        kept
    };
    let (kept_theirs, kept_mine) = (kept(&to_theirs, theirs.len()), kept(&to_mine, mine.len()));
    let changed = |side: &[&str], kept: &[bool], range: std::ops::Range<usize>| -> Vec<char> {
        range
            .filter(|&k| !kept[k])
            .flat_map(|k| side[k].chars())
            .collect()
    };
    let (mut t, mut m) = (0, 0);
    let both_kept = (0..base.len())
        .filter_map(|i| Some((i, to_theirs[i]?, to_mine[i]?)))
        .chain([(base.len(), theirs.len(), mine.len())]);
    for (i, jt, jm) in both_kept {
        keep_both(
            out,
            &changed(mine, &kept_mine, m..jm),
            &changed(theirs, &kept_theirs, t..jt),
        );
        if i < base.len() {
            out.push_str(base[i]);
        }
        (t, m) = (jt + 1, jm + 1);
    }
}

/// Whether lines both sides changed are worth merging word by word: one line
/// each, or each side kept something of the base other than spaces. A
/// version with nothing else in common with the base would only be matched
/// on its spaces, and the other side's edits land between its words.
fn merges_finer(base: &[&str], theirs: &[&str], mine: &[&str]) -> bool {
    let all_words = |ls: &[&str]| -> HashSet<String> {
        ls.iter()
            .flat_map(|l| words(l))
            .filter(|w| !w.trim().is_empty())
            .map(str::to_string)
            .collect()
    };
    let in_base = all_words(base);
    let keeps = |side: &[&str]| !all_words(side).is_disjoint(&in_base);
    [base, theirs, mine].iter().all(|r| r.len() <= 1) || (keeps(theirs) && keeps(mine))
}

/// A run of letters and digits, rather than a space or a sign.
fn is_word(w: &str) -> bool {
    w.chars().next().is_some_and(char::is_alphanumeric)
}

fn lines(s: &str) -> Vec<&str> {
    s.split_inclusive('\n').collect()
}

/// For each line of `a`, the line of `b` it is kept as or became. A line
/// found once on each side and kept by a line alignment is kept as itself;
/// between two of those, a line becomes the one holding most of its words,
/// by an alignment of words. Words rather than whole lines, as in a run of
/// equal lines (a checklist) a line alignment can take an edited line for a
/// new one and drop another line far from it.
fn paired_lines(a: &[&str], b: &[&str]) -> Vec<Option<usize>> {
    let mut counts: HashMap<&str, (usize, usize)> = HashMap::new();
    a.iter().for_each(|l| counts.entry(l).or_default().0 += 1);
    b.iter().for_each(|l| counts.entry(l).or_default().1 += 1);
    let anchors = matched(a, b)
        .into_iter()
        .enumerate()
        .filter_map(|(ka, kb)| Some((ka, kb?)))
        .filter(|&(ka, _)| counts[a[ka]] == (1, 1));
    let mut to = vec![None; a.len()];
    let (mut pa, mut pb) = (0, 0);
    for (ka, kb) in anchors.chain([(a.len(), b.len())]) {
        for (x, y) in pair_by_words(&a[pa..ka], &b[pb..kb]) {
            to[pa + x] = Some(pb + y);
        }
        if ka < a.len() {
            to[ka] = Some(kb);
        }
        (pa, pb) = (ka + 1, kb + 1);
    }
    to
}

/// Pairs of a line of `a` with the line of `b` holding most of its words, by
/// an alignment of the words of both, in order.
fn pair_by_words(a: &[&str], b: &[&str]) -> Vec<(usize, usize)> {
    if a.is_empty() || b.is_empty() {
        return Vec::new();
    }
    let ((wa, la), (wb, lb)) = (words_by_line(a), words_by_line(b));
    // Both run forward, so the words a pair of lines shares are consecutive.
    // Only words count, signs and spaces only between equal lines: two lines
    // that share nothing else (`- [ ] milk`, `- [ ] read`) are not one line
    // edited.
    let mut best: Vec<Option<(usize, usize)>> = vec![None; a.len()];
    let mut run = ((usize::MAX, usize::MAX), 0);
    let pairs = matched(&wa, &wb)
        .into_iter()
        .enumerate()
        .filter_map(|(x, y)| Some((x, la[x], lb[y?])))
        .filter(|&(x, ka, kb)| is_word(wa[x]) || a[ka] == b[kb])
        .map(|(_, ka, kb)| Some((ka, kb)))
        .chain([None]);
    for pair in pairs {
        if pair == Some(run.0) {
            run.1 += 1;
            continue;
        }
        let ((x, y), n) = run;
        if n > 0 && best[x].is_none_or(|(_, most)| n > most) {
            best[x] = Some((y, n));
        }
        run = (pair.unwrap_or_default(), 1);
    }
    let mut out = Vec::new();
    for (k, pair) in best.into_iter().enumerate() {
        if let Some((j, _)) = pair {
            if out.last().is_none_or(|&(_, l)| j > l) {
                out.push((k, j));
            }
        }
    }
    out
}

/// The words and signs of `lines`, each with the index of its line; a blank
/// line is one token. Spaces are left out: a run of lines with many would
/// otherwise outweigh the words two lines share.
fn words_by_line<'a>(lines: &[&'a str]) -> (Vec<&'a str>, Vec<usize>) {
    lines
        .iter()
        .enumerate()
        .flat_map(|(k, l)| {
            let ws: Vec<&str> = words(l)
                .into_iter()
                .filter(|w| !w.trim().is_empty())
                .collect();
            let ws = if ws.is_empty() { vec![*l] } else { ws };
            ws.into_iter().map(move |w| (w, k))
        })
        .unzip()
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

/// Walk `base` against both sides, handing `emit` the merged text chunk by
/// chunk; `to_theirs` and `to_mine` give, for each base token, the token of
/// that side it is kept as or became (a paired line, maybe edited).
fn diff3<'a, T: Eq>(
    base: &'a [T],
    theirs: &'a [T],
    mine: &'a [T],
    to_theirs: &[Option<usize>],
    to_mine: &[Option<usize>],
    mut emit: impl FnMut(Chunk<'a, T>),
) {
    // Where both sides kept base token `j`, unless each edited it its own way.
    let settled = |j: usize| -> Option<(usize, usize)> {
        let (jt, jm) = (to_theirs[j]?, to_mine[j]?);
        let (o, th, mi) = (&base[j], &theirs[jt], &mine[jm]);
        (th == o || mi == o || th == mi).then_some((jt, jm))
    };
    let (mut i, mut t, mut m) = (0, 0, 0);
    loop {
        // Tokens both sides kept, at most one of them edited.
        let mut stable = i;
        while i < base.len() && settled(i) == Some((t, m)) {
            let (o, th, mi) = (&base[i..=i], &theirs[t..=t], &mine[m..=m]);
            if th != o || mi != o {
                if i > stable {
                    emit(Chunk::Same(&base[stable..i]));
                }
                emit(Chunk::Same(if mi == o { th } else { mi }));
                stable = i + 1;
            }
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
        // Up to the next token both sides kept, at most one of them edited.
        let (j, jt, jm) = (i..base.len())
            .find_map(|j| settled(j).map(|(jt, jm)| (j, jt, jm)))
            .unwrap_or((base.len(), theirs.len(), mine.len()));
        let (o, th, mi) = (&base[i..j], &theirs[t..jt], &mine[m..jm]);
        if mi == o || mi == th {
            emit(Chunk::Same(th));
        } else if th == o {
            emit(Chunk::Same(mi));
        } else {
            // Changes of the two sides that sit next to each other without
            // overlapping are each kept; only overlapping ones are merged finer.
            let theirs_hunks = hunks(to_theirs, base, theirs, (i, j), (t, jt));
            let mine_hunks = hunks(to_mine, base, mine, (i, j), (m, jm));
            let mut all: Vec<(Hunk, bool)> = theirs_hunks
                .iter()
                .map(|&h| (h, false))
                .chain(mine_hunks.iter().map(|&h| (h, true)))
                .collect();
            all.sort_by_key(|(h, _)| (h.base.0, h.base.1));
            // Clusters: hunks that overlap, or insert at one place.
            let mut clusters: Vec<(usize, usize, usize, usize)> = Vec::new();
            let mut k = 0;
            while k < all.len() {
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
                // A cluster both sides changed takes the lines either side
                // inserted right next to it (a line one side split in two).
                let both = |k: usize, end: usize| {
                    let sides = || all[k..end].iter().map(|(_, m)| *m);
                    sides().any(|m| m) && sides().any(|m| !m)
                };
                match clusters.last_mut() {
                    Some(last)
                        if last.3 == cs
                            && ((cs == ce && both(last.0, last.1))
                                || (last.2 == last.3 && both(k, end))) =>
                    {
                        (last.1, last.3) = (end, ce);
                    }
                    _ => clusters.push((k, end, cs, ce)),
                }
                k = end;
            }
            for (k, end, cs, ce) in clusters {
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

/// One side's changes within base `range`, which that side holds as `side`
/// (`sides`): what lies between two paired tokens, and each paired token it
/// edited, on its own.
fn hunks<T: Eq>(
    to: &[Option<usize>],
    base: &[T],
    sides: &[T],
    range: (usize, usize),
    side: (usize, usize),
) -> Vec<Hunk> {
    let mut out = Vec::new();
    let (mut pb, mut ps) = (range.0, side.0);
    let paired = (range.0..range.1)
        .filter_map(|k| Some((k, to[k]?)))
        .map(Some)
        .chain([None]);
    for pair in paired {
        let (k, ks) = pair.unwrap_or((range.1, side.1));
        if pb < k || ps < ks {
            out.push(Hunk {
                base: (pb, k),
                side: (ps, ks),
            });
        }
        if pair.is_some() && sides[ks] != base[k] {
            out.push(Hunk {
                base: (k, k + 1),
                side: (ks, ks + 1),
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
        let (pairs, reached) = myers(&xa, &xb, MOST_EDITS);
        if reached == (xa.len(), xb.len()) {
            for (x, y) in pairs {
                to[ra[x]] = Some(rb[y]);
            }
            continue;
        }
        // Too far apart to align in time: keep the tokens found once on each
        // side, in order, and align what lies between them the same way.
        let anchors = unique_in_both(&xa, &xb);
        if anchors.is_empty() {
            // No token is found once (a long list of the same lines): align
            // a stretch at a time, so no stretch is left unaligned.
            for (x, y) in by_stretches(&xa, &xb) {
                to[ra[x]] = Some(rb[y]);
            }
            continue;
        }
        let (mut pa, mut pb) = (a0, b0);
        for (x, y) in anchors {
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

/// The edits one stretch of `by_stretches` may hold.
const STRETCH_EDITS: usize = 256;

/// The pairs of equal tokens of an alignment of `a` and `b` made a stretch at
/// a time: a shortest edit script of at most `STRETCH_EDITS` edits from where
/// the last one stopped, up to the furthest it reaches (as diff's heuristic
/// for large files does). Time grows with the length, not its square.
fn by_stretches<T: Eq>(a: &[T], b: &[T]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let (mut x0, mut y0) = (0, 0);
    while x0 < a.len() && y0 < b.len() {
        let (pairs, (x, y)) = myers(&a[x0..], &b[y0..], STRETCH_EDITS);
        out.extend(pairs.into_iter().map(|(x, y)| (x0 + x, y0 + y)));
        // A stretch always moves on; skip a token should it not.
        let (x, y) = if (x, y) == (0, 0) { (1, 0) } else { (x, y) };
        (x0, y0) = (x0 + x, y0 + y);
    }
    out
}

/// The pairs of equal tokens on a shortest edit script from `a` to `b`
/// (Myers, 1986), in order, and the point it reached: `(a.len(), b.len())`
/// unless that takes more than `most` edits, in which case the script stops
/// where `most` edits reach furthest into both.
fn myers<T: Eq>(a: &[T], b: &[T], most: usize) -> (Vec<(usize, usize)>, (usize, usize)) {
    let (n, m) = (a.len() as isize, b.len() as isize);
    if n == 0 || m == 0 {
        return (Vec::new(), (a.len(), b.len()));
    }
    let most = (n + m).min(most as isize);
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
                found = Some((d, n, m));
                break 'outer;
            }
        }
    }
    // Not reached in `most` edits: the furthest point inside both.
    let (edits, mut x, mut y) = found.unwrap_or_else(|| {
        (-most..=most)
            .step_by(2)
            .map(|k| (v[at(k)], v[at(k)] - k))
            .filter(|&(x, y)| x <= n && (0..=m).contains(&y))
            .max_by_key(|&(x, y)| x + y)
            .map_or((0, 0, 0), |(x, y)| (most, x, y))
    });
    let reached = (x as usize, y as usize);
    let mut pairs = Vec::new();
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
    (pairs, reached)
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

        /// A few lines over and over, as a long checklist is: no line is
        /// found only once.
        pub fn repeated(rng: &mut StdRng, lines: usize) -> Vec<Line> {
            const ITEMS: &[&str] = &[
                "- [ ] task\n",
                "- [ ] buy milk\n",
                "- [ ] call mum\n",
                "- [ ] read\n",
                "\n",
            ];
            let kinds = rng.gen_range(1..=ITEMS.len());
            let cycle = rng.gen_bool(0.5);
            (0..lines)
                .map(|i| {
                    let k = if cycle {
                        i % kinds
                    } else {
                        rng.gen_range(0..kinds)
                    };
                    (Some(i), ITEMS[k].to_string())
                })
                .collect()
        }

        /// Tick every box, as a find and replace of `[ ]` by `[x]` across the
        /// whole Note does.
        pub fn tick_all(doc: &[Line], changed: &mut HashSet<usize>) -> Vec<Line> {
            doc.iter()
                .map(|(id, line)| {
                    let new = line.replace("[ ]", "[x]");
                    if new != *line {
                        id.map(|i| changed.insert(i));
                    }
                    (*id, new)
                })
                .collect()
        }

        /// Whether each line of `doc` is on the longest run, in base order, of
        /// the base lines it holds; with `by_text`, of those whose text it
        /// kept, as a line diff from `base` keeps them.
        pub fn kept(doc: &[Line], base: &[Line], by_text: bool) -> Vec<bool> {
            let ids: Vec<(usize, usize)> = doc
                .iter()
                .enumerate()
                .filter_map(|(k, (id, line))| {
                    let id = (*id)?;
                    (!by_text || base[id].1 == *line).then_some((k, id))
                })
                .collect();
            let mut tails: Vec<usize> = Vec::new();
            let mut prev = vec![usize::MAX; ids.len()];
            for i in 0..ids.len() {
                let at = tails.partition_point(|&j| ids[j].1 < ids[i].1);
                if at > 0 {
                    prev[i] = tails[at - 1];
                }
                if at == tails.len() {
                    tails.push(i);
                } else {
                    tails[at] = i;
                }
            }
            let mut out = vec![false; doc.len()];
            let mut i = tails.last().copied().unwrap_or(usize::MAX);
            while i != usize::MAX {
                out[ids[i].0] = true;
                i = prev[i];
            }
            out
        }

        /// The lines `doc` adds to `base`: each line it moved, plus the new
        /// lines it wrote or, if more, the lines a line diff adds (in each
        /// region between two lines the diff keeps, those beyond the base
        /// lines replaced; an edited line is not an addition). A diff sees a
        /// moved line that was also edited, or whose neighbours were, as
        /// lines deleted and others added.
        pub fn additions(doc: &[Line], base: &[Line]) -> usize {
            let moved = kept(doc, base, false)
                .iter()
                .zip(doc)
                .filter(|(k, (id, _))| !**k && id.is_some())
                .count();
            let new = doc.iter().filter(|(id, _)| id.is_none()).count();
            let kept = kept(doc, base, true);
            let anchors = doc
                .iter()
                .zip(&kept)
                .enumerate()
                .filter(|(_, (_, k))| **k)
                .map(|(at, ((id, _), _))| (at, id.unwrap()))
                .chain([(doc.len(), base.len())]);
            let (mut ps, mut pb) = (0, 0);
            let mut by_diff = 0;
            for (s, b) in anchors {
                by_diff += (s - ps).saturating_sub(b - pb);
                (ps, pb) = (s + 1, b + 1);
            }
            moved + new.max(by_diff)
        }

        pub fn text(doc: &[Line]) -> String {
            doc.iter().map(|(_, l)| l.as_str()).collect()
        }
    }

    /// The property behind "no text appears twice" (spec #297): the merge
    /// holds no more lines than the base, the lines each side adds, and one
    /// more per line both sides changed (two versions with no word in common
    /// are both kept, each on its line); and every line of the base that
    /// neither side changed is in it once (a text found on several base
    /// lines, or added by a side, may be there that many times, no more).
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
        let out_lines: Vec<&str> = out.split_inclusive('\n').collect();
        let added = |side: &[gen::Line]| -> Vec<String> {
            let kept = gen::kept(side, base, true);
            side.iter()
                .zip(kept)
                .filter(|(_, k)| !k)
                .map(|((_, l), _)| l.clone())
                .collect()
        };
        let (by_theirs_added, by_mine_added) = (added(theirs), added(mine));
        let (by_theirs, by_mine) = changed;
        let most = base.len()
            + gen::additions(theirs, base)
            + gen::additions(mine, base)
            + by_theirs.intersection(by_mine).count();
        assert!(
            out_lines.len() <= most,
            "seed {seed}: {} lines merged, at most {most} expected",
            out_lines.len()
        );
        let unchanged = |id: &Option<usize>| {
            let id = id.unwrap();
            !by_theirs.contains(&id) && !by_mine.contains(&id)
        };
        let mut seen = HashSet::new();
        for (id, line) in base {
            if !unchanged(id) || !seen.insert(line) {
                continue;
            }
            let n = out_lines.iter().filter(|l| **l == line).count();
            let least = base
                .iter()
                .filter(|(i, l)| l == line && unchanged(i))
                .count();
            let most = base.iter().filter(|(_, l)| l == line).count()
                + by_theirs_added.iter().filter(|l| *l == line).count()
                + by_mine_added.iter().filter(|l| *l == line).count();
            assert!(
                least <= n && n <= most,
                "seed {seed}: unchanged {line:?} merged {n} times, {least}..={most} expected"
            );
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

    /// A Note of a few lines repeated (a long checklist): one side ticks
    /// every box, the other types here and there. No line is found once, so
    /// nothing anchors the alignment but the lines themselves.
    #[test]
    fn merging_a_note_of_repeated_lines_never_duplicates_text() {
        use rand::{Rng, SeedableRng};
        for seed in 0..120u64 {
            let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
            let lines = if seed % 3 == 2 {
                rng.gen_range(2_000..4_000)
            } else {
                rng.gen_range(0..60)
            };
            let base = gen::repeated(&mut rng, lines);
            let (mut by_replacer, mut by_typist) = (HashSet::new(), HashSet::new());
            let n = rng.gen_range(0..4);
            let replaced = gen::edit(&mut rng, &base, n, "r", &mut by_replacer);
            let replaced = gen::tick_all(&replaced, &mut by_replacer);
            let n = rng.gen_range(1..40);
            let typed = gen::edit(&mut rng, &base, n, "t", &mut by_typist);
            if rng.gen_bool(0.5) {
                check(seed, &base, &replaced, &typed, (&by_replacer, &by_typist));
            } else {
                check(seed, &base, &typed, &replaced, (&by_typist, &by_replacer));
            }
        }
    }

    /// The review's case: every box of a long checklist ticked on one side,
    /// one word typed on the other.
    #[test]
    fn ticking_every_box_of_a_long_checklist_and_typing_a_word_merge_once() {
        for items in [&["task"][..], &["buy milk", "call mum", "read"]] {
            let note = |tick: &str, typed_at: usize| {
                (0..3_000)
                    .map(|i| {
                        let typed = if i == typed_at { " today" } else { "" };
                        format!("- [{tick}] {}{typed}\n", items[i % items.len()])
                    })
                    .collect::<String>()
            };
            let base = note(" ", usize::MAX);
            let start = std::time::Instant::now();
            assert_eq!(
                merge3(&base, &note("x", usize::MAX), &note(" ", 1_500)),
                note("x", 1_500)
            );
            assert_eq!(
                merge3(&base, &note(" ", 1_500), &note("x", usize::MAX)),
                note("x", 1_500)
            );
            assert!(start.elapsed().as_secs_f64() < 2.0, "{:?}", start.elapsed());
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
    fn a_line_split_on_one_side_and_edited_on_the_other_merges_word_by_word() {
        assert_eq!(
            merge3("x\na b c d\ny\n", "x\na b c D\ny\n", "x\na b\nc d\ny\n"),
            "x\na b\nc D\ny\n"
        );
    }

    /// Lines replaced by others with nothing in common are kept whole, not
    /// matched on their spaces with the other side's edit spliced in.
    #[test]
    fn lines_rewritten_on_one_side_and_edited_on_the_other_are_both_kept_whole() {
        assert_eq!(
            merge3(
                "x\n- [ ] call mum\ny\n",
                "x\n- [x] call mum\ny\n",
                "x\nnew one\nnew two\ny\n"
            ),
            "x\nnew one\nnew two\n- [x] call mum\ny\n"
        );
    }

    #[test]
    fn empty_texts_merge() {
        assert_eq!(merge3("", "", ""), "");
        assert_eq!(merge3("", "them", "me"), "methem");
        assert_eq!(merge3("x", "", "x"), "");
    }
}
