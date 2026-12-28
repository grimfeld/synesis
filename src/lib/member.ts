// A Pairing member's node, as the engine's status writes it (hex).
import type { PairingMember } from "./api";

export function memberNode(m: PairingMember): string {
  return m.node.map((b) => b.toString(16).padStart(2, "0")).join("");
}
