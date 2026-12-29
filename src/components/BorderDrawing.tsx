// The Map's Border drawing mode (ADR 0023): the toolbar, the outline drawn so
// far with a handle on each corner, and the clicks that place corners. The
// corner list itself is edited by the pure helpers in lib/border; the engine
// writes the `.geojson` file. Kept out of MapView, which only draws.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { api, type Border, type LatLon } from "@/lib/api";
import { addCorner, canClose, editableCorners } from "@/lib/border";
import { useDeleteBorder } from "@/lib/useBorders";
import { useStore } from "@/lib/store";
import { cssVar, esc } from "@/lib/utils";
import { Marker, type MlMap } from "@/lib/maplibre";
import type { MapMouseEvent } from "maplibre-gl";
import { onMarker } from "@/lib/mapMarkers";
import type { ShapeOverlay } from "@/lib/mapOverlay";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";

export function BorderDrawing({
  map,
  overlay,
  host,
  ready,
  borders,
  settled,
  regions,
  skinTick,
}: {
  map: RefObject<MlMap | null>;
  /** Where the outline being drawn goes: the overlay's `draft` group. */
  overlay: RefObject<ShapeOverlay | null>;
  host: RefObject<HTMLDivElement | null>;
  /** Whether the Map exists yet: it is made after this mounts. */
  ready: boolean;
  borders: Border[];
  /** Whether `borders` is current: a Border is neither edited nor saved over until it is. */
  settled: boolean;
  /** Every region Place, the only Places that take a Border, by title. */
  regions: { id: string; title: string }[];
  /** Bumped when the Skin changes, so the outline takes its new colour. */
  skinTick: number;
}) {
  const s = useStore();
  const t = useT();
  const draw = s.borderDraw;
  const drawing = draw?.placeId ?? null;
  const borderOf = useMemo(() => new Map(borders.map((b) => [b.doc, b])), [borders]);
  const [corners, setCorners] = useState<LatLon[]>([]);
  const [closed, setClosed] = useState(false);
  const [saving, setSaving] = useState(false);
  const cornersRef = useRef(corners);
  cornersRef.current = corners;

  // Start from the region's own Border when it can be edited corner by corner.
  // The Hub's Edit Border opens the Map before the Borders have loaded, so that
  // waits for them: `known` is the region whose Border, or lack of one, has been
  // read, and nothing is saved before it, so no Border is replaced unseen.
  // Read once per region: a refetch mid-drawing must not undo it.
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    setCorners([]);
    setClosed(false);
    setKnown(null);
  }, [drawing]);
  useEffect(() => {
    if (!drawing || !settled || known === drawing) return;
    const b = borderOf.get(drawing);
    // Corners placed while it loaded stay where there is no Border, or one that
    // could not be read. One in pieces starts from none, so its notice is read
    // before it is drawn over.
    if (b?.status === "ok") {
      const c = editableCorners(b);
      setCorners(c ?? []);
      setClosed(!!c);
    }
    setKnown(drawing);
  }, [drawing, known, settled, borderOf]);

  // The Border being drawn: its outline so far, in the overlay, and a handle
  // on each corner above the pins, dragged to move it.
  const handles = useRef<InstanceType<typeof Marker>[]>([]);
  useEffect(() => {
    const m = map.current;
    const ov = overlay.current;
    const clear = () => {
      for (const h of handles.current) h.remove();
      handles.current = [];
      ov?.set("draft", []);
    };
    clear();
    if (!ready || !m || !ov || !drawing) return clear;
    const color = cssVar("--c-kind-region", cssVar("--c-place", "#c04f6b"));
    if (corners.length > 1)
      ov.set("draft", [
        {
          rings: [corners],
          closed,
          attrs: closed
            ? { class: "map-border-draft", "data-testid": "map-border-draft", stroke: color, "stroke-width": 2, fill: color, "fill-opacity": 0.18 }
            : { class: "map-border-draft", "data-testid": "map-border-draft", stroke: color, "stroke-width": 2, "stroke-dasharray": "4 4", fill: "none" },
        },
      ]);
    handles.current = corners.map((c, i) => {
      const el = document.createElement("div");
      el.className = `map-border-corner${i === 0 ? " is-first" : ""}`;
      el.innerHTML = `<span data-testid="border-corner" style="--c:${esc(color)}"></span>`;
      el.style.zIndex = "5000";
      const mk = new Marker({ element: el, anchor: "center", draggable: true }).setLngLat([c[1], c[0]]).addTo(m);
      mk.on("dragend", () => {
        const p = mk.getLngLat();
        setCorners((cs) => cs.map((x, j) => (j === i ? [p.lat, p.lng] : x)));
      });
      return mk;
    });
    return clear;
  }, [ready, map, overlay, drawing, corners, closed, skinTick]);

  const saveBorder = (id: string, cs: LatLon[]) => {
    if (saving || known !== id) return;
    setSaving(true);
    api
      .saveBorder(id, cs)
      .then(() => {
        toast(t.border_saved, { id: "border" });
        // Before the drawing mode closes, so that opening it again waits for
        // the Border just saved rather than starting from the one before.
        return s.announceChanged([id]).finally(() => s.setBorderDraw(null));
      })
      .catch((e) => toast.error(String(e)))
      .finally(() => setSaving(false));
  };
  const save = useRef(saveBorder);
  save.current = saveBorder;

  // Click to place a corner, double-click to close (and save) the Border.
  useEffect(() => {
    const m = map.current;
    const el = host.current;
    if (!ready || !m || !el || !drawing) return;
    m.doubleClickZoom.disable();
    el.classList.add("map-drawing");
    // A click on a corner's handle (a drag's end) places nothing.
    const onClick = (e: MapMouseEvent) => {
      if (closed || onMarker(e)) return;
      setCorners((cs) => addCorner(cs, [e.lngLat.lat, e.lngLat.lng]));
    };
    const onDouble = (e: MapMouseEvent) => {
      if (closed || onMarker(e)) return;
      const at: LatLon = [e.lngLat.lat, e.lngLat.lng];
      setCorners((cs) => addCorner(cs, at));
      // Outside the updater, which React may run twice: one save per close.
      const done = addCorner(cornersRef.current, at);
      if (canClose(done)) {
        setClosed(true);
        save.current(drawing, done);
      }
    };
    m.on("click", onClick);
    m.on("dblclick", onDouble);
    return () => {
      m.off("click", onClick);
      m.off("dblclick", onDouble);
      m.doubleClickZoom.enable();
      el.classList.remove("map-drawing");
    };
  }, [ready, map, host, drawing, closed]);

  const confirmDelete = useDeleteBorder();
  const drawnBorder = drawing ? borderOf.get(drawing) : undefined;
  const inPieces = !!drawnBorder && !editableCorners(drawnBorder) && corners.length === 0;

  if (!draw) return null;
  return (
    <div
      data-testid="border-toolbar"
      className="absolute inset-x-2 top-2 z-[1000] mx-auto flex min-w-0 max-w-xl flex-wrap items-center gap-2 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
    >
      {regions.length === 0 && !drawing ? (
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t.border_no_regions}</p>
      ) : (
        <>
          <label className="flex min-w-0 items-center gap-2 text-xs">
            <span className="shrink-0 text-muted-foreground">{t.border_pick}</span>
            <select
              data-testid="border-region"
              className="min-w-0 max-w-[12rem] truncate rounded border bg-background px-1 py-0.5 text-xs"
              value={drawing ?? ""}
              onChange={(e) => s.setBorderDraw({ placeId: e.currentTarget.value || null })}
            >
              <option value="">{t.border_pick_none}</option>
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </label>
          {drawing && (
            <p data-testid="border-hint" className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
              {inPieces ? t.border_pieces : t.border_hint}
            </p>
          )}
        </>
      )}
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
        {drawing && corners.length > 0 && !closed && (
          <Button size="sm" variant="ghost" className="h-auto min-h-8" data-testid="border-undo" onClick={() => setCorners((cs) => cs.slice(0, -1))}>
            <Undo2 />
            {t.border_undo}
          </Button>
        )}
        {drawing && drawnBorder && (
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8"
            data-testid="border-delete"
            onClick={() => confirmDelete(drawing, drawnBorder.path)}
          >
            <Trash2 />
            {t.border_delete}
          </Button>
        )}
        {drawing && (
          <Button
            size="sm"
            className="h-auto min-h-8"
            data-testid="border-save"
            disabled={known !== drawing || !canClose(corners) || saving}
            onClick={() => saveBorder(drawing, corners)}
          >
            {t.border_save}
          </Button>
        )}
        <Button size="sm" variant="ghost" className="h-auto min-h-8" data-testid="border-cancel" onClick={() => s.setBorderDraw(null)}>
          <X />
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
