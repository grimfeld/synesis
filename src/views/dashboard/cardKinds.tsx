// The kinds of card a Dashboard offers (spec #615). Each kind says how it is
// named, whether a card of it is set up, how it shows what its choices name
// (`View`) and how those choices are made (`Setup`). Add card lists them in
// this order; a card whose kind is not here (written by a newer app) still
// shows its title and can be moved or removed, its choices kept untouched.
import type { ComponentType } from "react";
import { CalendarRange, FileText, List, MapPin, type LucideIcon } from "lucide-react";
import type { DashboardCard, DocSummary } from "@/lib/api";
import type { Dict } from "@/i18n/en";
import { DocumentCardHeading, DocumentCardSetup, DocumentCardView, documentCardName, pageOf } from "./DocumentCard";
import { ListCardSetup, ListCardView, listCardIsSetUp, listCardName } from "./ListCard";
import { MapCardSetup, MapCardView, mapCardIsSetUp } from "./MapCard";
import { TimelineCardSetup, TimelineCardView, timelineCardIsSetUp } from "./TimelineCard";

/** What a kind's `View` is given: a card that is set up. Read only. */
export interface CardViewProps {
  card: DashboardCard;
  /** The Dashboard is in Edit: a kind may offer choices made on what it shows (a Map card's view). */
  editing?: boolean;
  /** Save these as the card's choices (they replace the old ones), from what it shows, in Edit. */
  onChoices?: (choices: Record<string, unknown>) => void;
  /**
   * The card takes its content's height and the page scrolls through it: a
   * kind that `growsInColumn`, in the one-column layout. Else the card has
   * its rows' height.
   */
  grows: boolean;
}

/** What a kind's `Setup` is given, shown in the card's body in Edit. */
export interface CardSetupProps {
  card: DashboardCard;
  /** Save these as the card's choices (they replace the old ones) and close. */
  onChoose: (choices: Record<string, unknown>) => void;
  /** Close without changing anything. */
  onCancel: () => void;
}

/** What a kind's `Heading` is given: the card, and the name its header shows. */
export interface CardHeadingProps {
  card: DashboardCard;
  name: string;
}

export interface CardKind {
  /** What the cards file holds as the card's `kind`. */
  id: string;
  icon: LucideIcon;
  /** The kind's name: in Add card's list, and as a card's title until it has one. */
  label: (t: Dict) => string;
  /** Whether the card's choices name something to show. */
  isSetUp: (card: DashboardCard) => boolean;
  /** Shows a card that is set up. Until a kind has one, a card says it shows nothing yet. */
  View?: ComponentType<CardViewProps>;
  /** Makes the card's choices. Until a kind has one, its Set up button is disabled. */
  Setup?: ComponentType<CardSetupProps>;
  /** The card's name when it has no title of its own, from what its choices name; else the kind's. */
  nameOf?: (card: DashboardCard, docsById: Map<string, DocSummary>) => string;
  /** The title outside Edit, in place of a plain heading (with `data-testid="card-title"`). */
  Heading?: ComponentType<CardHeadingProps>;
  /**
   * In the one-column layout (a phone, a narrow Pane), a card that is set up
   * takes its content's height, so the page scrolls through all of it.
   */
  growsInColumn?: boolean;
}

/** A Document card shows one page, named by its id in `choices.page` (`DocumentCard.tsx`). */
const documentKind: CardKind = {
  id: "document",
  icon: FileText,
  label: (t) => t.dashboard.kinds.document,
  isSetUp: (card) => pageOf(card) !== "",
  View: DocumentCardView,
  Setup: DocumentCardSetup,
  nameOf: documentCardName,
  Heading: DocumentCardHeading,
};

/**
 * A List card shows what matches a Source, Tags, a Subject and kinds of page,
 * kept in its choices (`ListCard.tsx`, spec #616).
 */
const listKind: CardKind = {
  id: "list",
  icon: List,
  label: (t) => t.dashboard.kinds.list,
  isSetUp: listCardIsSetUp,
  View: ListCardView,
  Setup: ListCardSetup,
  nameOf: listCardName,
  // On a phone a swipe on a card scrolls the page, so a list cut to the
  // card's rows could not be read to its end.
  growsInColumn: true,
};

/**
 * A Map card shows the Places its own filters choose, on a live Map
 * (`MapCard.tsx`, spec #627); set up once anything is chosen.
 */
const mapKind: CardKind = {
  id: "map",
  icon: MapPin,
  label: (t) => t.dashboard.kinds.map,
  isSetUp: (card) => mapCardIsSetUp(card.choices),
  View: MapCardView,
  Setup: MapCardSetup,
};

/**
 * A Timeline card shows the Subjects and Events its own filters choose, on
 * the main Timeline's code (`TimelineCard.tsx`, spec #628); set up once
 * anything is chosen.
 */
const timelineKind: CardKind = {
  id: "timeline",
  icon: CalendarRange,
  label: (t) => t.dashboard.kinds.timeline,
  isSetUp: (card) => timelineCardIsSetUp(card.choices),
  View: TimelineCardView,
  Setup: TimelineCardSetup,
};

/** Every kind, in Add card's order. */
export const CARD_KINDS: readonly CardKind[] = [documentKind, listKind, mapKind, timelineKind];

export const cardKind = (id: string): CardKind | undefined => CARD_KINDS.find((k) => k.id === id);
