export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const tokenReady = Boolean(process.env.MARKETVIEW_LIVE_ACCESS_TOKEN);
  const krakenReady = Boolean(process.env.KRAKEN_API_KEY && process.env.KRAKEN_API_SECRET && tokenReady);
  // Nordnet External API is not onboarding new customers. Credentials alone do not
  // prove API entitlement or establish an authenticated account session.
  const nordnetCredentialsPresent = Boolean(process.env.NORDNET_API_KEY && process.env.NORDNET_PRIVATE_KEY_PEM);
  res.setHeader("Cache-Control", "no-store, max-age=0");
  return res.status(200).json({
    liveMode: "manual-approval-only",
    accessGateConfigured: tokenReady,
    kraken: { configured: krakenReady, provider: "Kraken Spot", orderType: "limit-only" },
    stocks: { configured: false, provider: "Nordnet", reason: "No authenticated Nordnet account session; live stock orders are disabled." },
    nordnet: { configured: false, credentialsPresent: nordnetCredentialsPresent, state: nordnetCredentialsPresent ? "credentials_present_unverified" : "blocked_by_provider_onboarding", provider: "Nordnet External API", message: nordnetCredentialsPresent ? "Nordnet API credentials are present, but no authenticated session has been verified. Order placement remains disabled." : "Nordnet states it is not onboarding new API customers. Existing API entitlement is required; no login or order calls are made until that is confirmed." },
    safety: { withdrawalsEnabled: false, marketOrdersEnabled: false, defaultMaxOrderUsd: Number(process.env.LIVE_MAX_ORDER_USD || 100) }
  });
}
