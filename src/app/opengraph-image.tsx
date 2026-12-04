import { card, size } from "@/lib/og";

export const alt = "SOL liquidation wall";
export { size };
export const contentType = "image/png";
export const dynamic = "force-dynamic"; // live prices; the snapshot fetch itself is cached

export default function Image() {
  return card("SOL");
}
