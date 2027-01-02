const CHAINS = {
  solana: { env: "SOLANA_RPC_URL", kind: "solana" },
  ethereum: { env: "ETHEREUM_RPC_URL", kind: "evm" },
  base: { env: "BASE_RPC_URL", kind: "evm" },
  bsc: { env: "BSC_RPC_URL", kind: "evm" }
};
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
]);
const json = (res, code, body) => res.status(code).json(body);
const safeAddress = value => typeof value === "string" && value.length >= 32 && value.length <= 64 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(value);
const hexAddress = value => typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
const readU32 = (b, offset) => b.readUInt32LE(offset);
const optionKey = (b, offset) => readU32(b, offset) === 0 ? null : b.subarray(offset + 4, offset + 36).toString("base64");

async function rpc(url, method, params) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(9000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) throw new Error(body.error?.message || "RPC HTTP " + response.status);
  return body.result;
}
async function inspectSolana(address, url) {
  const account = await rpc(url, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  if (!account?.value) return { status: "BLOCKED", reasons: ["Token mint-kontot finns inte på kedjan."], checks: { mintAccount: "FAILED" } };
  const owner = account.value.owner;
  const raw = account.value.data?.[0];
  if (!TOKEN_PROGRAMS.has(owner) || typeof raw !== "string") {
    return { status: "BLOCKED", reasons: ["Mint-kontot ägs inte av ett känt SPL Token-program."], checks: { tokenProgram: "FAILED" } };
  }
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length < 82) return { status: "BLOCKED", reasons: ["Mint-data är ogiltig eller ofullständig."], checks: { mintLayout: "FAILED" } };
  const mintAuthority = optionKey(bytes, 0);
  const supply = bytes.readBigUInt64LE(36).toString();
  const decimals = bytes[44];
  const initialized = bytes[45] === 1;
  const freezeAuthority = optionKey(bytes, 46);
  if (!initialized || supply === "0") return { status: "BLOCKED", reasons: ["Token är inte initierad eller har noll supply."], checks: { initialized: initialized ? "PASS" : "FAILED", supply: supply === "0" ? "FAILED" : "PASS" } };
  let largest = [], holderStatus = "UNAVAILABLE";
  try {
    const result = await rpc(url, "getTokenLargestAccounts", [address, { commitment: "confirmed" }]);
    largest = Array.isArray(result?.value) ? result.value.slice(0, 20) : [];
    holderStatus = largest.length ? "PARTIAL" : "UNAVAILABLE";
  } catch {}
  const total = Number(supply);
  const top = largest.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const topShare = total > 0 ? top / total : 1;
  const reasons = [];
  if (mintAuthority) reasons.push("Mint authority finns kvar – supply kan potentiellt ökas.");
  if (freezeAuthority) reasons.push("Freeze authority finns kvar – konton kan potentiellt frysas.");
  if (!largest.length) reasons.push("Holder-koncentration kunde inte hämtas.");
  else if (topShare >= 0.5) reasons.push("De 20 största kontona håller minst 50% av supply.");
  else if (topShare >= 0.25) reasons.push("De 20 största kontona håller minst 25% av supply.");
  reasons.push("LP-lås/bränning, honeypot/säljbarhet och deployer-kopplingar är ännu inte verifierade.");
  return {
    status: "WARNING",
    chain: "solana", address, tokenProgram: owner, decimals, supply,
    authorities: { mint: mintAuthority ? "PRESENT" : "REVOKED", freeze: freezeAuthority ? "PRESENT" : "REVOKED" },
    holderConcentration: { sampledAccounts: largest.length, top20Share: Number.isFinite(topShare) ? Number(topShare.toFixed(4)) : null, status: holderStatus },
    checks: { mintAccount: "PASS", tokenProgram: "PASS", initialized: "PASS", supply: "PASS", authorities: "CHECKED", holderConcentration: holderStatus, liquidityLock: "UNVERIFIED", sellability: "UNVERIFIED", deployerRisk: "UNVERIFIED" },
    reasons, verified: false, checkedAt: Date.now()
  };
}
async function inspectEvm(address, url, chain) {
  const code = await rpc(url, "eth_getCode", [address, "latest"]);
  if (!code || code === "0x" || !/^0x[0-9a-f]+$/i.test(code)) {
    return { status: "BLOCKED", chain, address, verified: false, checks: { contractCode: "FAILED" }, reasons: ["Ingen giltig token-bytecode hittades på kedjan."], checkedAt: Date.now() };
  }
  const call = async data => rpc(url, "eth_call", [{ to: address, data }, "latest"]);
  const [supplyResult, decimalsResult] = await Promise.allSettled([call("0x18160ddd"), call("0x313ce567")]);
  const supply = supplyResult.status === "fulfilled" ? supplyResult.value : null;
  const decimals = decimalsResult.status === "fulfilled" ? Number(BigInt(decimalsResult.value)) : null;
  const reasons = ["EVM owner/proxy/admin authority, holder concentration, LP-lås, honeypot och deployer-kopplingar är inte verifierade."];
  if (supply === null || decimals === null) reasons.push("Standardiserad totalSupply/decimals kunde inte läsas.");
  return {
    status: "WARNING", chain, address, verified: false, bytecodeBytes: Math.max(0, (code.length - 2) / 2),
    supply: supply === null ? null : BigInt(supply).toString(), decimals,
    checks: { contractCode: "PASS", totalSupply: supply === null ? "UNAVAILABLE" : "PASS", decimals: decimals === null ? "UNAVAILABLE" : "PASS", ownership: "UNVERIFIED", holderConcentration: "UNVERIFIED", liquidityLock: "UNVERIFIED", sellability: "UNVERIFIED", deployerRisk: "UNVERIFIED" },
    reasons, checkedAt: Date.now()
  };
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { error: "Method not allowed" }); }
  const chain = String(req.query?.chain || "").toLowerCase();
  const address = String(req.query?.address || "");
  const config = CHAINS[chain];
  if (!config) return json(res, 400, { error: "Unsupported chain. Use solana, ethereum, base or bsc." });
  const valid = config.kind === "solana" ? safeAddress(address) : hexAddress(address);
  if (!valid) return json(res, 400, { error: "Invalid token address for selected chain." });
  const url = process.env[config.env];
  if (!url) return json(res, 503, { status: "WARNING", verified: false, error: "RPC provider not configured.", requiredEnv: config.env, reasons: ["No contract checks were performed. Token must remain blocked from demo execution."] });
  try {
    const result = config.kind === "solana" ? await inspectSolana(address, url) : await inspectEvm(address, url, chain);
    return json(res, 200, result);
  } catch (error) {
    return json(res, 502, { status: "WARNING", verified: false, chain, address, error: String(error?.message || error).slice(0, 180), checks: { rpc: "FAILED" }, reasons: ["RPC-verifiering misslyckades. Token får inte betraktas som säker eller handlas automatiskt."] , checkedAt: Date.now() });
  }
}
