//! Dates in the Bible's chronology (ADR 0005): written as a reader would say
//! them ("c. 1513 BCE", "14 Nisan 33 CE", "52 CE", "1513 av. n. è.") and
//! parsed into an astronomical year plus precision. The text is never
//! rewritten; a value that does not parse simply is not a Date.
//!
//! Astronomical years: 1 CE = 1, 1 BCE = 0, 2 BCE = -1. An era marker is
//! required, so bare numbers never become Dates.
//!
//! A Date may be a range of years or a century ("180–100 BCE", "3rd century
//! BCE", ADR 0036): one moment somewhere in those years, carried as one Date
//! with a first and a last year, never as a start and an end.

use crate::scripture::Lang;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Precision {
    Year,
    Month,
    Day,
}

/// How sure a Date is (ADR 0025): exact ("1513 BCE"), approximate, an
/// estimate written with "c." ("c. 1513 BCE"), or a guess, a year nobody
/// knows but a Span needs, written with "?" ("2000? BCE"). It never moves a
/// Date: Periods, Lane order and the Map use the written year whatever it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Certainty {
    #[default]
    Exact,
    Approximate,
    Guess,
}

impl Certainty {
    /// The index's spelling, as serde writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            Certainty::Exact => "exact",
            Certainty::Approximate => "approximate",
            Certainty::Guess => "guess",
        }
    }

    /// The certainty the index spelled `s`; exact for anything else.
    pub fn from_str_or_exact(s: &str) -> Certainty {
        match s {
            "approximate" => Certainty::Approximate,
            "guess" => Certainty::Guess,
            _ => Certainty::Exact,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BibleDate {
    /// Astronomical year: 1 BCE is 0, 2 BCE is -1.
    pub year: i32,
    /// 1–12 in the civil calendar; Hebrew months map to their usual civil month.
    pub month: Option<u8>,
    pub day: Option<u8>,
    pub certainty: Certainty,
    /// The last year of a range or a century, astronomical; `None` for a
    /// single Date. `year` is then the range's first year, where it sorts.
    #[serde(default)]
    pub last_year: Option<i32>,
}

impl BibleDate {
    pub fn precision(&self) -> Precision {
        match (self.month, self.day) {
            (Some(_), Some(_)) => Precision::Day,
            (Some(_), None) => Precision::Month,
            _ => Precision::Year,
        }
    }

    /// Position on a continuous year axis, for sorting and the Timeline. A
    /// range sorts from its first year, where its bar begins.
    pub fn sort_key(&self) -> f64 {
        let m = self.month.map(|m| (m as f64 - 1.0) / 12.0).unwrap_or(0.0);
        let d = self.day.map(|d| (d as f64 - 1.0) / 365.0).unwrap_or(0.0);
        self.year as f64 + m + d
    }

    /// The year as people say it: (1513, true) for 1513 BCE, (33, false) for 33 CE.
    pub fn era_year(&self) -> (i32, bool) {
        let EraYear { era_year, bce } = EraYear::of(self.year);
        (era_year, bce)
    }

    /// Parse a Date written in English or French. `None` when the text is not a Date.
    pub fn parse(text: &str) -> Option<BibleDate> {
        Self::parse_parts(text).ok().map(|p| p.date)
    }

    /// Read a Date for display: its parts, or why the text is not a Date.
    ///
    /// The live preview under a Date field shows this, formatted in the app
    /// language from the parts, never from the user's text, which stays as
    /// typed (ADR 0005).
    pub fn read(text: &str) -> Result<DateReading, DateError> {
        let Parsed {
            date,
            hebrew_month,
            reckoning,
        } = Self::parse_parts(text)?;
        let (era_year, bce) = date.era_year();
        Ok(DateReading {
            era_year,
            bce,
            last: date.last_year.map(EraYear::of),
            reckoning,
            month: date.month,
            hebrew_month,
            day: date.day,
            certainty: date.certainty,
            precision: date.precision(),
        })
    }

    /// The Date and what the text said about it beyond the Date itself, or the
    /// most helpful reason it is not one.
    ///
    /// A single Date is tried first, so every text read before a range could
    /// be still reads the same: "Nisan 14-33 CE" is one day, not a range, and
    /// "Nisan 14-33 CE?" is that day with its "?" in the wrong place.
    fn parse_parts(text: &str) -> Result<Parsed, DateError> {
        let text = without_notes(text);
        match parse_single(&text) {
            Ok(parsed) => Ok(parsed),
            Err(Single {
                error,
                guess_misplaced: true,
            }) => Err(error),
            Err(Single { error, .. }) => parse_range(&text).unwrap_or(Err(error)),
        }
    }
}

/// Why a text is not one Date.
struct Single {
    error: DateError,
    /// The text is one Date but for a "?" after its era, so it is no range
    /// either.
    guess_misplaced: bool,
}

impl From<DateError> for Single {
    fn from(error: DateError) -> Single {
        Single {
            error,
            guess_misplaced: false,
        }
    }
}

/// One Date, or one century, with no range separator of its own.
fn parse_single(text: &str) -> Result<Parsed, Single> {
    let cleaned = clean(text);
    let as_typed = join_adar(cleaned.split_whitespace().collect());
    let mut tokens = as_typed.clone();
    let trailing_guess = take_guess_after_era(&mut tokens);
    match era_suffix(&tokens) {
        Some((bce, reckoning, n)) => {
            let before = &tokens[..tokens.len() - n];
            if let Some(side) = century(before, bce, false) {
                let side = Side {
                    guess: side.guess || trailing_guess,
                    ..side
                };
                return Ok(Parsed::range(side, side, reckoning));
            }
            // A single Date's "?" sits on its year, as it always has: after
            // the era it is only for a century or a range.
            let single = read_tokens(before, bce);
            if trailing_guess {
                return Err(Single {
                    error: no_era(&as_typed),
                    guess_misplaced: single.is_ok(),
                });
            }
            let (date, hebrew_month) = single?;
            Ok(Parsed {
                date,
                hebrew_month,
                reckoning,
            })
        }
        None => Err(no_era(&tokens).into()),
    }
}

/// A range: two years or centuries joined by a dash, "to" or "à", the last
/// with its era, the first with its own or the last's. `None` when the text
/// is no range at all, so the single Date's reason stands.
fn parse_range(text: &str) -> Option<Result<Parsed, DateError>> {
    use std::sync::LazyLock;
    static SEPARATOR: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"(?i)\s*[-–—]\s*|\s+(?:to|à)\s+").unwrap());
    // Each candidate reads the whole text again: past the length of any
    // range people write, there is none to find.
    if collapsed_chars(text) > MAX_RANGE_CHARS {
        return None;
    }
    let mut of_days = false;
    // Each dash is a candidate: the one in "J.-C." makes no range, the one
    // between the years does. Only the first few are tried: a range people
    // write has at most one dash inside "J.-C." on each side and the one
    // joining them.
    for sep in SEPARATOR.find_iter(text).take(MAX_SEPARATORS) {
        let (left, right) = (&text[..sep.start()], &text[sep.end()..]);
        match range_of(left, right) {
            Ok(parsed) => return Some(parsed),
            Err(Refusal::OfDays) => of_days = true,
            Err(Refusal::NotARange) => {}
        }
    }
    of_days.then_some(Err(DateError::RangeOfDays))
}

/// How many separators a range's text is tried at, from its start.
const MAX_SEPARATORS: usize = 8;

/// The longest text read as a range, notes removed and runs of spaces
/// counted as one: well above the longest spelling people write, "environ
/// IIIe siècle avant notre ère – environ IIe siècle avant notre ère" (72).
const MAX_RANGE_CHARS: usize = 256;

/// The length of `text` with each run of whitespace counted as one space.
fn collapsed_chars(text: &str) -> usize {
    text.split_whitespace().map(|w| w.chars().count() + 1).sum()
}

