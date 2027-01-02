// The box a Dashboard's page scrolls in, for a card that takes its content's
// height in one column (the List card): it draws its rows against it, as they
// come near what the page shows.
import { createContext, useContext } from "react";

export const PageScroller = createContext<HTMLElement | null>(null);

export const usePageScroller = (): HTMLElement | null => useContext(PageScroller);
