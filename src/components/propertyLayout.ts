// How a Property's row lays out its label and value (spec #615, F18). In the
// Right Panel the label sits beside the value, `w-24` wide. In a Dashboard's
// Document card (`columnsBy="container"`) the card can be far narrower than
// the window, so below 16rem of the nearest `@container` the label goes above
// the value, which then has the card's whole width.
import { createContext, useContext } from "react";

/** Whether the Property rows inside stack their label above the value when their container is narrow. */
export const StackedLabels = createContext(false);

export interface PropertyLayout {
  /** The row holding the label and the value's controls. */
  row: string;
  /** The label's width. */
  label: string;
  /** A line under the row, indented past the label where the label is beside the value. */
  pastLabel: string;
}

const BESIDE: PropertyLayout = { row: "flex items-center gap-2", label: "w-24", pastLabel: "pl-26" };
// The label takes a whole line of its own, so the value's controls wrap onto
// the next; from 16rem up the row is one line again, as in the Right Panel.
const STACKED: PropertyLayout = {
  row: "flex flex-wrap items-center gap-x-2 gap-y-0.5 @3xs:flex-nowrap",
  label: "w-full @3xs:w-24",
  pastLabel: "@3xs:pl-26",
};

export const propertyLayout = (stacked: boolean): PropertyLayout => (stacked ? STACKED : BESIDE);

/** The layout of a Property row, from the `StackedLabels` around it. */
export const usePropertyLayout = (): PropertyLayout => propertyLayout(useContext(StackedLabels));