/// Why two halves of a text make no range.
enum Refusal {
    /// One half names a month: a range is of years or centuries.
    OfDays,
    NotARange,
}

/// The range `left` to `right`, or backwards; why not, when it is neither.
fn range_of(left: &str, right: &str) -> Result<Result<Parsed, DateError>, Refusal> {
    let (left, right) = (clean(left), clean(right));
    let mut left: Vec<&str> = join_adar(left.split_whitespace().collect());
    let mut right: Vec<&str> = join_adar(right.split_whitespace().collect());
    let right_guess = take_guess_after_era(&mut right);
    let left_guess = take_guess_after_era(&mut left);
    let left_era = era_suffix(&left);
    if let Some((_, _, n)) = left_era {
        left.truncate(left.len() - n);
    }
    // No era at the end, no range: "Nisan 14-33" lacks its era, whatever
    // else it lacks.
    let (bce, reckoning, n) = era_suffix(&right).ok_or(Refusal::NotARange)?;
    right.truncate(right.len() - n);
    // After the eras: the "av" of "av. n. è." is no month (Av is).
    if [&left, &right]
        .iter()
        .any(|half| half.iter().any(|t| month_of(t).is_some()))
    {
        return Err(Refusal::OfDays);
    }
    let last = side(&right, bce, false).ok_or(Refusal::NotARange)?;
    let last = Side {
        guess: last.guess || right_guess,
        ..last
    };
    let left_bce = left_era.map_or(bce, |(left_bce, _, _)| left_bce);
    let first = side(&left, left_bce, last.century).ok_or(Refusal::NotARange)?;
    let first = Side {
        guess: first.guess || left_guess,
        ..first
    };
    if first.first > last.last {
        return Ok(Err(DateError::BackwardsRange));
    }
    Ok(Ok(Parsed::range(first, last, reckoning)))
}

/// One half of a range, or a century alone: the years it covers and what
/// was said of its certainty.
#[derive(Clone, Copy)]
struct Side {
    first: i32,
    last: i32,
    guess: bool,
    approx: bool,
    century: bool,
}

/// A year or a century before its era: "c. 180", "100?", "3rd century".
/// `bare_ordinal` lets "3rd" stand for a century, as in "3rd–2nd century BCE".
fn side(tokens: &[&str], bce: bool, bare_ordinal: bool) -> Option<Side> {
    if let Some(c) = century(tokens, bce, bare_ordinal) {
        return Some(c);
    }
    let (date, _) = read_tokens(tokens, bce).ok()?;
    if date.month.is_some() {
        return None;
    }
    Some(Side {
        first: date.year,
        last: date.year,
        guess: date.certainty == Certainty::Guess,
        approx: date.certainty == Certainty::Approximate,
        century: false,
    })
}

/// A century: "3rd century", "IIIe siècle", "c. 4th century?"; 3rd century
/// BCE is 300 to 201 BCE, 4th century CE is 301 to 400 CE. `bare_ordinal`
/// reads "3rd" alone as one too.
fn century(tokens: &[&str], bce: bool, bare_ordinal: bool) -> Option<Side> {
    let mut tokens = tokens.to_vec();
    let mut guess = take_leading_guess(&mut tokens);
    let approx = take_approx(&mut tokens);
    guess |= take_leading_guess(&mut tokens);
    if tokens.last() == Some(&"?") {
        tokens.pop();
        guess = true;
    }
    if let Some(last) = tokens.last_mut() {
        if let Some(rest) = last.strip_suffix('?') {
            *last = rest;
            guess = true;
        }
    }
    let n = match tokens[..] {
        [ordinal, word] if CENTURY.contains(&word) => century_number(ordinal)?,
        [ordinal] if bare_ordinal => century_number(ordinal)?,
        _ => return None,
    };
    let (first, last) = if bce {
        (1 - n * 100, 1 - ((n - 1) * 100 + 1))
    } else {
        ((n - 1) * 100 + 1, n * 100)
    };
    Some(Side {
        first,
        last,
        guess,
        approx,
        century: true,
    })
}

const CENTURY: &[&str] = &[
    "century",
    "centuries",
    "siècle",
    "siècles",
    "siecle",
    "siecles",
];

/// The number in a century's ordinal: "3rd", "21st", "IIIe", "Ier", "3e".
fn century_number(ordinal: &str) -> Option<i32> {
    let n = ["st", "nd", "rd", "th", "er", "ème", "eme", "e"]
        .iter()
        .find_map(|suffix| ordinal.strip_suffix(suffix))
        .filter(|n| !n.is_empty())?;
    let n = n.parse::<i32>().ok().or_else(|| roman(n))?;
    (1..=100).contains(&n).then_some(n)
}

/// A Roman numeral up to L, lowercase, as French writes centuries.
fn roman(s: &str) -> Option<i32> {
    let value = |c| match c {
        'i' => Some(1),
        'v' => Some(5),
        'x' => Some(10),
        'l' => Some(50),
        _ => None,
    };
    let digits: Vec<i32> = s.chars().map(value).collect::<Option<_>>()?;
    let mut n = 0;
    for (i, d) in digits.iter().enumerate() {
        if digits.get(i + 1).is_some_and(|next| next > d) {
            n -= d;
        } else {
            n += d;
        }
    }
    Some(n)
}

/// Take a "?" after the era off `tokens`, alone or glued to its last word
/// ("3rd century BCE?"); whether there was one.
fn take_guess_after_era(tokens: &mut Vec<&str>) -> bool {
    match tokens.last().copied() {
        Some("?") if tokens.len() > 1 && era_suffix(&tokens[..tokens.len() - 1]).is_some() => {
            tokens.pop();
            true
        }
        Some(t) if t.len() > 1 && t.ends_with('?') => {
            let i = tokens.len() - 1;
            tokens[i] = &t[..t.len() - 1];
            if era_suffix(tokens).is_some() {
                true
            } else {
                tokens[i] = t;
                false
            }
        }
        _ => false,
    }
}

struct Parsed {
    date: BibleDate,
    /// The Hebrew month, when the text named one.
    hebrew_month: Option<HebrewMonth>,
    reckoning: Reckoning,
}

impl Parsed {
    /// The range from `first`'s first year to `last`'s last: a guess if
    /// either half is one, else approximate if either is (ADR 0025).
    fn range(first: Side, last: Side, reckoning: Reckoning) -> Parsed {
        let certainty = if first.guess || last.guess {
            Certainty::Guess
        } else if first.approx || last.approx {
            Certainty::Approximate
        } else {
            Certainty::Exact
        };
        Parsed {
            date: BibleDate {
                year: first.first,
                month: None,
                day: None,
                certainty,
                last_year: Some(last.last),
            },
            hebrew_month: None,
            reckoning,
        }
    }
}

/// "Adar I" and "Adar II" as one month token each. Only after "adar": a bare
/// numeral is not a month.
fn join_adar(tokens: Vec<&str>) -> Vec<&str> {
    let mut joined = Vec::with_capacity(tokens.len());
    let mut rest = tokens.into_iter().peekable();
    while let Some(t) = rest.next() {
        let leap = match (t, rest.peek().copied()) {
            ("adar", Some("i")) => Some("adar i"),
            ("adar", Some("ii")) => Some("adar ii"),
            _ => None,
        };
        match leap {
            Some(month) => {
                rest.next();
                joined.push(month);
            }
            None => joined.push(t),
        }
    }
    joined
}

