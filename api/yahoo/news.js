export default async function handler(req,res) {
  const symbol=String(req.query?.symbol||"AAPL").slice(0,32);
  const hosts=["query1.finance.yahoo.com","query2.finance.yahoo.com"];
  const errors=[];
  for(const host of hosts){try{
    const url=`https://${host}/v1/finance/search?q=${encodeURIComponent(symbol)}&newsCount=10&quotesCount=0`;
    const r=await fetch(url,{headers:{"User-Agent":"Mozilla/5.0","Accept":"application/json"},signal:AbortSignal.timeout(6500)});
    const body=await r.text();if(!r.ok)throw new Error(`${host} HTTP ${r.status}: ${body.slice(0,120)}`);
    const data=JSON.parse(body);const news=(data.news||[]).map(n=>({title:n.title||"",publisher:n.publisher||"",link:n.link||"",providerPublishTime:n.providerPublishTime||null})).filter(n=>n.title&&n.link);
    res.setHeader("Cache-Control","no-store, max-age=0, must-revalidate");res.status(200).json({symbol,news,fetchedAt:Date.now()});return;
  }catch(e){errors.push(String(e.message||e));}}
  res.status(502).json({error:"Yahoo News kunde inte nås: "+errors.join(" | ")});
}