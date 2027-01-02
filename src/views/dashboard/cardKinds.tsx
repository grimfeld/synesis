// The kinds of card a Dashboard offers (spec #615). Each kind says how it is
// named, whether a card of it is set up, how it shows what its choices name
// (`View`) and how those choices are made (`Setup`). Add card lists them in
// this order; a card whose kind is not here (written by a newer app) still
// shows its title and can be moved or removed, its choices kept untouched.
import type { ComponentType } from "react";
import { FileText, MapPin, type LucideIcon } from "lucide-react";
import type { DashboardCard, DocSummary } from "@/lib/api";
import type { Dict } from "@/i18n/en";
import { DocumentCardHeading, DocumentCardSetup, DocumentCardView, documentCardName, pageOf } from "./DocumentCard";
import { MapCardSetup, MapCardView, mapCardIsSetUp } from "./MapCard";

/** What a kind's `View` is given: a card that is set up. Read only. */
export interface CardViewProps {
  card: DashboardCard;
  /** The Dashboard is in Edit: a kind may offer choices made on what it shows (a Map card's view). */
  editing?: boolean;
  /** Save these as the card's choices (they replace the old ones), from what it shows, in Edit. */
  onChoices?: (choices: Record<string, unknown>) => void;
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

/** Every kind, in Add card's order. */
export const CARD_KINDS: readonly CardKind[] = [documentKind, mapKind];

export const cardKind = (id: string): CardKind | undefined => CARD_KINDS.find((k) => k.id === id);