/// The Date in what comes before the era marker: an optional "c.", an
/// optional day and month in either order, then the year, with an optional
/// "?" on it (or before the whole Date).
fn read_tokens(tokens: &[&str], bce: bool) -> Result<(BibleDate, Option<HebrewMonth>), DateError> {
    let mut tokens = tokens.to_vec();
    let mut guess = take_leading_guess(&mut tokens);
    let approx = take_approx(&mut tokens);
    guess |= take_leading_guess(&mut tokens);
    // A lone "?" after the year: "2000 ? av. n. è.".
    if tokens.last() == Some(&"?") {
        tokens.pop();
        guess = true;
    }
    // The year is the last token: digits only, a "?" glued to it aside.
    let year_tok = tokens.pop().ok_or(DateError::Unreadable)?;
    let year_tok = match year_tok.strip_suffix('?') {
        Some(rest) => {
            guess = true;
            rest
        }
        None => year_tok,
    };
    let n: i32 = year_tok
        .parse()
        .ok()
        .filter(|n| *n > 0 && *n < 100_000)
        .ok_or(DateError::Unreadable)?;
    let year = if bce { 1 - n } else { n };
    let ((month, name), day) = month_and_day(&tokens)?;
    // Both markers: the weaker claim wins (ADR 0025).
    let certainty = if guess {
        Certainty::Guess
    } else if approx {
        Certainty::Approximate
    } else {
        Certainty::Exact
    };
    let date = BibleDate {
        year,
        month,
        day,
        certainty,
        last_year: None,
    };
    Ok((date, name))
}

/// Take a leading "?" off `tokens`, alone or stuck to the next token
/// ("? 2000 BCE", "?2000 BCE"); whether there was one.
fn take_leading_guess(tokens: &mut Vec<&str>) -> bool {
    match tokens.first().copied() {
        Some("?") => {
            tokens.remove(0);
            true
        }
        Some(t) if t.len() > 1 && t.starts_with('?') => {
            tokens[0] = &t[1..];
            true
        }
        _ => false,
    }
}

/// Take a leading "c." (or "~", alone or stuck to the next token) off
/// `tokens`; whether there was one.
fn take_approx(tokens: &mut Vec<&str>) -> bool {
    match tokens.first().copied() {
        Some(t) if APPROX.contains(&t) => {
            tokens.remove(0);
            true
        }
        Some(t) if t.starts_with('~') => {
            let rest = &t[1..];
            if rest.is_empty() {
                tokens.remove(0);
            } else {
                tokens[0] = rest;
            }
            true
        }
        _ => false,
    }
}

/// The month (and the Hebrew month's name) and the day in what comes before
/// the year: nothing, a month, or a day and a month in either order.
fn month_and_day(tokens: &[&str]) -> Result<(Month, Option<u8>), DateError> {
    use DateError::{UnknownMonth, Unreadable};
    // A word where the month goes that names no month.
    let month = |m: &str| month_of(m).ok_or(if is_word(m) { UnknownMonth } else { Unreadable });
    let day = |d: &str| day_number(d).ok_or(Unreadable);
    match tokens {
        [] => Ok(((None, None), None)),
        [m] => Ok((month(m)?, None)),
        [a, b] => match month_of(a) {
            Some(m) => Ok((m, Some(day(b)?))),
            None => Ok((month(b)?, Some(day(a)?))),
        },
        words => Err(
            if words.iter().any(|w| is_word(w) && month_of(w).is_none()) {
                UnknownMonth
            } else {
                Unreadable
            },
        ),
    }
}

/// Why a text with no era marker at its end is not a Date.
fn no_era(tokens: &[&str]) -> DateError {
    if !tokens.iter().any(|t| t.chars().any(|c| c.is_ascii_digit())) {
        return DateError::Unreadable;
    }
    // An era that is there but not at the end ("see 33 CE talk") is a
    // different mistake from no era at all.
    if (1..tokens.len()).any(|i| era_suffix(&tokens[..=i]).is_some()) {
        return DateError::Unreadable;
    }
    // A misspelt month is the first thing to fix: adding an era would not
    // make "14 Nisn 33" a Date.
    match read_tokens(tokens, false) {
        Err(DateError::UnknownMonth) => DateError::UnknownMonth,
        _ => DateError::NoEra,
    }
}

/// A word that could stand where a month goes: letters only, and not "c.".
fn is_word(t: &str) -> bool {
    t.chars().all(char::is_alphabetic) && !APPROX.contains(&t)
}

/// A Date as the app read it, for the live preview under a Date field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DateReading {
    /// The year as people say it, with `bce` for its era: 1513 and true for 1513 BCE.
    pub era_year: i32,
    pub bce: bool,
    /// A range's last year; `None` for a single Date. `era_year` and `bce`
    /// are then its first year.
    pub last: Option<EraYear>,
    /// The Reckoning the text was written in, so the preview answers in it.
    pub reckoning: Reckoning,
    /// Civil month, 1–12.
    pub month: Option<u8>,
    /// The Hebrew month the text named, whatever spelling was typed; `None`
    /// for a civil month.
    pub hebrew_month: Option<HebrewMonth>,
    pub day: Option<u8>,
    pub certainty: Certainty,
    pub precision: Precision,
}

/// A year as people say it: 1513 and true for 1513 BCE.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct EraYear {
    pub era_year: i32,
    pub bce: bool,
}

impl EraYear {
    /// The astronomical `year` as people say it.
    fn of(year: i32) -> EraYear {
        if year <= 0 {
            EraYear {
                era_year: 1 - year,
                bce: true,
            }
        } else {
            EraYear {
                era_year: year,
                bce: false,
            }
        }
    }
}

/// The Reckoning a Date was written in: which pair of era markers it uses.
/// The preview echoes the user's own Reckoning in the app language: "1513 BC"
/// reads back as "1513 BC" (or "1513 av. J.-C."), not "1513 BCE".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reckoning {
    /// BCE/CE, av. n. è./de n. è.
    Common,
    /// BC/AD, av. J.-C./ap. J.-C.
    Christian,
}

/// A Date as the picker sets it: the year as people say it, its era, its
/// certainty, and optionally a civil month and a day. Later segments
/// join this as optional fields, so `write` keeps its shape as the picker grows.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct DatePick {
    /// The year as people say it; there is no year 0.
    pub era_year: std::num::NonZeroU32,
    pub bce: bool,
    #[serde(default)]
    pub certainty: Certainty,
    /// Civil month, 1–12.
    #[serde(default, deserialize_with = "civil_month_number")]
    pub month: Option<u8>,
    /// A Hebrew month instead of a civil one; it wins over `month`.
    #[serde(default)]
    pub hebrew_month: Option<HebrewMonth>,
    /// Day of the month, 1–31; written only with a month.
    #[serde(default, deserialize_with = "day_of_month")]
    pub day: Option<u8>,
}

fn civil_month_number<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u8>, D::Error> {
    in_range(d, 1..=12, "a month from 1 to 12")
}

fn day_of_month<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u8>, D::Error> {
    in_range(d, 1..=31, "a day from 1 to 31")
}

fn in_range<'de, D: serde::Deserializer<'de>>(
    d: D,
    range: std::ops::RangeInclusive<u8>,
    what: &'static str,
) -> Result<Option<u8>, D::Error> {
    let n = Option::<u8>::deserialize(d)?;
    match n {
        Some(n) if !range.contains(&n) => Err(serde::de::Error::invalid_value(
            serde::de::Unexpected::Unsigned(n.into()),
            &what,
        )),
        _ => Ok(n),
    }
}

impl DatePick {
    /// The Date part in the picker's own form for `lang`: what a pick writes
    /// into the field. `previous` is the field's text before the pick, whose
    /// Reckoning is kept; the Common Era when it has none.
    pub fn write(&self, lang: Lang, previous: &str) -> String {
        let reckoning = reckoning_of(previous).unwrap_or(Reckoning::Common);
        let mut parts = vec![self.words(lang, reckoning)];
        parts.extend(notes(previous).map(String::from));
        parts.join(" ")
    }

