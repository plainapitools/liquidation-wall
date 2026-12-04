import { card, size } from "@/lib/og";

export const alt = "Liquidation wall";
export { size };
export const contentType = "image/png";
export const dynamic = "force-dynamic"; // live prices; the snapshot fetch itself is cached

export default async function Image({ params }: { params: Promise<{ symbol: string }> }) {
  return card((await params).symbol);
}
