export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const tokenReady = Boolean(process.env.MARKETVIEW_LIVE_ACCESS_TOKEN);
  const krakenReady = Boolean(process.env.KRAKEN_API_KEY && process.env.KRAKEN_API_SECRET && tokenReady);
  // IBKR is intentionally reported as unavailable until a supported, authenticated
  // Client Portal/TWS gateway adapter is configured and tested for this deployment.
  res.setHeader("Cache-Control", "no-store, max-age=0");
  return res.status(200).json({
    liveMode: "manual-approval-only",
    accessGateConfigured: tokenReady,
    kraken: { configured: krakenReady, provider: "Kraken Spot", orderType: "limit-only" },
    stocks: { configured: false, provider: "Interactive Brokers", reason: "IBKR gateway and account session are not connected." },
    safety: { withdrawalsEnabled: false, marketOrdersEnabled: false, defaultMaxOrderUsd: Number(process.env.LIVE_MAX_ORDER_USD || 100) }
  });
}