    /// The Date alone in the picker's form for `lang`, in `reckoning`: what
    /// the picker writes, and what the preview under a Date field shows.
    pub fn words(&self, lang: Lang, reckoning: Reckoning) -> String {
        let approx = match lang {
            Lang::En => "c.",
            Lang::Fr => "vers",
        };
        let era = reckoning.era(self.bce, lang);
        let mut parts: Vec<String> = Vec::new();
        if self.certainty == Certainty::Approximate {
            parts.push(approx.into());
        }
        let month = match (self.hebrew_month, self.month) {
            (Some(hebrew), _) => Some(hebrew.name(lang)),
            (None, Some(civil)) => Some(civil_month_name(lang, civil)),
            (None, None) => None,
        };
        if let Some(month) = month {
            if let Some(day) = self.day {
                parts.push(match (lang, day) {
                    (Lang::Fr, 1) => "1er".into(),
                    _ => day.to_string(),
                });
            }
            parts.push(month.into());
        }
        // A guess's "?" sits on the year, in place of "c.": glued in English,
        // after a space in French, as French typography puts it.
        parts.push(match (self.certainty, lang) {
            (Certainty::Guess, Lang::En) => format!("{}?", self.era_year),
            (Certainty::Guess, Lang::Fr) => format!("{} ?", self.era_year),
            _ => self.era_year.to_string(),
        });
        parts.push(era.into());
        parts.join(" ")
    }
}

impl DateReading {
    /// The Date in the picker's form for `lang`, in the Reckoning typed: what
    /// the preview shows. A range gives both years, its era once when they
    /// share it ("180–100 BCE", "100 BCE – 50 CE"), "c." before it and "?"
    /// on its last year, as a single Date has them.
    pub fn words(&self, lang: Lang) -> String {
        let Some(last) = self.last else {
            return DatePick::from(self).words(lang, self.reckoning);
        };
        let era = |bce| self.reckoning.era(bce, lang);
        let guess = match (self.certainty, lang) {
            (Certainty::Guess, Lang::En) => "?",
            (Certainty::Guess, Lang::Fr) => " ?",
            _ => "",
        };
        let approx = match (self.certainty, lang) {
            (Certainty::Approximate, Lang::En) => "c. ",
            (Certainty::Approximate, Lang::Fr) => "vers ",
            _ => "",
        };
        let years = if self.bce == last.bce {
            format!(
                "{}–{}{guess} {}",
                self.era_year,
                last.era_year,
                era(last.bce)
            )
        } else {
            format!(
                "{} {} – {}{guess} {}",
                self.era_year,
                era(self.bce),
                last.era_year,
                era(last.bce)
            )
        };
        format!("{approx}{years}")
    }
}

impl From<&DateReading> for DatePick {
    /// The pick that writes the Date `reading` read.
    fn from(reading: &DateReading) -> DatePick {
        DatePick {
            era_year: std::num::NonZeroU32::new(reading.era_year.unsigned_abs())
                .expect("the parser reads no year 0"),
            bce: reading.bce,
            certainty: reading.certainty,
            month: reading.month.filter(|_| reading.hebrew_month.is_none()),
            hebrew_month: reading.hebrew_month,
            day: reading.day,
        }
    }
}

/// A Hebrew month as the picker sets it; a leap year's two Adars are months
/// of their own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HebrewMonth {
    Nisan,
    Iyyar,
    Sivan,
    Tammuz,
    Ab,
    Elul,
    Tishri,
    Heshvan,
    Chislev,
    Tebeth,
    Shebat,
    Adar,
    #[serde(rename = "adar_i")]
    AdarI,
    #[serde(rename = "adar_ii")]
    AdarII,
}

/// A Hebrew month's words: its civil month, its names as the picker writes
/// them, and the other spellings the parser reads.
struct HebrewMonthWords {
    month: HebrewMonth,
    /// The civil month it usually begins in, as a Date reading it reports.
    civil: u8,
    en: &'static str,
    fr: &'static str,
    /// Other spellings, lowercase; the names above are read too.
    also: &'static [&'static str],
}

/// Every Hebrew month in the order of the sacred year, Adar I and II last:
/// the one place a Hebrew month is named, ordered and set in the civil year.
/// The picker lists them from here (`api::date_words`).
const HEBREW_MONTHS: [HebrewMonthWords; 14] = {
    use HebrewMonth::*;
    const fn m(
        month: HebrewMonth,
        civil: u8,
        en: &'static str,
        fr: &'static str,
        also: &'static [&'static str],
    ) -> HebrewMonthWords {
        HebrewMonthWords {
            month,
            civil,
            en,
            fr,
            also,
        }
    }
    [
        m(Nisan, 4, "Nisan", "Nissan", &["abib"]),
        m(Iyyar, 5, "Iyyar", "Iyar", &["ziv"]),
        m(Sivan, 6, "Sivan", "Sivan", &["siwan"]),
        m(Tammuz, 7, "Tammuz", "Tamouz", &["tammouz"]),
        m(Ab, 8, "Ab", "Av", &[]),
        m(Elul, 9, "Elul", "Eloul", &["éloul"]),
        m(
            Tishri,
            10,
            "Tishri",
            "Tichri",
            &["tishrei", "ethanim", "tisri"],
        ),
        m(
            Heshvan,
            11,
            "Heshvan",
            "Hechvan",
            &["cheshvan", "marheshvan", "bul"],
        ),
        m(Chislev, 12, "Chislev", "Kislev", &["kislew"]),
        m(Tebeth, 1, "Tebeth", "Tevet", &["tébeth"]),
        m(Shebat, 2, "Shebat", "Chevat", &["shevat", "schebat"]),
        // A leap year's two Adars read apart but sort as the same civil month.
        m(Adar, 3, "Adar", "Adar", &[]),
        m(AdarI, 3, "Adar I", "Adar I", &[]),
        m(AdarII, 3, "Adar II", "Adar II", &["veadar"]),
    ]
};

impl HebrewMonth {
    /// Every Hebrew month, in the order of the sacred year.
    pub const ALL: [HebrewMonth; 14] = {
        let mut all = [HebrewMonth::Nisan; 14];
        let mut i = 0;
        while i < all.len() {
            all[i] = HEBREW_MONTHS[i].month;
            i += 1;
        }
        all
    };

    fn words(self) -> &'static HebrewMonthWords {
        HEBREW_MONTHS
            .iter()
            .find(|w| w.month == self)
            .expect("every Hebrew month is in HEBREW_MONTHS")
    }

    /// The month's name in `lang`, as the picker writes it.
    pub fn name(self, lang: Lang) -> &'static str {
        let w = self.words();
        match lang {
            Lang::En => w.en,
            Lang::Fr => w.fr,
        }
    }

    /// The civil month it usually begins in, as a Date reading it reports.
    pub fn civil_month(self) -> u8 {
        self.words().civil
    }

    /// The Hebrew month `s` (lowercase) names, in any spelling the parser reads.
    fn read(s: &str) -> Option<HebrewMonth> {
        HEBREW_MONTHS
            .iter()
            .find(|w| w.en.to_lowercase() == s || w.fr.to_lowercase() == s || w.also.contains(&s))
            .map(|w| w.month)
    }
}

/// The civil month's name in `lang`, as the picker writes it. `month` is 1 to
/// 12, as `DatePick`'s deserializer checks; any other is a bug and panics.
pub fn civil_month_name(lang: Lang, month: u8) -> &'static str {
    const EN: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    const FR: [&str; 12] = [
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
    ];
    let names = match lang {
        Lang::En => &EN,
        Lang::Fr => &FR,
    };
    usize::from(month)
        .checked_sub(1)
        .and_then(|i| names.get(i))
        .expect("a civil month is 1 to 12")
}

