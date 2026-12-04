import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }): Promise<Metadata> {
  const { symbol } = await params;
  const title = `${symbol} liquidation wall`, description = `Where ${symbol} perp traders get force-closed if price moves, and whether the order book can take it.`;
  return { title, description, openGraph: { title, description } };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
