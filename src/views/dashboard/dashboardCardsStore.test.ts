import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Dashboard, DashboardCard } from "@/lib/api";

const getDashboard = vi.fn<(id: string) => Promise<Dashboard>>();
const saveDashboard = vi.fn<(id: string, d: Dashboard) => Promise<void>>();
vi.mock("@/lib/api", () => ({
  api: {
    getDashboard: (id: string) => getDashboard(id),
    saveDashboard: (id: string, d: Dashboard) => saveDashboard(id, d),
  },
}));

const { flushPending } = await import("@/lib/pending");
const { cardsKey, dashboardCards } = await import("./dashboardCardsStore");

const card = (id: string, title = ""): DashboardCard => ({ id, kind: "note", title, x: 0, y: 0, w: 1, h: 1, choices: {} });
/** Lets every step queued on the chain run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

let n = 0;
const fault = vi.spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => {
  fault.mockClear();
  getDashboard.mockReset().mockResolvedValue({ cards: [card("a")] });
  saveDashboard.mockReset().mockResolvedValue(undefined);
});

describe("dashboardCards", () => {
  it("saves a change to the file's own keys alone, the pinned card, with the cards as they are", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    dashboardCards.load(key, "d");
    await settle();
    dashboardCards.save(key, (d) => ({ ...d, pinned: "a" }), vi.fn());
    expect(dashboardCards.get(key).dashboard?.pinned).toBe("a");
    await settle();
    expect(saveDashboard).toHaveBeenCalledTimes(1);
    expect(saveDashboard.mock.calls[0][1]).toEqual({ cards: [card("a")], pinned: "a" });
  });

  it("keeps the card pinned here when a read begun before lands after it", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    dashboardCards.load(key, "d");
    await settle();
    getDashboard.mockResolvedValueOnce({ cards: [card("a"), card("z")] });
    dashboardCards.load(key, "d");
    dashboardCards.save(key, (d) => ({ ...d, pinned: "a" }), vi.fn());
    await settle();
    expect(dashboardCards.get(key).dashboard).toMatchObject({ pinned: "a", cards: [{ id: "a" }, { id: "z" }] });
    expect(saveDashboard.mock.calls.at(-1)?.[1]).toMatchObject({ pinned: "a" });
  });

  it("still saves after a read whose handling threw", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    dashboardCards.load(key, "d");
    await settle();
    const off = dashboardCards.onRead(key, "d", () => {
      throw new Error("a listener failed");
    });
    dashboardCards.load(key, "d");
    await settle();
    off();
    expect(fault).toHaveBeenCalledWith(expect.objectContaining({ message: "a listener failed" }));
    const onFailed = vi.fn();
    dashboardCards.save(key, [card("a", "Here")], onFailed);
    await settle();
    expect(saveDashboard).toHaveBeenCalledTimes(1);
    expect(saveDashboard.mock.calls[0][1].cards[0].title).toBe("Here");
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("still saves after a save that failed, and reports that one", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    dashboardCards.load(key, "d");
    await settle();
    saveDashboard.mockRejectedValueOnce(new Error("disk full"));
    const first = vi.fn();
    dashboardCards.save(key, [card("a", "One")], first);
    await settle();
    expect(first).toHaveBeenCalledTimes(1);
    const second = vi.fn();
    dashboardCards.save(key, [card("a", "Two")], second);
    await settle();
    expect(saveDashboard).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();
  });

  it("has a save under way land before the Vault is changed", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    dashboardCards.load(key, "d");
    await settle();
    let written = false;
    saveDashboard.mockImplementationOnce(() => new Promise((done) => setTimeout(() => done(void (written = true)), 5)));
    dashboardCards.save(key, [card("a", "Here")], vi.fn());
    await flushPending();
    expect(written).toBe(true);
  });

  it("reports a read that fails as failed, and reads again after it", async () => {
    const key = cardsKey(`/vault-${++n}`, "d");
    getDashboard.mockRejectedValueOnce(new Error("gone"));
    dashboardCards.load(key, "d");
    await settle();
    expect(dashboardCards.get(key).failed).toBe(true);
    dashboardCards.load(key, "d");
    await settle();
    expect(dashboardCards.get(key)).toMatchObject({ failed: false, dashboard: { cards: [card("a")] } });
  });
});