/// The Reckoning `text` ends in, whether or not the rest of it is a Date.
fn reckoning_of(text: &str) -> Option<Reckoning> {
    let cleaned = clean(&without_notes(text));
    let tokens: Vec<&str> = cleaned.split_whitespace().collect();
    era_suffix(&tokens).map(|(_, reckoning, _)| reckoning)
}

/// The notes in brackets in `text`, in order.
fn notes(text: &str) -> impl Iterator<Item = &str> {
    NOTE.find_iter(text).map(|m| m.as_str())
}

/// Why a text is not a Date, so the preview can say how to fix it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DateError {
    /// No BCE/CE marker: a bare number is never a Date.
    NoEra,
    /// A word where a month goes that names no month.
    UnknownMonth,
    /// A range of days or months ("14-15 Nisan 33 CE"): a range is of years
    /// or centuries.
    RangeOfDays,
    /// A range whose first year comes after its last ("100–180 BCE").
    BackwardsRange,
    /// Anything else.
    Unreadable,
}

/// The text without its notes in brackets: "c. 1513 BCE (Ex 12-13)" is
/// "c. 1513 BCE" with a reference beside it.
fn without_notes(text: &str) -> std::borrow::Cow<'_, str> {
    NOTE.replace_all(text, " ")
}

/// A note in brackets beside a Date.
static NOTE: std::sync::LazyLock<regex::Regex> =
    std::sync::LazyLock::new(|| regex::Regex::new(r"\([^()]*\)").unwrap());

/// Lowercased, with the separators a Date may use turned to spaces.
fn clean(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| {
            if c == '.' || c == ',' || c == '-' || c == '–' || c == '/' {
                ' '
            } else {
                c
            }
        })
        .collect()
}

const APPROX: &[&str] = &[
    "c", "ca", "circa", "v", "vers", "env", "environ", "about", "abt", "approx",
];

/// An era's words: its Reckoning, whether it means BCE, its names as the
/// picker writes them, and the other spellings the parser reads.
struct EraWords {
    reckoning: Reckoning,
    bce: bool,
    en: &'static str,
    fr: &'static str,
    /// Other spellings as token sequences (lowercase, dots, commas and dashes
    /// already turned to spaces); the names above are read too.
    also: &'static [&'static [&'static str]],
}

/// Every era marker: the one place an era is named, written and read.
static ERA_WORDS: [EraWords; 4] = {
    use Reckoning::{Christian, Common};
    [
        EraWords {
            reckoning: Common,
            bce: true,
            en: "BCE",
            fr: "av. n. è.",
            also: &[
                &["b", "c", "e"],
                &["av", "n", "e"],
                &["avant", "notre", "ère"],
                &["avant", "notre", "ere"],
            ],
        },
        EraWords {
            reckoning: Common,
            bce: false,
            en: "CE",
            fr: "de n. è.",
            also: &[
                &["c", "e"],
                &["de", "n", "e"],
                &["de", "notre", "ère"],
                &["de", "notre", "ere"],
            ],
        },
        EraWords {
            reckoning: Christian,
            bce: true,
            en: "BC",
            fr: "av. J.-C.",
            also: &[
                &["b", "c"],
                &["av", "jc"],
                &["avant", "jésus", "christ"],
                &["avant", "jesus", "christ"],
            ],
        },
        EraWords {
            reckoning: Christian,
            bce: false,
            en: "AD",
            fr: "ap. J.-C.",
            also: &[
                &["a", "d"],
                &["apr", "j", "c"],
                &["ap", "jc"],
                &["apr", "jc"],
                &["après", "jésus", "christ"],
                &["apres", "jesus", "christ"],
            ],
        },
    ]
};

impl Reckoning {
    /// The era marker for `bce` in this Reckoning, as the picker writes it in `lang`.
    pub fn era(self, bce: bool, lang: Lang) -> &'static str {
        let w = ERA_WORDS
            .iter()
            .find(|w| w.reckoning == self && w.bce == bce)
            .expect("every era is in ERA_WORDS");
        match lang {
            Lang::En => w.en,
            Lang::Fr => w.fr,
        }
    }
}

