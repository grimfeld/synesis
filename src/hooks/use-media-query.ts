// Whether a CSS media query matches, following it as it changes. The value
// moves on the query's change event only, not at a render in between: the
// Dashboard keeps its place across a tablet turned (`DashboardCards.tsx`,
// `useKeptPlace`) by switching its layout on that event.
import { useEffect, useState } from "react";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}
