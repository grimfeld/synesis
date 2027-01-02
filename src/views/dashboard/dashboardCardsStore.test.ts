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
