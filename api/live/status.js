export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const tokenReady = Boolean(process.env.MARKETVIEW_LIVE_ACCESS_TOKEN);
  const krakenReady = Boolean(process.env.KRAKEN_API_KEY && process.env.KRAKEN_API_SECRET && tokenReady);
  // IBKR individual Web API sessions use the locally authenticated Client Portal Gateway.
  // A URL or account ID in server config is not proof of an authenticated, tradable session.
  res.setHeader("Cache-Control", "no-store, max-age=0");
  return res.status(200).json({
    liveMode: "manual-approval-only",
    accessGateConfigured: tokenReady,
    kraken: { configured: krakenReady, provider: "Kraken Spot", orderType: "limit-only" },
    ibkr: {
      configured: false,
      provider: "Interactive Brokers Client Portal Web API",
      state: "gateway_required",
      message: "IBKR kräver en lokalt startad och inloggad Client Portal Gateway. MarketView har ännu ingen säker lokal brygga till gatewayen, så aktieorder är avstängda. Ingen IBKR-order kan skickas från denna version."
    },
    safety: { withdrawalsEnabled: false, marketOrdersEnabled: false, defaultMaxOrderUsd: Number(process.env.LIVE_MAX_ORDER_USD || 100) }
  });
}
