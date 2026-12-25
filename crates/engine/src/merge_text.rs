//! Three-way merge of a document's text (spec #297): a save made from a text
//! older than the file. The editor started from `base`; the file has since
//! become `theirs` (an arriving edit was merged into it); the save is `mine`.
//! The result holds both: what changed in the file and what was typed.
//!
//! A diff3: the regions where the file and the save differ from `base` are
//! found line by line, then, where both changed the same lines, character by
//! character. A change made the same way on both sides is kept once (a save
//! that already holds the arriving edit adds nothing twice). Two different
//! changes to the same characters are both kept, the save's first: no word
//! from either side is lost, and the user's text is never rewritten.

/// `mine` and `theirs`, both made from `base`, merged into one text.
pub fn merge3(base: &str, theirs: &str, mine: &str) -> String {
    let lines = |s: &str| {
        s.split_inclusive('\n')
            .map(str::to_string)
            .collect::<Vec<_>>()
    };
    let (base, theirs, mine) = (lines(base), lines(theirs), lines(mine));
    let mut out = String::new();
    diff3(&base, &theirs, &mine, |chunk| match chunk {
        Chunk::Same(lines) => lines.iter().for_each(|l| out.push_str(l)),
        Chunk::Both { base, theirs, mine } => {
            // Both changed these lines: merge them character by character.
            let chars = |l: &[String]| l.concat().chars().collect::<Vec<_>>();
            let (base, theirs, mine) = (chars(base), chars(theirs), chars(mine));
            diff3(&base, &theirs, &mine, |chunk| match chunk {
                Chunk::Same(c) => out.extend(c),
                Chunk::Both { theirs, mine, .. } => keep_both(&mut out, mine, theirs),
            });
        }
    });
    out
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
fn diff3<'a, T: Eq>(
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
            emit(Chunk::Both {
                base: o,
                theirs: th,
                mine: mi,
            });
        }
        (i, t, m) = (j, jt, jm);
    }
}

/// For each token of `a`, the token of `b` it is kept as, if any.
pub(crate) fn matched<T: Eq>(a: &[T], b: &[T]) -> Vec<Option<usize>> {
    let mut to = vec![None; a.len()];
    let start = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let end = a[start..]
        .iter()
        .rev()
        .zip(b[start..].iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    for (k, slot) in to.iter_mut().enumerate().take(start) {
        *slot = Some(k);
    }
    for k in 0..end {
        to[a.len() - 1 - k] = Some(b.len() - 1 - k);
    }
    let (ma, mb) = (&a[start..a.len() - end], &b[start..b.len() - end]);
    for (x, y) in myers(ma, mb) {
        to[start + x] = Some(start + y);
    }
    to
}

/// Past this many edits two texts are taken as wholly different: the merge
/// then keeps both, rather than spend time and memory on the alignment.
const MOST_EDITS: usize = 2000;

/// The pairs of equal tokens on a shortest edit script from `a` to `b`
/// (Myers, 1986), in order.
fn myers<T: Eq>(a: &[T], b: &[T]) -> Vec<(usize, usize)> {
    let (n, m) = (a.len() as isize, b.len() as isize);
    if n == 0 || m == 0 {
        return Vec::new();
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
    let Some(edits) = found else {
        return Vec::new();
    };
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
    pairs
}

#[cfg(test)]
mod tests {
    use super::merge3;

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

    #[test]
    fn empty_texts_merge() {
        assert_eq!(merge3("", "", ""), "");
        assert_eq!(merge3("", "them", "me"), "methem");
        assert_eq!(merge3("x", "", "x"), "");
    }
}
