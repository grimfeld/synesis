// The kinds of card a Dashboard offers (spec #615). Each kind says how it is
// named, whether a card of it is set up, how it shows what its choices name
// (`View`) and how those choices are made (`Setup`). Add card lists them in
// this order; a card whose kind is not here (written by a newer app) still
// shows its title and can be moved or removed, its choices kept untouched.
import type { ComponentType } from "react";
import { FileText, type LucideIcon } from "lucide-react";
import type { DashboardCard } from "@/lib/api";
import type { Dict } from "@/i18n/en";

/** What a kind's `View` is given: a card that is set up. Read only. */
export interface CardViewProps {
  card: DashboardCard;
}

/** What a kind's `Setup` is given, shown in the card's body in Edit. */
export interface CardSetupProps {
  card: DashboardCard;
  /** Save these as the card's choices (they replace the old ones) and close. */
  onChoose: (choices: Record<string, unknown>) => void;
  /** Close without changing anything. */
  onCancel: () => void;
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
}

/** A Document card shows one page, named by its id in `choices.page` (#622 adds View and Setup). */
const document: CardKind = {
  id: "document",
  icon: FileText,
  label: (t) => t.dashboard.kinds.document,
  isSetUp: (card) => typeof card.choices?.page === "string" && card.choices.page !== "",
};

/** Every kind, in Add card's order. */
export const CARD_KINDS: readonly CardKind[] = [document];

export const cardKind = (id: string): CardKind | undefined => CARD_KINDS.find((k) => k.id === id);
