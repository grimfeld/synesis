//! Dates in the Bible's chronology (ADR 0005): written as a reader would say
//! them ("c. 1513 BCE", "14 Nisan 33 CE", "52 CE", "1513 av. n. è.") and
//! parsed into an astronomical year plus precision. The text is never
//! rewritten; a value that does not parse simply is not a Date.
//!
//! Astronomical years: 1 CE = 1, 1 BCE = 0, 2 BCE = -1. An era marker is
//! required, so bare numbers never become Dates.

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
}

impl BibleDate {
    pub fn precision(&self) -> Precision {
        match (self.month, self.day) {
            (Some(_), Some(_)) => Precision::Day,
            (Some(_), None) => Precision::Month,
            _ => Precision::Year,
        }
    }

    /// Position on a continuous year axis, for sorting and the Timeline.
    pub fn sort_key(&self) -> f64 {
        let m = self.month.map(|m| (m as f64 - 1.0) / 12.0).unwrap_or(0.0);
        let d = self.day.map(|d| (d as f64 - 1.0) / 365.0).unwrap_or(0.0);
        self.year as f64 + m + d
    }

    /// The year as people say it: (1513, true) for 1513 BCE, (33, false) for 33 CE.
    pub fn era_year(&self) -> (i32, bool) {
        if self.year <= 0 {
            (1 - self.year, true)
        } else {
            (self.year, false)
        }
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
    fn parse_parts(text: &str) -> Result<Parsed, DateError> {
        let text = without_notes(text);
        let cleaned = clean(&text);
        let tokens = join_adar(cleaned.split_whitespace().collect());
        let read = match era_suffix(&tokens) {
            Some((bce, reckoning, n)) => {
                read_tokens(&tokens[..tokens.len() - n], bce).map(|(date, hebrew_month)| Parsed {
                    date,
                    hebrew_month,
                    reckoning,
                })
            }
            None => Err(no_era(&tokens)),
        };
        // Whatever else is wrong, two years in one value is the thing to say:
        // the fix is two Properties, not a better spelling.
        read.map_err(|e| {
            if looks_like_span(&text) {
                DateError::SpanInOneValue
            } else {
                e
            }
        })
    }
}

struct Parsed {
    date: BibleDate,
    /// The Hebrew month, when the text named one.
    hebrew_month: Option<HebrewMonth>,
    reckoning: Reckoning,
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
    /// Two years in one value, joined by a dash or "to"/"à": a Span is two
    /// Dates, each in its own Property.
    SpanInOneValue,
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

/// Two numbers joined by a dash or by "to"/"à", as in "1513–1473 BCE". An ISO
/// calendar date ("2026-08-02") is three numbers, not a Span.
fn looks_like_span(text: &str) -> bool {
    use std::sync::LazyLock;
    static SPAN: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?i)\d[^\d]*?(?:[-–—]|\bto\b|\bà\b)[^\d]*?\d").unwrap()
    });
    static ISO: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"^\s*\d+-\d+-\d+\s*$").unwrap());
    SPAN.is_match(text) && !ISO.is_match(text)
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
        // A guessed Span is still two Dates in one value.
        assert_eq!(read("2000? – 1800? BCE"), Err(SpanInOneValue));
        assert_eq!(read("2000?-1800 BCE"), Err(SpanInOneValue));
        assert_eq!(read("? 2000 to 1800 BCE"), Err(SpanInOneValue));
        assert_eq!(read("2000 ? à 1800 ? av. n. è."), Err(SpanInOneValue));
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
        assert_eq!(read("1513–1473 BCE"), Err(SpanInOneValue));
        assert_eq!(read("1513-1473 BCE"), Err(SpanInOneValue));
        assert_eq!(read("c. 1513 BCE – c. 1473 BCE"), Err(SpanInOneValue));
        assert_eq!(read("29 to 33 CE"), Err(SpanInOneValue));
        assert_eq!(read("1513 à 1473 av. n. è."), Err(SpanInOneValue));
        assert_eq!(read("1513–1473"), Err(SpanInOneValue));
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
            serde_json::to_value(DateError::SpanInOneValue).unwrap(),
            "span_in_one_value"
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