/// Era phrases as token sequences, from `ERA_WORDS`: the written names as
/// `clean` splits them, then the other spellings, each beside its era.
static ERAS: std::sync::LazyLock<Vec<(Vec<String>, &'static EraWords)>> =
    std::sync::LazyLock::new(|| {
        ERA_WORDS
            .iter()
            .flat_map(|w| {
                let written = [w.en, w.fr].map(|name| {
                    clean(name)
                        .split_whitespace()
                        .map(String::from)
                        .collect::<Vec<_>>()
                });
                let also = w
                    .also
                    .iter()
                    .map(|phrase| phrase.iter().map(|t| String::from(*t)).collect::<Vec<_>>());
                written
                    .into_iter()
                    .chain(also)
                    .map(move |phrase| (phrase, w))
            })
            .collect()
    });

/// The era marker ending `tokens`, the longest that fits: whether it means
/// BCE, its Reckoning, and how many tokens it takes.
fn era_suffix(tokens: &[&str]) -> Option<(bool, Reckoning, usize)> {
    let mut best: Option<(bool, Reckoning, usize)> = None;
    for (phrase, era) in ERAS.iter() {
        let n = phrase.len();
        if tokens.len() > n
            && tokens[tokens.len() - n..] == phrase[..]
            && best.is_none_or(|(_, _, b)| n > b)
        {
            best = Some((era.bce, era.reckoning, n));
        }
    }
    best
}

fn day_number(s: &str) -> Option<u8> {
    let s = s
        .trim_end_matches(['e', 'r'])
        .trim_end_matches("st")
        .trim_end_matches("nd")
        .trim_end_matches("th");
    s.parse().ok().filter(|d| (1..=31).contains(d))
}

/// A civil month, 1–12, and the Hebrew month when the text named one.
type Month = (Option<u8>, Option<HebrewMonth>);

/// Civil month for an English, French or Hebrew month name (or
/// abbreviation), with the Hebrew month when it is one.
fn month_of(s: &str) -> Option<Month> {
    if let Some(hebrew) = HebrewMonth::read(s) {
        return Some((Some(hebrew.civil_month()), Some(hebrew)));
    }
    civil_month(s).map(|m| (Some(m), None))
}

fn civil_month(s: &str) -> Option<u8> {
    Some(match s {
        "january" | "jan" | "janvier" | "janv" => 1,
        "february" | "feb" | "février" | "fevrier" | "févr" | "fevr" => 2,
        "march" | "mar" | "mars" => 3,
        "april" | "apr" | "avril" | "avr" => 4,
        "may" | "mai" => 5,
        "june" | "jun" | "juin" => 6,
        "july" | "jul" | "juillet" | "juil" => 7,
        "august" | "aug" | "août" | "aout" => 8,
        "september" | "sep" | "sept" | "septembre" => 9,
        "october" | "oct" | "octobre" => 10,
        "november" | "nov" | "novembre" => 11,
        "december" | "dec" | "décembre" | "decembre" | "déc" => 12,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> Option<BibleDate> {
        BibleDate::parse(s)
    }

    #[test]
    fn years_with_eras() {
        assert_eq!(
            p("1513 BCE"),
            Some(BibleDate {
                year: -1512,
                month: None,
                day: None,
                certainty: Certainty::Exact,
                last_year: None,
            })
        );
        assert_eq!(p("33 CE").unwrap().year, 33);
        assert_eq!(p("1 BCE").unwrap().year, 0);
        assert_eq!(p("1 CE").unwrap().year, 1);
        assert_eq!(p("607 B.C.E.").unwrap().year, -606);
        assert_eq!(p("70 A.D.").unwrap().year, 70);
        assert_eq!(p("70 AD").unwrap().year, 70);
        assert_eq!(p("4026 BC").unwrap().year, -4025);
        assert_eq!(p("52 C.E.").unwrap().year, 52);
    }

    #[test]
    fn french_eras() {
        assert_eq!(p("1513 av. n. è.").unwrap().year, -1512);
        assert_eq!(p("1513 av. J.-C.").unwrap().year, -1512);
        assert_eq!(p("33 de n. è.").unwrap().year, 33);
        assert_eq!(p("33 ap. J.-C.").unwrap().year, 33);
        assert_eq!(p("33 apr. J.-C.").unwrap().year, 33);
        assert_eq!(p("607 avant notre ère").unwrap().year, -606);
    }

    fn certainty(s: &str) -> Certainty {
        p(s).unwrap_or_else(|| panic!("{s:?} is a Date")).certainty
    }

    #[test]
    fn approximate() {
        let d = p("c. 1513 BCE").unwrap();
        assert_eq!(d.certainty, Certainty::Approximate);
        assert_eq!(d.year, -1512);
        for s in [
            "ca. 1513 BCE",
            "circa 1513 BCE",
            "~1513 BCE",
            "~ 1513 BCE",
            "v. 1513 av. n. è.",
            "vers 1513 av. n. è.",
        ] {
            assert_eq!(certainty(s), Certainty::Approximate, "{s}");
        }
        assert_eq!(certainty("1513 BCE"), Certainty::Exact);
    }

    #[test]
    fn a_question_mark_on_the_year_is_a_guess() {
        let d = p("2000? BCE").unwrap();
        assert_eq!(d.certainty, Certainty::Guess);
        assert_eq!(d.year, -1999);
        for (s, year) in [
            ("2000? BCE", -1999),
            ("2000 ? BCE", -1999),
            ("? 2000 BCE", -1999),
            ("?2000 BCE", -1999),
            ("2000? av. n. è.", -1999),
            ("2000 ? av. n. è.", -1999),
            // French typography's narrow no-break space before "?".
            ("2000\u{202f}? av. n. è.", -1999),
            ("? 2000 av. J.-C.", -1999),
            ("33? CE", 33),
            ("33 ? de n. è.", 33),
        ] {
            let d = p(s).unwrap_or_else(|| panic!("{s:?} is a Date"));
            assert_eq!((d.year, d.certainty), (year, Certainty::Guess), "{s}");
        }
        // With a month and a day, the "?" still sits on the year.
        let d = p("14 Nisan 33? CE").unwrap();
        assert_eq!((d.year, d.month, d.day), (33, Some(4), Some(14)));
        assert_eq!(d.certainty, Certainty::Guess);
        assert_eq!(certainty("14 Nissan 33 ? de n. è."), Certainty::Guess);
        assert_eq!(certainty("? 14 Nisan 33 CE"), Certainty::Guess);
        // "c." and "?" together: the weaker claim wins.
        assert_eq!(certainty("c. 2000? BCE"), Certainty::Guess);
        assert_eq!(certainty("vers 2000 ? av. n. è."), Certainty::Guess);
        assert_eq!(certainty("c. ? 2000 BCE"), Certainty::Guess);
        // Without a "?", nothing changes.
        assert_eq!(certainty("c. 2000 BCE"), Certainty::Approximate);
        assert_eq!(certainty("2000 BCE"), Certainty::Exact);
    }

    #[test]
    fn a_question_mark_alone_is_not_a_date() {
        use DateError::*;
        assert_eq!(read("? BCE"), Err(Unreadable));
        assert_eq!(read("?"), Err(Unreadable));
        assert_eq!(read("c. ? BCE"), Err(Unreadable));
        assert_eq!(read("Nisan ? CE"), Err(Unreadable));
        assert_eq!(read("2000?"), Err(NoEra));
        // A guessed range is a range that is a guess (ADR 0036).
        for s in [
            "2000? – 1800? BCE",
            "2000?-1800 BCE",
            "? 2000 to 1800 BCE",
            "2000 ? à 1800 ? av. n. è.",
        ] {
            assert_eq!(range(s), (-1999, -1799, Certainty::Guess), "{s}");
        }
    }

    /// The first and last astronomical years and the certainty of a range.
    fn range(s: &str) -> (i32, i32, Certainty) {
        let d = p(s).unwrap_or_else(|| panic!("{s:?} is a Date"));
        let last = d.last_year.unwrap_or_else(|| panic!("{s:?} is a range"));
        (d.year, last, d.certainty)
    }

    #[test]
    fn a_range_of_years_is_one_date() {
        use Certainty::*;
        for (s, want) in [
            ("180–100 BCE", (-179, -99, Exact)),
            ("180-100 BCE", (-179, -99, Exact)),
            ("180—100 BCE", (-179, -99, Exact)),
            ("180 – 100 BCE", (-179, -99, Exact)),
            ("1513–1473 BCE", (-1512, -1472, Exact)),
            ("100 BCE – 50 CE", (-99, 50, Exact)),
            ("29 to 33 CE", (29, 33, Exact)),
            ("1513 BCE – 1473 BCE", (-1512, -1472, Exact)),
            ("1513 à 1473 av. n. è.", (-1512, -1472, Exact)),
            ("180–100 av. n. è.", (-179, -99, Exact)),
            ("100 av. J.-C. – 50 ap. J.-C.", (-99, 50, Exact)),
            ("1513 av. J.-C. – 1473 av. J.-C.", (-1512, -1472, Exact)),
            ("c. 850–800 BCE", (-849, -799, Approximate)),
            ("c. 180 – c. 100 BCE", (-179, -99, Approximate)),
            ("c. 1513 BCE – c. 1473 BCE", (-1512, -1472, Approximate)),
            ("vers 180 – vers 100 av. n. è.", (-179, -99, Approximate)),
            ("180–100? BCE", (-179, -99, Guess)),
            ("180–100 ? av. n. è.", (-179, -99, Guess)),
            ("c. 180–100? BCE", (-179, -99, Guess)),
            ("180–100 BCE (Dan 11)", (-179, -99, Exact)),
        ] {
            assert_eq!(range(s), want, "{s}");
        }
        let d = p("180–100 BCE").unwrap();
        assert_eq!(
            (d.month, d.day, d.precision()),
            (None, None, Precision::Year)
        );
    }

    #[test]
    fn a_century_is_a_range() {
        use Certainty::*;
        for (s, want) in [
            ("3rd century BCE", (-299, -200, Exact)),
            ("4th century CE", (301, 400, Exact)),
            ("1st century CE", (1, 100, Exact)),
            ("1st century BCE", (-99, 0, Exact)),
            ("21st century CE", (2001, 2100, Exact)),
            ("2nd century BC", (-199, -100, Exact)),
            ("c. 3rd century BCE", (-299, -200, Approximate)),
            ("3rd century BCE?", (-299, -200, Guess)),
            ("IIIe siècle av. n. è.", (-299, -200, Exact)),
            ("IVe siècle de n. è.", (301, 400, Exact)),
            ("Ier siècle de n. è.", (1, 100, Exact)),
            ("XIXe siècle ap. J.-C.", (1801, 1900, Exact)),
            ("3e siècle av. n. è.", (-299, -200, Exact)),
            ("vers IIIe siècle av. n. è.", (-299, -200, Approximate)),
            ("IIIe siècle av. n. è. ?", (-299, -200, Guess)),
            ("3rd–2nd century BCE", (-299, -100, Exact)),
            ("3rd century BCE – 1st century CE", (-299, 100, Exact)),
        ] {
            assert_eq!(range(s), want, "{s}");
        }
    }

    #[test]
    fn a_guess_after_the_era_is_only_for_centuries_and_ranges() {
        use DateError::*;
        // As before ranges: a single Date's "?" sits on its year.
        assert_eq!(read("1513 BCE?"), Err(NoEra));
        assert_eq!(read("1513 BCE ?"), Err(Unreadable));
        assert_eq!(read("1513 av. n. è. ?"), Err(Unreadable));
        assert_eq!(read("14 Nisan 33 CE?"), Err(NoEra));
        assert_eq!(read("Nisan 14-33 CE?"), Err(NoEra));
        assert_eq!(read("April 1–30 CE?"), Err(NoEra));
        assert_eq!(range("c. 180 – c. 100 BCE?"), (-179, -99, Certainty::Guess));
        assert_eq!(range("3rd century BCE?"), (-299, -200, Certainty::Guess));
    }

    #[test]
    fn a_day_with_a_dash_and_no_era_has_no_era() {
        use DateError::*;
        assert_eq!(read("Nisan 14-33"), Err(NoEra));
        assert_eq!(read("April 1–30"), Err(NoEra));
    }

    #[test]
    fn a_long_french_range_with_c_on_each_side_is_read() {
        use Certainty::*;
        for s in [
            "c. IIIe siècle avant Jésus-Christ à c. IIe siècle avant Jésus-Christ",
            "environ IIIe siècle avant notre ère – environ IIe siècle avant notre ère",
        ] {
            assert_eq!(range(s), (-299, -100, Approximate), "{s}");
        }
    }

    #[test]
    fn a_long_run_of_dashes_is_refused_quickly() {
        let text = format!("{} BCE", "-".repeat(100_000));
        let start = std::time::Instant::now();
        assert!(read(&text).is_err());
        assert!(
            start.elapsed() < std::time::Duration::from_secs(1),
            "took {:?}",
            start.elapsed()
        );
    }

    #[test]
    fn a_day_joined_to_its_year_by_a_dash_is_still_one_day() {
        for s in ["Nisan 14-33 CE", "April 1–30 CE", "Nisan 14 - 33 CE"] {
            let d = p(s).unwrap_or_else(|| panic!("{s:?} is a Date"));
            assert_eq!(d.last_year, None, "{s}");
            assert_eq!(d.precision(), Precision::Day, "{s}");
        }
        let d = p("April 1–30 CE").unwrap();
        assert_eq!((d.year, d.month, d.day), (30, Some(4), Some(1)));
    }

    #[test]
    fn a_range_of_days_or_months_is_refused() {
        use DateError::*;
        assert_eq!(read("14-15 Nisan 33 CE"), Err(RangeOfDays));
        assert_eq!(read("14–15 Nissan 33 de n. è."), Err(RangeOfDays));
        assert_eq!(read("Nisan–Iyyar 33 CE"), Err(RangeOfDays));
        assert_eq!(read("14 Nisan 33 CE – 15 Nisan 33 CE"), Err(RangeOfDays));
        assert_eq!(read("April 33 CE to May 33 CE"), Err(RangeOfDays));
    }

    #[test]
    fn a_range_written_backwards_is_refused() {
        use DateError::*;
        assert_eq!(read("100–180 BCE"), Err(BackwardsRange));
        assert_eq!(read("50 CE – 100 BCE"), Err(BackwardsRange));
        assert_eq!(read("33 to 29 CE"), Err(BackwardsRange));
        assert_eq!(read("2nd–3rd century BCE"), Err(BackwardsRange));
        assert_eq!(read("100 à 180 av. n. è."), Err(BackwardsRange));
    }

    #[test]
    fn reading_a_range_gives_its_last_year() {
        let r = read("180–100 BCE").unwrap();
        assert_eq!((r.era_year, r.bce), (180, true));
        assert_eq!(
            r.last,
            Some(EraYear {
                era_year: 100,
                bce: true
            })
        );
        assert_eq!(r.precision, Precision::Year);
        let r = read("100 BCE – 50 CE").unwrap();
        assert_eq!(
            r.last,
            Some(EraYear {
                era_year: 50,
                bce: false
            })
        );
        let r = read("3rd century BCE").unwrap();
        assert_eq!((r.era_year, r.bce), (300, true));
        assert_eq!(r.last.unwrap().era_year, 201);
        assert_eq!(
            read("IVe siècle de n. è.").unwrap().reckoning,
            Reckoning::Common
        );
        assert_eq!(read("1513 BCE").unwrap().last, None);
        let v = serde_json::to_value(read("29 to 33 CE").unwrap()).unwrap();
        assert_eq!(
            v["last"],
            serde_json::json!({ "era_year": 33, "bce": false })
        );
        let v = serde_json::to_value(read("33 CE").unwrap()).unwrap();
        assert_eq!(v["last"], serde_json::Value::Null);
    }

    #[test]
    fn a_range_sorts_from_its_first_year() {
        let range = p("180–100 BCE").unwrap();
        assert_eq!(range.sort_key(), p("180 BCE").unwrap().sort_key());
        assert!(range.sort_key() < p("150 BCE").unwrap().sort_key());
        let d = serde_json::to_value(range).unwrap();
        assert_eq!(d["last_year"], -99);
        let d = serde_json::to_value(p("33 CE").unwrap()).unwrap();
        assert_eq!(d["last_year"], serde_json::Value::Null);
    }

    #[test]
    fn certainty_serialises_lowercase() {
        let r = serde_json::to_value(read("2000? BCE").unwrap()).unwrap();
        assert_eq!(r["certainty"], "guess");
        assert!(r.get("approx").is_none());
        let d = serde_json::to_value(p("c. 2000 BCE").unwrap()).unwrap();
        assert_eq!(d["certainty"], "approximate");
        let d = serde_json::to_value(p("2000 BCE").unwrap()).unwrap();
        assert_eq!(d["certainty"], "exact");
    }

    #[test]
    fn months_and_days() {
        let d = p("14 Nisan 33 CE").unwrap();
        assert_eq!((d.year, d.month, d.day), (33, Some(4), Some(14)));
        assert_eq!(d.precision(), Precision::Day);
        let d = p("Nisan 14, 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(4), Some(14)));
        let d = p("Nisan 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(4), None));
        assert_eq!(d.precision(), Precision::Month);
        let d = p("October 29 CE").unwrap();
        assert_eq!(d.month, Some(10));
        let d = p("14 nisan 33 de n. è.").unwrap();
        assert_eq!(d.day, Some(14));
        let d = p("1er avril 33 de n. è.").unwrap();
        assert_eq!((d.day, d.month), (Some(1), Some(4)));
        assert_eq!(p("1513 BCE").unwrap().precision(), Precision::Year);
    }

    #[test]
    fn french_hebrew_month_spellings() {
        let r = read("14 Tichri 33 de n. è.").unwrap();
        assert_eq!(
            (r.day, r.month, r.hebrew_month),
            (Some(14), Some(10), Some(HebrewMonth::Tishri))
        );
        let r = read("Hechvan 33 de n. è.").unwrap();
        assert_eq!(
            (r.month, r.hebrew_month),
            (Some(11), Some(HebrewMonth::Heshvan))
        );
        let r = read("Chevat 33 de n. è.").unwrap();
        assert_eq!(
            (r.month, r.hebrew_month),
            (Some(2), Some(HebrewMonth::Shebat))
        );
        // Every French name the picker writes, and the spellings the preview
        // once showed, still read.
        for (text, month) in [
            ("Nissan 33 de n. è.", HebrewMonth::Nisan),
            ("Iyar 33 de n. è.", HebrewMonth::Iyyar),
            ("Tamouz 33 de n. è.", HebrewMonth::Tammuz),
            ("tammouz 33 de n. è.", HebrewMonth::Tammuz),
            ("Av 33 de n. è.", HebrewMonth::Ab),
            ("Eloul 33 de n. è.", HebrewMonth::Elul),
            ("éloul 33 de n. è.", HebrewMonth::Elul),
            ("Kislev 33 de n. è.", HebrewMonth::Chislev),
            ("Tevet 33 de n. è.", HebrewMonth::Tebeth),
            ("tébeth 33 de n. è.", HebrewMonth::Tebeth),
            ("tishri 33 de n. è.", HebrewMonth::Tishri),
            ("shebat 33 de n. è.", HebrewMonth::Shebat),
            ("heshvan 33 de n. è.", HebrewMonth::Heshvan),
        ] {
            assert_eq!(read(text).unwrap().hebrew_month, Some(month), "{text}");
        }
    }

    #[test]
    fn adar_i_and_adar_ii_are_months() {
        let d = p("Adar II 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(3), None));
        let d = p("14 Adar II 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(3), Some(14)));
        let d = p("Adar II 14, 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(3), Some(14)));
        let d = p("Adar I 33 CE").unwrap();
        assert_eq!((d.month, d.day), (Some(3), None));
        // Read apart, sorted alike.
        assert_eq!(
            read("14 Adar II 33 CE").unwrap().hebrew_month,
            Some(HebrewMonth::AdarII)
        );
        assert_eq!(
            read("14 Adar I 33 CE").unwrap().hebrew_month,
            Some(HebrewMonth::AdarI)
        );
        assert_eq!(
            read("Veadar 33 CE").unwrap().hebrew_month,
            Some(HebrewMonth::AdarII)
        );
        assert_eq!(
            read("14 Adar 33 CE").unwrap().hebrew_month,
            Some(HebrewMonth::Adar)
        );
        assert_eq!(read("14 Adar I 33 CE").unwrap().month, Some(3));
        assert_eq!(read("14 Adar II 33 CE").unwrap().month, Some(3));
        // A bare numeral is not a month.
        assert_eq!(p("II 33 CE"), None);
        assert_eq!(read("14 Adar II 33"), Err(DateError::NoEra));
    }

    #[test]
    fn not_dates() {
        assert_eq!(p("33"), None);
        assert_eq!(p("Selçuk, Türkiye"), None);
        assert_eq!(p("see 33 CE talk"), None);
        assert_eq!(p("BCE"), None);
        assert_eq!(p(""), None);
        assert_eq!(p("2026-08-02"), None);
        assert_eq!(p("Nisan 33"), None);
        assert_eq!(p("99 Nisan 33 CE"), None);
        assert_eq!(p("[[Ephesus]]"), None);
    }

    #[test]
    fn ordering_and_display() {
        let flood = p("2370 BCE").unwrap();
        let exodus = p("1513 BCE").unwrap();
        let passover = p("14 Nisan 33 CE").unwrap();
        let spring = p("Nisan 33 CE").unwrap();
        assert!(flood.sort_key() < exodus.sort_key());
        assert!(exodus.sort_key() < spring.sort_key());
        assert!(spring.sort_key() < passover.sort_key());
        assert_eq!(flood.era_year(), (2370, true));
        assert_eq!(passover.era_year(), (33, false));
        assert_eq!(p("1 BCE").unwrap().era_year(), (1, true));
    }

    fn read(s: &str) -> Result<DateReading, DateError> {
        BibleDate::read(s)
    }

    #[test]
    fn reading_one_value_per_precision() {
        let r = read("c. 1513 BCE").unwrap();
        assert_eq!(
            (r.era_year, r.bce, r.certainty, r.precision),
            (1513, true, Certainty::Approximate, Precision::Year)
        );
        assert_eq!((r.month, r.day, r.hebrew_month), (None, None, None));

        let r = read("Nisan 33 CE").unwrap();
        assert_eq!(
            (r.era_year, r.bce, r.month, r.day, r.precision),
            (33, false, Some(4), None, Precision::Month)
        );
        assert_eq!(r.hebrew_month, Some(HebrewMonth::Nisan));

        let r = read("14 Nisan 33 CE").unwrap();
        assert_eq!(
            (r.month, r.day, r.hebrew_month, r.precision),
            (Some(4), Some(14), Some(HebrewMonth::Nisan), Precision::Day)
        );
        // A civil month has no Hebrew name; Abib is Nisan by another name.
        assert_eq!(read("1er avril 33 de n. è.").unwrap().hebrew_month, None);
        assert_eq!(
            read("Abib 1513 BCE").unwrap().hebrew_month,
            Some(HebrewMonth::Nisan)
        );
    }

    #[test]
    fn reading_says_why_a_value_is_not_a_date() {
        use DateError::*;
        assert_eq!(read("1513"), Err(NoEra));
        assert_eq!(read("14 Nisan 33"), Err(NoEra));
        // A word in the month slot that names no month is the first thing to
        // fix, era or not.
        assert_eq!(read("14 Nisn 33"), Err(UnknownMonth));
        assert_eq!(read("Frimaire 33"), Err(UnknownMonth));
        assert_eq!(read("2026-08-02"), Err(NoEra));
        assert_eq!(read("14 Nisn 33 CE"), Err(UnknownMonth));
        assert_eq!(read("Frimaire 33 CE"), Err(UnknownMonth));
        // A range with no era lacks its era, like any Date.
        assert_eq!(read("1513–1473"), Err(NoEra));
        assert_eq!(read("3rd century"), Err(NoEra));
        assert_eq!(read(""), Err(Unreadable));
        assert_eq!(read("Selçuk, Türkiye"), Err(Unreadable));
        assert_eq!(read("see 33 CE talk"), Err(Unreadable));
        assert_eq!(read("99 Nisan 33 CE"), Err(Unreadable));
        assert_eq!(read("BCE"), Err(Unreadable));
    }

    #[test]
    fn reading_serialises_for_the_ui() {
        let ok = serde_json::to_value(read("14 Nisan 33 CE").unwrap()).unwrap();
        assert_eq!(ok["precision"], "day");
        assert_eq!(ok["hebrew_month"], "nisan");
        assert_eq!(ok["reckoning"], "common");
        assert!(ok.get("era").is_none());
        assert!(ok.get("year").is_none());
        assert_eq!(
            serde_json::to_value(DateError::RangeOfDays).unwrap(),
            "range_of_days"
        );
        assert_eq!(
            serde_json::to_value(DateError::BackwardsRange).unwrap(),
            "backwards_range"
        );
    }

    #[test]
    fn a_note_in_brackets_is_not_part_of_the_date() {
        // The dash in "12-13" is a Passage's, not a Span's: the Date before it
        // reads, so nothing claims the value holds two.
        let r = read("c. 1513 BCE (Ex 12-13)").unwrap();
        assert_eq!(
            (r.era_year, r.bce, r.certainty),
            (1513, true, Certainty::Approximate)
        );
        let r = read("2000? BCE (Job 42:16)").unwrap();
        assert_eq!((r.era_year, r.certainty), (2000, Certainty::Guess));
        assert_eq!(p("33 CE (traditional)").unwrap().year, 33);
        assert_eq!(p("(see Acts 2) 33 CE").unwrap().year, 33);
        assert_eq!(read("1513 (Ex 12-13)"), Err(DateError::NoEra));
    }

    #[test]
    fn reading_keeps_the_reckoning_typed() {
        use Reckoning::*;
        for (text, reckoning) in [
            ("1513 BCE", Common),
            ("33 C.E.", Common),
            ("1513 av. n. è.", Common),
            ("33 de notre ère", Common),
            ("1513 BC", Christian),
            ("70 A.D.", Christian),
            ("1513 av. J.-C.", Christian),
            ("33 apr. J.-C.", Christian),
            ("607 avant Jésus-Christ", Christian),
        ] {
            assert_eq!(read(text).unwrap().reckoning, reckoning, "{text}");
        }
    }

    #[test]
    #[should_panic(expected = "a civil month is 1 to 12")]
    fn civil_month_name_refuses_a_month_out_of_range() {
        civil_month_name(Lang::En, 13);
    }
}
